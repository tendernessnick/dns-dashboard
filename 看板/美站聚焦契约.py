"""美站聚焦决策包（美站聚焦决策.json）离线强契约校验。

强约束：
1. 剪枝前完整 pureFocus 分母守恒（prunedCoreUnits <= pureFocusUnits，保留率吻合，品牌份额不越界）；
2. 日期与来源工具显式绑定，1970-01-01 哨兵日期不得混入新品窗口，open_ear 退货率 0.0% 占位必为 None；
3. YISGEN 与 Mbest-US 严格分列，不把待核实店铺销量混入已确认自有销量；
4. EU 预留五站（DE/GB/FR/IT/ES）结构同构、status=='reserved'、data is None、0 欧洲点数消耗、0 凭据/本机路径泄露。
"""
from __future__ import annotations

import json
import math
from pathlib import Path
import re


def ok(test: bool, why: str) -> None:
    if not test:
        raise ValueError('美站聚焦决策 / ' + why)


def validate_us_focus(packet: dict) -> dict:
    ok(packet.get('schema') == 1 and bool(packet.get('version')), '版本或结构错误')
    ledger = packet.get('creditLedger') or {}
    ok(ledger.get('sitesCalled') == ['US'] and ledger.get('euCreditsSpent') == 0, '非美站调用或欧洲积分未清零')
    ok(0 <= ledger.get('totalCreditsSpent', -1) <= ledger.get('budgetCap', 600), '积分消耗超出预算上限')
    ok(ledger.get('balanceBefore', 0) - ledger.get('balanceAfter', 0) == ledger.get('totalCreditsSpent'), '积分余额对账不闭合')

    regions = packet.get('regions') or {}
    ok(set(regions.keys()) == {'US', 'EU'}, '区域顶层键必须为 US 与 EU')

    us = regions['US']
    ok(us.get('status') == 'active' and us.get('currency') == 'USD', '美站状态或币种错误')
    expected_cats = ['tag', 'charger', 'bank', 'audio', 'cable']
    ok(us.get('focusCategories') == expected_cats, '五大聚焦品类集合错误')
    cats = us.get('categories') or {}
    ok(set(cats.keys()) == set(expected_cats), '五大聚焦品类详情缺失')

    for key in expected_cats:
        c = cats[key]
        as_of = c.get('asOf') or {}
        ok(all(re.fullmatch(r'20\d\d-\d\d-\d\d', str(as_of.get(k, ''))) for k in ('snapshot', 'trendAndReport', 'voc', 'ownBrands')), f'{key} 缺少分口径日期绑定')

        den = c['denominators']
        ok(0 < den['pureFocusRows'] <= den['eligibleRows'] <= den['rawRows'], f'{key} 分母层级越界')
        ok(0 < den['pureFocusUnits'] <= den['eligibleUnits'], f'{key} 销量分母层级越界')
        ok(0 < den['prunedCoreRows'] <= den['pureFocusRows'], f'{key} 剪枝款数越界')
        ok(0 < den['prunedCoreUnits'] <= den['pureFocusUnits'], f'{key} 剪枝销量越界')
        exp_ret = round(100.0 * den['prunedCoreUnits'] / den['pureFocusUnits'], 1)
        ok(abs(den['unitRetentionPct'] - exp_ret) <= 0.11, f'{key} 剪枝销量保留率不一致')

        pr = c['pricing']
        ok(pr.get('currency') == 'USD', f'{key} 币种错误')
        ok(isinstance(pr.get('packageWeightedAsp'), (int, float)) and pr['packageWeightedAsp'] > 0, f'{key} 缺少包装价 wASP')
        ok(isinstance(pr.get('perUnitWeightedAsp'), (int, float)) and 0 < pr['perUnitWeightedAsp'] <= pr['packageWeightedAsp'] + 0.01, f'{key} 单件折算均价越界')
        ok(sum(b['units'] for b in pr['bands']) <= den['pureFocusUnits'], f'{key} 价带销量超出聚焦分母')

        env = c['environment']
        ok(0 <= (env['cr3Pct'] or 0) <= (env['cr5Pct'] or 100) <= 100, f'{key} CR3/CR5 异常')
        nw = env['newEntrantWindow']
        ok(nw['datedPureRows'] + nw['excludedSentinelDateRows'] == den['pureFocusRows'], f'{key} 新品日期窗口分母不守恒')
        ok(0 <= nw['new6mSkus'] <= nw['new12mSkus'] <= nw['datedPureRows'], f'{key} 新品款数层级错误')
        if key == 'tag':
            ok(nw['excludedSentinelDateRows'] >= 1, 'tag 须隔离 1970-01-01 哨兵日期款')
            ok('tagThreeTierNote' in den and den['pureFocusRows'] < den['eligibleRows'], 'tag 须区分清洗防丢器与纯防丢卡三层分母')
            t_node = env['nodes'][0]
            ok(t_node.get('dualOsSkus', 0) >= 10 and t_node.get('rechargeableSkus', 0) >= 19, 'tag 须合并 sub_title 提取双生态与可充电规格计数')

        # 退货率占位检查：0.0% 必须置空
        for node in env['nodes']:
            rr = node['returnRatePct']
            if rr is not None:
                ok(isinstance(rr, (int, float)) and rr > 0 and math.isfinite(rr), f'{key}/{node["leaf"]} 退货率不得为 0 或非法值')
            if key == 'audio' and node['leaf'] == 'open_ear':
                ok(rr is None and node['returnRateStatus'] == 'not_disclosed', 'audio/open_ear 退货率占位须转为 None 并标未披露')

        # 剪枝头部品牌与完整分母守恒
        hb = c['prunedEntities']['headBrands']
        ok(len(hb) >= 5, f'{key} 剪枝头部品牌过少')
        ok(sum(x['units'] for x in hb) == den['prunedCoreUnits'], f'{key} 头部品牌销量与 prunedCoreUnits 不守恒')
        ok(sum(x['skus'] for x in hb) == den['prunedCoreRows'], f'{key} 头部品牌款数与 prunedCoreRows 不守恒')
        for b in hb:
            exp_share = round(100.0 * b['units'] / den['pureFocusUnits'], 1)
            ok(abs(b['shareOfPureFocusPct'] - exp_share) <= 0.11, f'{key}/{b["brand"]} 份额未按完整 pureFocus 分母计算')

        voc = c['vocPainPoints']
        ok(voc['vocSampleCount'] >= 1 and bool(voc.get('vocSampleLabel')), f'{key} 缺少 VOC 样本数声明')
        for p in voc.get('topPainPoints', []):
            ok(0 <= p['negativeMentions'] <= p['totalMentions'] and re.fullmatch(r'[A-Z0-9]{10}', p['asin']), f'{key} VOC 痛点明细异常')

        dec = c['layoutDecision']
        ok(dec['priorityTier'] in ('P0', 'P1', 'P2', 'P3') and dec['verdict'] and dec['trapsToAvoid'] and dec['qaGates'], f'{key} 决策字段不完整')

    # 三品牌与店铺隔离强检查（BLOCKING-3）
    own = us['ownBrandMatrix']
    ok(own['mbestIdentityFinding']['isConsumerBrand'] is False and own['mbestIdentityFinding']['storefrontName'] == 'Mbest-US', 'MBEST 身份判定错误')
    conf = own['confirmedOwnStore']
    pend = own['pendingVerifyStore']
    ok(conf['sellerName'] == 'Mbest-US' and pend['sellerName'] == 'YISGEN', '自有店铺与待核实店铺键错误')
    ok(all(s['buyboxSeller'] == 'Mbest-US' for s in conf['skus']), 'confirmedOwnStore 混入非 Mbest-US 卖家')
    ok(all(s['buyboxSeller'] == 'YISGEN' for s in pend['skus']), 'pendingVerifyStore 混入非 YISGEN 卖家')
    ok(sum(s['units'] or 0 for s in conf['skus']) == conf['totalMonthlyUnits'], '已确认店铺销量不守恒')

    # EU 预留接口强检查（BLOCKING-5）
    eu = regions['EU']
    ok(eu.get('status') == 'reserved' and eu.get('policy') == 'zero_eu_credits_until_explicit_activation', 'EU 预留策略错误')
    eu_sites = eu.get('sites') or {}
    ok(set(eu_sites.keys()) == {'DE', 'GB', 'FR', 'IT', 'ES'}, 'EU 预留站点必须严格为 DE/GB/FR/IT/ES（不含 JP）')
    for s, cfg in eu_sites.items():
        ok(cfg.get('status') == 'reserved' and cfg.get('data') is None, f'EU/{s} 预留槽位不得包含伪造数据')
        spec = cfg.get('activationSpec') or {}
        ok(spec.get('site') == s and spec.get('focusCategories') == expected_cats, f'EU/{s} 激活规范不完整')
        ok(isinstance(spec.get('estimatedCredits', {}).get('singleCategoryPilot'), int), f'EU/{s} 缺少单类激活预估点数')
        ok('--category' not in str(spec.get('commandTemplate', '')), f'EU/{s} 激活命令包含不存在的 --category 参数')
        if s == 'ES':
            miss = {(m['category'], m['leaf']) for m in spec.get('missingNodeDiscovery', [])}
            ok(('tag', 'tag') in miss and ('audio', 'in_ear') in miss, 'ES 预留槽位须标明待发现 tag 与 audio/in_ear')

    return packet


def load_us_focus(board: str | Path) -> dict:
    path = Path(board) / '经营分析/资料/美站聚焦决策.json'
    ok(path.is_file() and path.resolve() == path.absolute() and 100 < path.stat().st_size < 2_500_000, '缺少美站聚焦决策数据')
    raw = path.read_text('utf-8-sig')
    ok(
        not re.search(
            r'(?i)api[_-]?key\s*["=:]|bearer\s+[a-z0-9]{12}|[?&](?:key|token)=|file://|[a-z]:\\(?:users|个人资料)|"seller_id"|buybox_seller_id|A5U8HA910EU42|A37QLF71TCO274|authorization:',
            raw,
        ),
        '美站聚焦决策包存在凭据、卖家 ID 或本机路径',
    )

    def unique(pairs):
        data = dict(pairs)
        ok(len(pairs) == len(data), '重复键')
        return data

    return validate_us_focus(json.loads(raw, object_pairs_hook=unique, parse_constant=lambda x: ok(False, '非实数')))
