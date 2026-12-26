// P0 前端治理独立浏览器验收（测试主责）。只读取已构建产物，不构建、不采集、不写业务文件。
// 环境变量：DNS_PLAYWRIGHT_MODULE（playwright 包路径）、DNS_BROWSER_EXECUTABLE（Chrome 路径）。
// 覆盖 P0 验收点（包含 P72 留值存疑与 P84 接入/健康双维度回归）：
//   1) P66/P68 全样本价格带与 TOPS.sample_stats 一致 + 删除 sample_stats 优雅跳过零报错
//   2) 单文件离线版 +90 天时钟仍锚定快照基准日、P1 保持绿、P16 议息新闻内容不随时钟清空
//   3) P37 保留 2 位小数（3,633.45）+ 末两点相等渲染 .dpill.flat + 全页零个 0 值 .up 胶囊
//   4) 高管简报 Top Movers 排除不可比/无趋势/multi/百分比系列；对比沙盘五强营收锁定原值、禁用归一化、区间变化输出 —
//   5) 降级态零假绿点、页头降级条直达附录 __degraded__ 筛选、P37 详情 .detail-degraded 与三时钟
//   6) light/dark 双皮肤在 320px 与 1440px 视口零横向溢出
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');
const { chromium } = require(process.env.DNS_PLAYWRIGHT_MODULE || 'playwright');

const board = path.resolve(process.env.DNS_BOARD_DIR || path.resolve(__dirname, '../看板'));
const share = '数据看板-单文件版.html';
const results = [];
const errors = [];

async function settle(scope) {
  await scope.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
}

async function shareFrame(page, timeout = 20000) {
  const deadline = Date.now() + timeout;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const handle = await page.locator('[data-dashboard-frame]').elementHandle();
      const frame = handle && await handle.contentFrame();
      if (frame) {
        await frame.waitForFunction(() => window.__provOK === true, null, { timeout: 800 });
        return frame;
      }
    } catch (error) { lastError = error; }
    await page.waitForTimeout(50);
  }
  throw new Error('分享壳未加载: ' + (lastError ? lastError.message : '缺少iframe'));
}

function loadDataJsPayload() {
  const text = fs.readFileSync(path.join(board, 'data.js'), 'utf8');
  const sandbox = { console: { log() {} } };
  vm.createContext(sandbox);
  vm.runInContext(text + '\n;this.__payload = { DDATA: DDATA, TOPS: TOPS, REVIEWS: REVIEWS, CAL: CAL };', sandbox, { timeout: 5000 });
  if (!sandbox.__payload || !sandbox.__payload.DDATA) throw new Error('data.js 解析失败');
  return { text, payload: sandbox.__payload };
}

function serializeDataJs(payload) {
  const js = v => JSON.stringify(v).replace(/<\//g, '<\\/');
  const ddata = Object.assign({}, payload.DDATA);
  const news = ddata._news || {};
  delete ddata._news;  // 生成器契约：_news 通过 DDATA._news= 单独声明
  return 'var ACCENT={m1:"#0065B0",m2:"#B45309",m3:"#0F766E",m4:"#6D28D9",m5:"#BE123C"};\n'
    + 'const DDATA=' + js(ddata) + ';\n'
    + 'DDATA._news=' + js(news) + ';\n'
    + 'var TOPS=' + js(payload.TOPS || {}) + ';\n'
    + 'var REVIEWS=' + js(payload.REVIEWS || {}) + ';\n'
    + 'var CAL=' + js(payload.CAL || {}) + ';\n';
}

async function serve() {
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml' };
  const server = http.createServer((request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
      const filename = path.resolve(board, '.' + pathname);
      if (filename !== board && !filename.startsWith(board + path.sep)) { response.writeHead(403).end(); return; }
      if (!fs.existsSync(filename) || !fs.statSync(filename).isFile()) { response.writeHead(404).end(); return; }
      response.writeHead(200, { 'Content-Type': types[path.extname(filename)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      fs.createReadStream(filename).pipe(response);
    } catch { response.writeHead(400).end(); }
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  return { server, origin: 'http://127.0.0.1:' + server.address().port };
}

function record(name, extra) { results.push(Object.assign({ check: name }, extra || {})); }

// 只按公开原始证据判断，不调用产品 classifyFreshness/isPidDegraded 自证。
async function assertRetainedAndRestricted(scope, page, label) {
  const state = await scope.evaluate(() => {
    const out = {};
    for (const pid of ['P28', 'P33', 'P37', 'P58', 'P72']) {
      const f = DDATA._freshness[pid];
      const cards = [...document.querySelectorAll('.card[data-k]')].filter(card =>
        card.dataset.k.trim().split(/\s+/).includes(pid.slice(1)));
      const inline = [...document.querySelectorAll('.tk[data-tk],.sc[data-k]')].filter(item => {
        const match = /^P?(\d+)/i.exec(item.dataset.tk || item.dataset.k || '');
        return match && Number(match[1]) === Number(pid.slice(1));
      }).map(item => ({ health: item.dataset.health || '', title: item.title }));
      out[pid] = { raw: f, inline, cards: cards.map(card => ({
        green: !!card.querySelector('.card-top .c-ok,.card-top .dot.g'),
        health: card.dataset.health || '', text: card.innerText,
        titles: [...card.querySelectorAll('.chip')].map(chip => chip.title).join(' '),
      })) };
    }
    const card = document.querySelector('.card[data-k="84"]');
    const access = card && [...card.querySelectorAll('.card-top .chip')].find(chip => !chip.classList.contains('health-chip'));
    const health = card && card.querySelector('.chip.health-chip');
    return { suspects: out, restricted: { raw: DDATA._freshness.P84,
      health: card && card.dataset.health, access: access && access.textContent,
      accessTitle: access && access.title, current: health && health.textContent,
      currentTitle: health && health.title, count: card ? card.querySelectorAll('.health-chip').length : 0 } };
  });
  for (const [pid, item] of Object.entries(state.suspects)) {
    assert.ok(item.raw.degraded_reasons.includes('value_suspect'), label + ':' + pid + ' 必须有独立存疑输入');
    assert.equal(item.raw.retained_previous, true, label + ':' + pid + ' 必须已留值');
    for (const card of item.cards) {
      assert.equal(card.green, false, label + ':' + pid + ' 存疑留值不能假绿');
      assert.match(card.health, /^degraded/, label + ':' + pid + ' 应有降级健康态');
      assert.match(card.text + ' ' + card.titles, /存疑/, label + ':' + pid + ' 必须说明存疑');
    }
    for (const itemInline of item.inline) {
      assert.match(itemInline.health, /^degraded/, label + ':' + pid + ' 横条/行情须降级');
      assert.match(itemInline.title, /存疑/, label + ':' + pid + ' 横条/行情须说明存疑');
    }
  }
  const p72 = state.suspects.P72;
  assert.equal(p72.raw.freshness_status, 'fresh', label + ':不得篡改 P72 真实新鲜度');
  assert.equal(p72.raw.sla_days, 16, label + ':周度 P72 的 SLA 应与注册表一致');
  assert.ok(p72.cards.length > 0, label + ':P72 卡片须真实存在');
  for (const card of p72.cards) {
    assert.equal(card.health, 'degraded');
    assert.match(card.text, /旧值.*存疑|存疑.*旧值/);
  }
  const p84 = state.restricted;
  assert.equal(p84.raw.collect_status, 'failed', label + ':失败夹具必须生效');
  assert.equal(p84.health, 'degraded-err');
  assert.match(p84.access, /受限\/接入中/, label + ':保留接入限制说明');
  assert.ok(p84.accessTitle.includes('互动易已接入') && p84.accessTitle.includes('专利诉讼'), label + ':保留原接入限制悬停说明');
  assert.equal(p84.count, 1, label + ':本轮健康标签唯一');
  assert.match(p84.current, /旧值.*采集异常/);
  for (const term of ['采集', '旧值', '所属期', 'SLA', p84.raw.retained_from_build_id]) {
    assert.ok(p84.currentTitle.includes(term), label + ':健康悬停缺少 ' + term);
  }
  await scope.locator('button[data-detail-module^="M052_"]').first().click();
  await scope.waitForFunction(() => document.getElementById('moduleDetail').open);
  const detail = await scope.locator('#moduleDetail .detail-degraded').allTextContents();
  assert.ok(detail.some(text => text.includes('数值存疑') && text.includes('保留上期旧值') &&
    text.includes(p72.raw.retained_from_build_id)), label + ':P72 详情必须包含存疑与留值来源版本');
  await page.keyboard.press('Escape');
  await scope.waitForFunction(() => !document.getElementById('moduleDetail').open);
  await scope.locator('.snapshot-degraded-banner [data-open-degraded]').click();
  const appendix = await scope.locator('#prov-P72 .pfresh').innerText();
  assert.match(appendix, /数值存疑.*保留旧值/);
  await scope.locator('#provbtn').click();
  record(label + ' 存疑留值与受限卡双维标注', { p72: p72.raw.freshness_status, sla: p72.raw.sla_days,
    source: p72.raw.retained_from_build_id, detail, p84: p84.current });
}

(async () => {
  if (!fs.existsSync(path.join(board, 'data.js')) || !fs.existsSync(path.join(board, share))) {
    throw new Error('缺少已构建产物（data.js 或 单文件版），请先构建');
  }
  const { server, origin } = await serve();
  let browser;
  const contexts = [];
  try {
    browser = await chromium.launch({ headless: true,
      ...(process.env.DNS_BROWSER_EXECUTABLE ? { executablePath: process.env.DNS_BROWSER_EXECUTABLE } : {}) });
    const makeContext = async (offline) => {
      const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce', offline });
      contexts.push(context);
      await context.route(/^https?:\/\//, route => route.request().url().startsWith(origin + '/')
        ? route.continue() : route.abort('blockedbyclient'));
      context.on('page', page => { page.on('pageerror', error => errors.push(page.url() + ': ' + error.message)); });
      return context;
    };

    // ========== A-F：file 模式 index.html（真实产物，未修改数据） ==========
    const ctx = await makeContext(false);
    const page = await ctx.newPage();
    await page.goto(pathToFileURL(path.join(board, 'index.html')).href, { waitUntil: 'load' });
    await page.waitForFunction(() => window.__provOK === true);
    await settle(page);

    // A) 治理基础：降级横幅、假绿点为零、P1 绿、as_of 展示
    const basics = await page.evaluate(() => {
      const q = s => document.querySelector(s);
      const falseGreen = [...document.querySelectorAll('.card[data-k]')].filter(card => {
        const degraded = String(card.dataset.k).trim().split(/\s+/).some(id => {
          const f = DDATA._freshness['P' + id];
          return f && (f.retained_previous === true || (f.degraded_reasons || []).includes('value_suspect') ||
            f.freshness_status === 'stale' || f.collect_status === 'failed' ||
            ['deviation', 'fetch_failed', 'pending_alignment', 'expired'].includes(f.verification_status));
        });
        return degraded && !!card.querySelector('.card-top .c-ok,.card-top .dot.g');
      }).length;
      return {
        banner: q('.snapshot-degraded-banner') ? q('.snapshot-degraded-banner').innerText : null,
        openBtn: !!q('[data-open-degraded]'),
        asof: (q('#asof') ? q('#asof').innerText : '').trim(),
        dataAsOf: DDATA._snapshot.data_as_of,
        asOf: DDATA._snapshot.as_of,
        p1chip: q('.card[data-k="1"] .chip') ? q('.card[data-k="1"] .chip').className : '',
        gate: DDATA._snapshot.gate_level,
        falseGreen,
        degradedTotal: DDATA._snapshot.degraded_summary.total_degraded_items,
      };
    });
    assert.ok(basics.banner && basics.banner.includes('降级'), '页头降级条缺失');
    assert.ok(basics.banner.includes(basics.asOf), '降级条未标注评估日');
    assert.ok(basics.openBtn, '降级条缺少查看异常明细入口');
    assert.equal(basics.asof, String(basics.dataAsOf), '页头 #asof 应显示 data_as_of：' + basics.asof);
    assert.ok(basics.p1chip.includes('c-ok'), 'P1 应保持绿色已接入');
    assert.equal(basics.gate, 'degraded');
    assert.ok(basics.degradedTotal > 0, '快照应处于降级态');
    assert.equal(basics.falseGreen, 0, '存在降级卡片仍亮绿点');
    record('治理基础（降级横幅/零假绿点/P1绿/as_of）', basics);
    const live = await page.evaluate(() => {
      const stats=DDATA._freshness.P84, el=document.querySelector('article.card[data-k="84"],.card[data-k="84"]');
      return { state:stats.collect_status, chips:el.querySelectorAll('.health-chip').length,
        access:el.querySelector('.chip:not(.health-chip)')?.textContent,
        severity:stats.freshness_status, retained:stats.retained_previous };
    });
    assert.match(live.access,/受限\/接入中/);
    if(live.state==='failed')assert.equal(live.chips,1);
    if(live.state==='success' && live.severity==='fresh' && !live.retained)assert.equal(live.chips,0);
    record('实际版本接入与健康分开',live);

    // B) P66/P68 全样本价格带与 sample_stats 一致
    const ribbons = await page.evaluate(() => {
      const out = {};
      for (const pid of ['P66', 'P68']) {
        const stats = (typeof TOPS !== 'undefined' && TOPS[pid] && TOPS[pid].sample_stats) || null;
        const mid = [...document.querySelectorAll('[data-mid]')].find(e => e.dataset.k === pid.slice(1));
        const ribbon = mid ? mid.querySelector('.price-band-ribbon') : null;
        out[pid] = { stats, text: ribbon ? ribbon.innerText : null };
      }
      return out;
    });
    for (const pid of ['P66', 'P68']) {
      const { stats, text } = ribbons[pid];
      assert.ok(stats, pid + ' TOPS.sample_stats 缺失');
      assert.ok(text, pid + ' 价格带微条缺失');
      assert.ok(text.includes(stats.total + ' 条'), pid + ' 全样本条数不一致: ' + text);
      assert.ok(text.includes('$' + stats.min_price.toFixed(2)) && text.includes('$' + stats.max_price.toFixed(2)), pid + ' 价格区间不一致');
      assert.ok(text.includes('$' + stats.median_price.toFixed(2)), pid + ' 中位价不一致');
      assert.ok(text.includes(stats.anker_count + '/' + stats.total), pid + ' Anker 席位不一致');
      assert.equal(stats.priced_count, stats.total, pid + ' 全样本均应有价');
    }
    record('P66/P68 全样本价格带与 sample_stats 一致', {
      P66: { total: ribbons.P66.stats.total, median: ribbons.P66.stats.median_price, anker: ribbons.P66.stats.anker_count },
      P68: { total: ribbons.P68.stats.total, median: ribbons.P68.stats.median_price, anker: ribbons.P68.stats.anker_count },
    });

    // C) 高管简报 Top Movers 排除不可比/无趋势/multi/百分比系列
    await page.click('button[data-set-mode="briefing"]');
    await page.waitForFunction(() => { const b = document.querySelector('.studio-briefing'); return b && !b.hidden; });
    await settle(page);
    const movers = await page.evaluate(() => {
      const bad = [];
      const rows = [...document.querySelectorAll('.br-mover-row')];
      rows.forEach(r => {
        const mid = r.getAttribute('data-br-jump');
        const card = document.querySelector('[data-mid="' + mid + '"]');
        if (!card) { bad.push({ mid, why: 'card_missing' }); return; }
        if (card.getAttribute('data-change') === 'none') bad.push({ mid, why: 'data-change=none' });
        if (card.getAttribute('data-trend') === 'none') bad.push({ mid, why: 'data-trend=none' });
        const kind = card.getAttribute('data-card-kind') || '';
        if (['list', 'review', 'share', 'ring', 'market', 'multi', 'planned', 'cco'].includes(kind)) bad.push({ mid, why: 'kind=' + kind });
        if (card.querySelector('[data-toplist]')) bad.push({ mid, why: 'toplist' });
        const pid = 'P' + String(card.dataset.k).split(/\s+/)[0];
        const unit = ((DDATA._bind || {})[pid] || [])[0] || '';
        const col0 = ((DDATA[pid] || {}).cols || [])[0] || '';
        if (/%|百分点|bp/i.test(unit)) bad.push({ mid, why: 'percent_unit:' + unit });
        if (/%$|同比|环比|占比|份额|毛利率|增速$/i.test(col0)) bad.push({ mid, why: 'percent_col:' + col0 });
      });
      return { count: rows.length, bad,
        hasP72: rows.some(r => (r.getAttribute('data-br-jump') || '').startsWith('M052_')) };
    });
    assert.ok(movers.count >= 1 && movers.count <= 6, 'Top Movers 条数异常: ' + movers.count);
    assert.deepEqual(movers.bad, [], 'Top Movers 混入不可比/百分比序列');
    assert.equal(movers.hasP72, false, 'P72（multi 价格带）不得进入 Top Movers');
    await page.click('button[data-set-mode="full"]');
    await settle(page);
    record('Top Movers 排除不可比/百分比序列', { count: movers.count });

    // D) 对比沙盘：五强营收预设锁定原值、禁用归一化、区间变化输出 —
    await page.click('button[data-open-compare="1"]');
    await page.waitForFunction(() => { const d = document.querySelector('dialog.compare-dialog'); return d && d.open; });
    await page.click('dialog.compare-dialog [data-cmp-preset="peers"]');
    await page.waitForFunction(() => {
      const rows = document.querySelectorAll('dialog.compare-dialog .cmp-table tbody tr');
      return rows.length >= 5;
    });
    const compare = await page.evaluate(() => {
      const d = document.querySelector('dialog.compare-dialog');
      const rows = [...d.querySelectorAll('.cmp-table tbody tr')];
      return {
        indexedDisabled: d.querySelector('[data-cmp-mode="indexed"]').disabled,
        rawActive: d.querySelector('[data-cmp-mode="raw"]').classList.contains('on'),
        note: !!d.querySelector('.cmp-mode-note'),
        noteText: (d.querySelector('.cmp-mode-note') || {}).innerText || '',
        dashCells: rows.map(r => r.cells[4].innerText.trim()),
        pids: rows.map(r => (r.cells[0].innerText.match(/P\d+/) || [''])[0]),
      };
    });
    assert.equal(compare.indexedDisabled, true, '归一化 (100) 按钮未禁用');
    assert.equal(compare.rawActive, true, '未自动锁定原值刻度');
    assert.ok(compare.note, '缺少口径锁定说明');
    assert.equal(compare.dashCells.length, 5, '五强营收应有 5 行');
    compare.dashCells.forEach((cell, i) => assert.equal(cell, '—', '区间变化列 #' + i + ' 应输出不可比占位 —'));
    assert.deepEqual(compare.pids.sort(), ['P201', 'P202', 'P203', 'P204', 'P205'].sort(), '预设序列不符');
    await page.click('dialog.compare-dialog [data-cmp-close]');
    record('对比沙盘口径防护', { indexedDisabled: compare.indexedDisabled, dash: '—×5', pids: compare.pids });

    // E) 降级条直达附录 __degraded__ 筛选 + P37 详情 .detail-degraded 与三时钟
    await page.click('.snapshot-degraded-banner [data-open-degraded]');
    await page.waitForFunction(() => document.getElementById('appendix').dataset.open === 'true');
    const filter = await page.evaluate(() => {
      const sel = document.getElementById('pfStatus');
      const rows = [...document.querySelectorAll('#provRows tr')].filter(tr => tr.getClientRects().length);
      const pids = rows.map(tr => {
        return tr.dataset.sourceKey;
      }).filter(Boolean);
      const degraded = pids.filter(p => {
        if (typeof isPidDegraded === 'function') { try { return !isPidDegraded(p); } catch (e) { /* fallthrough */ } }
        const f = DDATA._freshness[p];
        return !(f && (f.freshness_status === 'stale' || f.collect_status === 'failed' ||
          ['deviation', 'fetch_failed', 'pending_alignment', 'expired'].includes(f.verification_status)));
      });
      return { value: sel.value, shown: pids.length, nonDegraded: degraded };
    });
    assert.equal(filter.value, '__degraded__', '筛选未切到 仅看过期/降级项');
    assert.ok(filter.shown > 0, '__degraded__ 筛选结果为空');
    assert.equal(filter.shown, await page.evaluate(() => PROV.filter(p=>isPidDegraded('P'+p.id)).length),
      '降级索引包含仅数据项，不需要卡片回跳控件');
    assert.deepEqual(filter.nonDegraded, [], '筛选结果混入非降级词条');
    record('降级条直达附录 __degraded__ 筛选', { shown: filter.shown });

    await page.locator('[data-mid^="M029_"] button[data-detail-module]').first().click();
    await page.waitForFunction(() => document.getElementById('moduleDetail').open);
    const detail = await page.evaluate(() => {
      const d = document.getElementById('moduleDetail');
      const text = d.innerText;
      return { degraded: !!d.querySelector('.detail-degraded'),
        hasPeriod: /所属期/.test(text), hasCollect: /采集/.test(text),
        hasSla: /SLA/.test(text), text: text.slice(0, 160) };
    });
    assert.ok(detail.degraded, 'P37 详情缺少 .detail-degraded');
    assert.ok(detail.hasPeriod && detail.hasCollect, 'P37 详情缺少三时钟（所属期/采集）文案');
    assert.ok(detail.hasSla, 'P37 详情缺少 SLA 说明');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.getElementById('moduleDetail').open);
    record('P37 详情降级块与三时钟', detail);

    // F) 双皮肤 × 320/1440 零横向溢出
    const overflow = [];
    for (const theme of ['light', 'dark']) {
      if (theme === 'dark') {
        await page.click('#themeToggle');
        await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
      }
      for (const width of [320, 1440]) {
        await page.setViewportSize({ width, height: 1000 });
        await settle(page);
        const sw = await page.evaluate(() => document.documentElement.scrollWidth);
        const themeAttr = await page.evaluate(() => document.documentElement.dataset.theme);
        if (sw > width + 1) overflow.push(theme + '@' + width + ':' + sw);
        assert.ok(sw <= width + 1, themeAttr + '@' + width + 'px 横向溢出 ' + sw);
      }
    }
    if (await page.evaluate(() => document.documentElement.dataset.theme) === 'dark') {
      await page.click('#themeToggle');
      await page.waitForFunction(() => document.documentElement.dataset.theme === 'light');
    }
    record('双皮肤 320/1440 零横向溢出', { overflow });
    await ctx.close();

    // ========== G) 删除 sample_stats 优雅跳过零报错（HTTP + 路由注入） ==========
    const base = loadDataJsPayload();
    // P84 的“接入受限”与“本轮异常”是独立维度；健康时不得凭受限状态追加异常标签。
    // 真实快照会随采集恢复，使用独立 HTTP 夹具验证指定异常组合，不改写构建产物。
    const retained = JSON.parse(JSON.stringify(base.payload));
    for (const pid of ['P28','P33','P37','P58','P72','P84']) {
      const f = retained.DDATA._freshness[pid];
      Object.assign(f, {retained_previous:true, retained_from_build_id:'fixture-retained', retained_fields:[],
        retained_dates:{}, retained_futures:false, verification_status:'not_checked', overdue_days:0,
        freshness_status:'fresh', collect_status:pid==='P84'?'failed':'success',
        degraded_reasons:[pid==='P84'?'collection_failed':'value_suspect']});
    }
    const degradedContext = await makeContext(false);
    await degradedContext.route(/\/data\.js$/, route => route.fulfill({status:200,contentType:'text/javascript; charset=utf-8',body:serializeDataJs(retained)}));
    const degradedPage = await degradedContext.newPage();
    await degradedPage.goto(origin+'/index.html',{waitUntil:'load'});
    await degradedPage.waitForFunction(()=>window.__provOK===true);
    await assertRetainedAndRestricted(degradedPage,degradedPage,'同日留值和采集失败夹具');
    await degradedContext.close();
    const healthyRestricted = JSON.parse(JSON.stringify(base.payload));
    Object.assign(healthyRestricted.DDATA._freshness.P84, { freshness_status: 'fresh', collect_status: 'success',
      verification_status: 'not_checked', degraded_reasons: [], retained_previous: false,
      retained_from_build_id: null, overdue_days: 0 });
    healthyRestricted.DDATA._verify.P84 = { s: 'ok', t: '内容新鲜', d: '', x: 'isolated healthy fixture' };
    const healthyContext = await makeContext(false);
    await healthyContext.route(/\/data\.js$/, route => route.fulfill({ status: 200,
      contentType: 'text/javascript; charset=utf-8', body: serializeDataJs(healthyRestricted) }));
    const healthyPage = await healthyContext.newPage();
    await healthyPage.goto(origin + '/index.html', { waitUntil: 'load' });
    await healthyPage.waitForFunction(() => window.__provOK === true);
    const healthyCard = healthyPage.locator('.card[data-k="84"]');
    assert.match(await healthyCard.innerText(), /受限\/接入中/);
    assert.equal(await healthyCard.locator('.health-chip').count(), 0, '非降级受限卡不得追加异常标签');
    await healthyContext.close();
    record('非降级受限卡无多余异常标签', { pid: 'P84', healthChips: 0 });
    const noStats = JSON.parse(JSON.stringify(base.payload));
    delete noStats.TOPS.P66.sample_stats;
    const ctxG = await makeContext(false);
    await ctxG.route(/\/data\.js$/, route => route.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8',
      body: serializeDataJs(noStats) }));
    const pageG = await ctxG.newPage();
    await pageG.goto(origin + '/index.html', { waitUntil: 'load' });
    await pageG.waitForFunction(() => window.__provOK === true);
    await settle(pageG);
    const graceful = await pageG.evaluate(() => {
      const mid66 = [...document.querySelectorAll('[data-mid]')].find(e => e.dataset.mid.startsWith('M047_'));
      const mid68 = [...document.querySelectorAll('[data-mid]')].find(e => e.dataset.mid.startsWith('M048_'));
      return { p66ribbon: !!mid66.querySelector('.price-band-ribbon'),
        p68ribbon: !!mid68.querySelector('.price-band-ribbon'),
        tops66: !!(typeof TOPS !== 'undefined' && TOPS.P66 && TOPS.P66.sample_stats) };
    });
    assert.equal(graceful.tops66, false, '注入校验失败：P66 sample_stats 应已删除');
    assert.equal(graceful.p66ribbon, false, 'P66 缺 sample_stats 时不得渲染价格带微条');
    assert.equal(graceful.p68ribbon, true, '同页 P68 微条应正常显示（不得整体回退或报错）');
    await ctxG.close();
    record('删除 sample_stats 优雅跳过', graceful);

    // ========== H) P37 末两点相等 → .dpill.flat；全页零个 0 值 .up 胶囊（HTTP + 路由注入） ==========
    const equalized = JSON.parse(JSON.stringify(base.payload));
    const rows37 = equalized.DDATA.P37.rows;
    assert.ok(rows37.length >= 2, 'P37 序列行数不足');
    rows37[rows37.length - 1][1] = 3633.45;
    rows37[rows37.length - 2][1] = rows37[rows37.length - 1][1];
    const ctxH = await makeContext(false);
    await ctxH.route(/\/data\.js$/, route => route.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8',
      body: serializeDataJs(equalized) }));
    const pageH = await ctxH.newPage();
    await pageH.goto(origin + '/index.html', { waitUntil: 'load' });
    await pageH.waitForFunction(() => window.__provOK === true);
    await settle(pageH);
    const flat = await pageH.evaluate(() => {
      const card = document.querySelector('.card[data-k="37"]');
      const pill = card.querySelector('.dpill');
      const zeroUps = [...document.querySelectorAll('.dpill.up,.chg.up')].filter(el => {
        const m = el.innerText.match(/([+-])\s*([\d,]+(?:\.\d+)?)/);
        return m && parseFloat(m[2].replace(/,/g, '')) === 0;
      }).map(el => el.innerText.trim());
      return { p37text: card.innerText.slice(0, 80), pillClass: pill ? pill.className : null,
        pillText: pill ? pill.innerText.trim() : null, zeroUps };
    });
    assert.ok(flat.p37text.includes('3,633.45'), 'P37 主值应保留两位小数 3,633.45：' + flat.p37text);
    assert.ok(flat.pillClass && flat.pillClass.includes('flat'), '末两点相等应渲染中性 .dpill.flat：' + flat.pillClass);
    assert.deepEqual(flat.zeroUps, [], '存在 0 值仍标红的 .up 胶囊');
    await ctxH.close();
    record('P37 精度/0 变动中性/零 0 值红胶囊', { pill: flat.pillClass, text: flat.pillText });

    // ========== I) 单文件离线版 +90 天未来时钟仍锚定快照基准日 ==========
    const bundleUrl = pathToFileURL(path.join(board, share)).href;
    const ctxA = await makeContext(true);
    const pageA = await ctxA.newPage();
    await pageA.goto(bundleUrl + '#page=strategy', { waitUntil: 'load' });
    const frameA = await shareFrame(pageA);
    const baseCal = await frameA.evaluate(() => ({
      news: document.querySelector('[data-calendar-news="P16"]').innerText,
      timeline: document.querySelectorAll('[data-cal="P16"] li').length,
      p1chip: document.querySelector('.card[data-k="1"] .chip').className,
    }));
    await ctxA.close();

    const ctxB = await makeContext(true);
    await ctxB.addInitScript(() => {
      const RealDate = Date;
      const offset = 90 * 24 * 3600 * 1000;  // 模拟未来 90 天打开
      class ShiftedDate extends RealDate {
        constructor(...args) { if (args.length === 0) super(RealDate.now() + offset); else super(...args); }
        static now() { return RealDate.now() + offset; }
      }
      window.Date = ShiftedDate;
    });
    const pageB = await ctxB.newPage();
    await pageB.goto(bundleUrl + '#page=strategy', { waitUntil: 'load' });
    const frameB = await shareFrame(pageB);
    const shifted = await frameB.evaluate(() => ({
      snap: typeof getSnapshotDate === 'function' ? String(getSnapshotDate()) : null,
      asOf: DDATA._snapshot.as_of,
      p1chip: document.querySelector('.card[data-k="1"] .chip').className,
      p1fresh: DDATA._freshness['P1'].freshness_status,
      news: document.querySelector('[data-calendar-news="P16"]').innerText,
      timeline: document.querySelectorAll('[data-cal="P16"] li').length,
      p37: document.querySelector('.card[data-k="37"] .vnum').textContent,
      health: Object.fromEntries(['P72','P84'].map(p=>[p,DDATA._freshness[p]])),
    }));
    assert.equal(shifted.snap, shifted.asOf, 'getSnapshotDate 未锚定快照基准日');
    assert.equal(shifted.snap, base.payload.DDATA._snapshot.as_of, '快照基准日须等于源数据评估日: ' + shifted.snap);
    assert.ok(shifted.p1chip.includes('c-ok'), '+90 天时钟下 P1 不得误报超期');
    assert.equal(shifted.p1fresh, 'fresh', 'P1 新鲜度状态被未来时钟改写');
    assert.equal(shifted.news, baseCal.news, 'P16 议息新闻内容被未来时钟清空/改写');
    assert.equal(shifted.timeline, baseCal.timeline, 'P16 议息时间线被未来时钟清空');
    assert.equal(shifted.p37, Number(base.payload.DDATA.P37.rows.at(-1)[1]).toLocaleString('en-US',
      {minimumFractionDigits:2, maximumFractionDigits:2}), '离线包须保留实际快照与两位小数');
    for(const pid of ['P72','P84']) assert.deepEqual(shifted.health[pid],JSON.parse(JSON.stringify(base.payload.DDATA._freshness[pid])));
    await ctxB.close();
    record('离线包 +90 天时钟锚定', { snap: shifted.snap, p1: shifted.p1fresh, timeline: shifted.timeline });

    assert.deepEqual(errors, [], '全部子场景零页面错误');
    console.log(JSON.stringify({ result: 'PASS', checks: results.length, pageErrors: errors.length, results }, null, 1));
  } finally {
    for (const context of contexts) await context.close().catch(() => {});
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
