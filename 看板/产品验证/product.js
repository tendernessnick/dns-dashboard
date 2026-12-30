/* 看板/产品验证/product.js
 * DNS 产品部 & 设计部「产品机会与设计验证」模块
 * 挂载接口：window.DNSProduct.mount(root, { page, data }) / unmount(root)
 * page 支持：'product' | 'design'
 * 约束：零自动挂载、幂等、独立作用域([data-dns-product])、纯 DOM textContent 防 XSS、
 *       零第三方依赖、零网络请求、兼容 HTML 内联与离线单文件版。
 */
(function (global) {
  'use strict';

  var VERSION = '1.0.0-20261227';
  var STORE_PREFIX = 'dns_product_v1:';
  var INSTANCES = typeof WeakMap === 'function' ? new WeakMap() : null;
  var MEM_STORE = Object.create(null);

  var CATEGORIES = [
    { key: 'all', label: '全部品类' },
    { key: 'charger', label: '充电器' },
    { key: 'powerbank', label: '充电宝' },
    { key: 'cable', label: '数据线' },
    { key: 'audio', label: '无线耳机' },
    { key: 'tag', label: '防丢卡' },
    { key: 'dock', label: '扩展坞（基盘）' }
  ];
  var CAT_LABEL = {
    charger: '充电器',
    powerbank: '充电宝',
    cable: '数据线',
    audio: '无线耳机',
    tag: '防丢卡',
    dock: '扩展坞'
  };

  var DESIGN_DIMS = [
    { key: 'all', label: '全部维度' },
    { key: 'structure', label: '结构与散热' },
    { key: 'interaction', label: '操作与交互' },
    { key: 'material', label: '材料与表面' },
    { key: 'portability', label: '携带与收纳' },
    { key: 'repair', label: '可维修与合规' }
  ];

  var EVIDENCE_LABELS = {
    teardown: { label: '拆解实测原文', cls: 'is-ok', card: 'is-measured' },
    review: { label: '评测+基础实测', cls: 'is-info', card: 'is-official' },
    official: { label: '公开官网·待拆解', cls: 'is-warn', card: 'is-gap' },
    conflict: { label: '原文口径冲突', cls: 'is-stop', card: 'is-conflict' }
  };

  var RISK_FILTERS = [
    { key: 'all', label: '全部关注点' },
    { key: 'marketing', label: '宣传口径易误导' },
    { key: 'compliance', label: '法规与强制标准' },
    { key: 'thermal_power', label: '温升与功率分配' },
    { key: 'gap', label: '信息缺失待核' }
  ];

  var CHK_STATUS_LABEL = {
    todo: '待验证',
    pass: '通过',
    blocked: '阻塞',
    na: '不适用'
  };

  /* ==================== 真实可核验样本库（17款，覆盖全部5品类） ====================
   * 所有参数与引述均取自仓库内「看板数据固化/图文数据/」原始 *_正文.md 或官方公开规格。
   * 未测或缺失项统一显式标注“缺失/待实测”，严禁常识虚构。
   */
  var CATALOG = [
    /* ---------- 充电器（4款） ---------- */
    {
      id: 'thinkplus-67w',
      category: 'charger',
      brand: '联想 thinkplus',
      name: '67W 2C1A 氮化镓快充',
      model: 'MCSD067B1',
      maker: '深圳市和宏实业股份有限公司',
      date: '2026-12-05',
      evidenceType: 'teardown',
      riskTags: ['thermal_power', 'compliance'],
      dims: ['structure', 'material', 'portability', 'repair'],
      form: '口红立柱式 2C1A · 可折叠半包胶国标插脚',
      sizeWeight: '62.78×31.51×38.04 mm / 102.3 g（实测）',
      coreSpecs: 'C1/C2 盲插 67W Max（PD3.2/AVS/PPS/QC5）；A 口 30W Max；C1+C2=45+20W；三口=45+15W（60W Max）',
      benchmarkFit: '适合对标：双 C 盲插 67W 策略、口红立柱小截面、新国标半包胶折叠插脚、102.3 g 重量控制与三维多板堆叠空间利用率。',
      marketingTrap: '注意点：标称 67W 指单 C 口峰值；三口同充总功率降至 60W Max（45W+15W）。套装附带 1.8 m 240W E-Marker 硅胶线，但数据规格仅 USB 2.0。',
      validationAdvice: '1) 25℃/40℃ 密闭箱测 C1+C2 45W+20W 连续 2h 壳温与降功率曲线；2) 复核折叠插脚弹片压接经 5,000 次开合后的接触电阻与温升；3) 包装明示附线仅 USB 2.0。',
      dataGap: '本篇本地拆解未附满载转换效率曲线、纹波数据及整机热成像温度值，待实验室补测。',
      structure: '一主三副板（输入/输出/变压器/A口）三维堆叠，外围金属散热片+白色导热胶填充，折叠插脚经弹片压接供电。全套英集芯方案（IP2075_38D + IP2028 + IP2723T + IP2726）。',
      interaction: '双 C 口盲插无主副口学习成本；附赠亲肤硅胶 1.8 m 长线解决床头/差旅取电距离。',
      material: '磨砂与高光亮面双拼撞色外壳（超声波焊接）；凹印“67”标识；亲肤硅胶线身。',
      gained: '102.3 g 轻量化+双 C 盲插+和宏自造可控工艺；半包胶插脚贴合新国标防触电与防刮包。',
      sacrificed: '超声波焊接外壳不可无损拆修；三口同充总功率回落至 60W；亮面拼接区易留划痕与指纹。',
      certNote: '可折叠半包胶新国标插脚；协议芯片 IP2723T 具 USB-IF PD3.0 PPS TID:3135（整机级 3C 证书号需核查原厂台账）。',
      evidenceLimit: '本地拆解正文确认制造方与方案器件，但未包含第三方实验室连续满载热成像及跌落可靠性结论。',
      openQuestions: '对比竞争对手双路独立反激（如海赛力 C3 Pro），单路反激+双二次降压的满载温升与 BOM 成本差值是多少？',
      sourceName: '充电头网拆解报告（本地原文）',
      sourceUrl: 'https://www.chongdiantou.com/archives/1796381013262.html',
      localPath: '看板数据固化/图文数据/充电头网拆解/20261205/联想thinkplus 67W 2C1A氮化镓快充/',
      localPhotos: '照片1.jpg、照片2.jpg'
    },
    {
      id: 'apple-70w-a3543',
      category: 'charger',
      brand: 'Apple 苹果',
      name: '新款 70W USB-C 氮化镓快充',
      model: 'A3543（插脚模块 A3612）',
      maker: '赛尔康技术（深圳）有限公司',
      date: '2026-11-10',
      evidenceType: 'teardown',
      riskTags: ['compliance', 'thermal_power'],
      dims: ['structure', 'material', 'portability'],
      form: '单 USB-C 豆腐块 · 可拆卸新国标包胶插脚',
      sizeWeight: '64.98×64.91×28.49 mm / 163.4 g（实测）',
      coreSpecs: '单 C 口 70W；PD3.2 SPR AVS（9–15V 3.0A / 15–20V 3.4A）+ 20.6V 3.4A；实测 iPhone 18 Pro Max 52.06W，MBP 16" 67.74W',
      benchmarkFit: '适合对标：PD3.2 SPR AVS 动态调压握手兼容性、新国标包胶可拆插脚、定制硅胶垫+石墨导热贴纸的被动散热基准。',
      marketingTrap: '注意点：虽为“全球旅行可换头”，但升级为“交流电源接口 2”，旧款苹果延长线与旅行转接头不直接通用，且包装不含数据线。',
      validationAdvice: '1) 核查自研充电器 PD3.2 SPR AVS 在 9–20V 区间步进调压稳定性；2) 评估可拆插脚在插拔 1,000 次后的锁止间隙与接地连续性。',
      dataGap: '本地拆解未附持续满载温升实测曲线；本地目录未下载到对应配图。',
      structure: '平面变压器+6 颗丰宾 400V 22μF 电解电容，定制塑料骨架分区隔离；纳微 NV6017C + 英飞凌 CYPDC1185B2-32E；正背面覆定制黑色硅胶垫。',
      interaction: '极简零屏零键设计；插脚尖端略凸出便于单手拨出，但单口无法同时充多设备。',
      material: '白色高光亮面阻燃 PC 外壳，内壁大面积黑色石墨导热贴纸；镀镍圆头交流插针。',
      gained: '严苛绝缘隔离与 AVS 生态标杆；支持更换延长线与旅行头（接口 2）。',
      sacrificed: '体积重量显著高于国产多口 67W（163.4 g vs 102.3 g）；仅单 C 口且不附线；亮面易刮花。',
      certNote: '3C、KC、BSMI、SAFETY MARK、PSE、ISC 及 VI 级能效认证（铭牌实拍/拆解原文）。',
      evidenceLimit: '单款拆解原文未给出与旧版 70W 的长期热衰减及售价性价比对照。',
      openQuestions: '中高端单/双口快充是否值得为可换插脚预留接口空间，还是继续押注固定折叠插脚轻量化？',
      sourceName: '充电头网拆解报告（本地原文）',
      sourceUrl: 'https://www.chongdiantou.com/archives/1794282970326.html',
      localPath: '看板数据固化/图文数据/充电头网拆解/20261110/苹果新款70W USB-C氮化镓快充/',
      localPhotos: '暂无本地配图（采集记录：未下载到）'
    },
    {
      id: 'haisaili-c3pro',
      category: 'charger',
      brand: '海赛力',
      name: 'C3 Pro 70W 智显氮化镓充电器',
      model: 'C3 Pro',
      maker: '深圳市分形探索科技有限公司',
      date: '2026-10-29',
      evidenceType: 'teardown',
      riskTags: ['marketing', 'thermal_power'],
      dims: ['structure', 'interaction', 'material'],
      form: '2C1A 智显方盒 · TFT 彩屏 + 触摸按键',
      sizeWeight: '54.49×34.63×43.50 mm / 120.7 g（实测）',
      coreSpecs: 'C1/C2 单口 70W Max（实测支持 PD3.2 SPR AVS 51.47W）；C1+C2=45+20W；三口=45+10+10W（65W Max）',
      benchmarkFit: '适合对标：双路独立 QR+SR（无二次降压，减损耗发热）；65℃ 温度开关硬保护；E-Marker 线缆检测对排障的用户价值。',
      marketingTrap: '注意点：“70W 三合一”仅单 C 峰值，三口同充为 65W；“Apple 设备秒识别”依赖特定握手/固件维护，非 USB-IF 标准特性，后续新机型存在识别滞后风险。',
      validationAdvice: '1) 核验 TFT 彩屏在 45℃ 以上高温环境长期点亮是否残影/衰减；2) 测试“线缆检测”在混插非标/无芯片线时是否误报；3) 验证 65℃ 温度开关触发是否造成充电反复断连。',
      dataGap: '拆解原文未给出双路架构实测满载效率、屏幕额外待机功耗及长期寿命数据；待补测。',
      structure: '两颗英集芯合封 GaN（IP2075_38D + IP2075_34S）双路独立反激，省去二次降压；两侧黄铜散热片+灰色导热胶；华恺威 HKW9700 65℃ 温度开关。',
      interaction: '正面隐藏式 TFT 彩屏 + 电容触摸键（单击切屏、长按 2s 翻转），实时显示各口功率、设备名与线材等级。',
      material: '浅雾白防火外壳+准分子 UV 涂层（抗指纹耐脏）；正面高透黑亮面视窗；附带铝壳编织线。',
      gained: '功率与线缆瓶颈一眼可见；双路独立减少二级降压热损；外观抗指纹。',
      sacrificed: '屏幕驱动小板+MCU+Flash 增加 BOM 成本与故障点；120.7 g 重于无屏 67W；高透黑面板易沾指纹划痕。',
      certNote: '3C 认证（拆解原文铭牌记录）。',
      evidenceLimit: '单次拆解验证了“iPhone 18 Pro Max”识别可用，未验证跨代/安卓机识别覆盖率及售后返修率。',
      openQuestions: '智显屏在差旅多口快充上是真正降低焦虑，还是增加误触、光污染（床头）与退货风险？',
      sourceName: '充电头网拆解报告（本地原文）',
      sourceUrl: 'https://www.chongdiantou.com/archives/1793243002476.html',
      localPath: '看板数据固化/图文数据/充电头网拆解/20261105/海赛力C3 Pro 70W智显氮化镓充电器/',
      localPhotos: '照片1.jpg、照片2.jpg'
    },
    {
      id: 'huntkey-s67',
      category: 'charger',
      brand: '航嘉 Huntkey',
      name: '高能 S67 Mini 氮化镓快充',
      model: 'HKC06711061-0E1',
      maker: '深圳市航嘉驰源电气股份有限公司',
      date: '2026-11-01',
      evidenceType: 'teardown',
      riskTags: ['marketing', 'thermal_power'],
      dims: ['structure', 'material', 'portability'],
      form: '2C1A 紧凑方块 · 折叠新国标插脚',
      sizeWeight: '51.33×30.44×52.03 mm（重量缺失未载）',
      coreSpecs: 'C1/C2 盲插 67W（PD3.2/AVS/PPS/UFCS 2.0）；A 口 33W Max；三口=45W Max+15W；220V 满载效率 92.06%，待机约 0.2 W',
      benchmarkFit: '适合对标：220V 满载转换效率 92.06% 与待机 0.2 W 实测基准；UFCS 2.0 融合快充兼容性；三块 PCB 立体堆叠。',
      marketingTrap: '注意点：宣传“相比传统充电器体积减小约 40%”，原文未披露对照基准机型尺寸，不可直接跨品牌横向引用。',
      validationAdvice: '1) 统一按体积功率密度（W/cm³）对比（本机约 0.82 W/cm³），禁用模糊“缩小 XX%”；2) 复核 110V 低压满载效率与温升。',
      dataGap: '本地拆解原文未给出整机实测重量与 110V 满载转换效率、壳温峰值。',
      structure: '三块 PCB 立体堆叠；南芯 SCV3059AQ 合封 GaN + 两颗智融 SW3561H 二次降压 SoC；金属散热片+导热胶灌封+独立绝缘支架。',
      interaction: '双 C 盲插，无屏幕干扰；配套 1.52 m 黑色编织线自带魔术贴理线带。',
      material: '银灰色金属漆质感外壳+黑色输出面板，斜切倒角过渡；锌合金+注塑拼接线头。',
      gained: '实测效率达 92.06%（220V），协议覆盖 UFCS 2.0/小米秒充/AVS，机身紧凑（约 81.3 cm³）。',
      sacrificed: '金属漆质感涂层在耐磨抗磕碰上需验证是否掉漆；三口同充同样回落至 45+15W。',
      certNote: '3C 认证（拆解原文铭牌记录）。',
      evidenceLimit: '效率数值仅援引前文 220V 评测结果，缺少 110V 宽电压与高温环境衰减数据。',
      openQuestions: '在 65–70W 价位段，UFCS 2.0 认证带来的国内安卓客群增益是否能抵消授权与调试成本？',
      sourceName: '充电头网拆解报告（本地原文）',
      sourceUrl: 'https://www.chongdiantou.com/archives/1793356380836.html',
      localPath: '看板数据固化/图文数据/充电头网拆解/20261105/航嘉高能S67 Mini氮化镓快充/',
      localPhotos: '照片1.jpg、照片2.jpg'
    },

    /* ---------- 充电宝（4款） ---------- */
    {
      id: 'xiaomi-wpb1026s',
      category: 'powerbank',
      brand: 'Xiaomi 小米',
      name: '金沙江 10000mAh 45W 新国标超薄磁吸',
      model: 'WPB1026S',
      maker: '东莞市奥海科技股份有限公司（小米通讯委托）',
      date: '2026-10-27',
      evidenceType: 'teardown',
      riskTags: ['compliance', 'thermal_power'],
      dims: ['structure', 'material', 'portability', 'repair'],
      form: '10000mAh 单 C 口超薄磁吸',
      sizeWeight: '102.05×70.56×13.21 mm / 195.4 g（实测）',
      coreSpecs: '额定能量 36.77Wh（2×ATL 4850mAh 3.79V 串联）；有线 45W（实测 iPhone 18 Pro 44.86W）；无线 20W；有线+无线同充 15W',
      benchmarkFit: '适合对标：两串架构压薄至 13.21 mm 且兼顾 45W 有线；双路独立 NTC 测温+屏蔽 FPC；网页免装 App 查健康度/循环/单节电压。',
      marketingTrap: '注意点：“45W 有线 + 20W 无线”不能同时满跑，边充边放/同充时总输出降至 15W；10000mAh 为电芯标称级，5V 额定输出容量为 5.8Ah（5800mAh）。',
      validationAdvice: '1) 按 GB 47372-2026 复核针刺/挤压/300 次循环析锂与唯一码溯源；2) 实测无线 20W 在手机壳厚度 2 mm 下的温升与降功率时间点；3) 核验 15W 同充切换逻辑是否平顺。',
      dataGap: '本地拆解未含无线 20W 实际发射效率、整机循环 300 次后容量保持率及磁吸拉力（N/gf）实测值。',
      structure: '两片 ATL 436678B 串联，上下两块小板 FPC 互联；芯海 CPW3261 + 易冲 WB8128 + CPS1010 鉴权 + 南芯 SC8723；两路独立 NTC + 石墨烯贴纸 + 屏蔽 FPC。',
      interaction: 'USB-C 连电脑登录官方网页即可读取电芯健康/循环/温度，无需强装手机 App；侧边独立无线状态灯。',
      material: '一体铝合金 CNC 喷砂深灰外壳（抗指纹不硌手）；内部金属卡扣+缓冲泡棉；附 13.5 cm 编织短线。',
      gained: '13.21 mm 同容量轻薄标杆；铝合金散热导热与质感佳；免 App 网页溯源更轻量。',
      sacrificed: '铝合金外壳对无线充电磁屏蔽要求高、需额外屏蔽 FPC 与加工成本；仅单 USB-C 口且无支架/数显。',
      certNote: 'GB 47372-2026 新国标 + CCC（电芯本体亦印 CCC）；建议安全使用年限 5 年。',
      evidenceLimit: '单件拆解核实结构与协议握手，未测高低温极端环境与长期掉漆/阳极耐刮性。',
      openQuestions: '10000mAh 超薄磁吸用户更偏爱“铝合金+无屏极简”还是“电量百分比数显+折叠支架”？需实盘样本验证。',
      sourceName: '充电头网拆解报告（本地原文）',
      sourceUrl: 'https://www.chongdiantou.com/archives/1793011839588.html',
      localPath: '看板数据固化/图文数据/充电头网拆解/20261105/小米金沙江10000mAh 45W 新国标超薄磁吸移动电源/',
      localPhotos: '照片1.jpg、照片2.jpg'
    },
    {
      id: 'ugreen-pb574',
      category: 'powerbank',
      brand: 'UGREEN 绿联',
      name: '5000mAh 20W 新国标超薄磁吸无线充',
      model: 'PB574（P/N 85928）',
      maker: '东莞市海陆通实业有限公司（绿联委托）',
      date: '2026-11-11',
      evidenceType: 'conflict',
      riskTags: ['compliance', 'gap'],
      dims: ['structure', 'material', 'portability', 'repair'],
      form: '5000mAh 超薄随行磁吸 · 单 C 口',
      sizeWeight: '103.02×71.01 mm / 124.6 g；厚度原文冲突：卡尺段 8.60 mm vs 总结段 9.29 mm',
      coreSpecs: '电芯 ATL 506578B（5000mAh / 3.92V / 19.6Wh）；有线 20W（实测 19.20W）；无线 15W Max；支持 App/网页查健康与电芯编码',
      benchmarkFit: '适合对标：双追溯二维码机身排布、独立高精度电量计（必易微 KP691030，SOC 误差≤3% 口径）与单芯超薄堆叠（伏达 NU6801 + NU17113）。',
      marketingTrap: '注意点：原文正文章节卡尺测得厚度 8.60 mm，但文末总结段误写/冲突为 9.29 mm！引用竞品厚度数据前必须二次实测复核，严禁直接摘抄摘要。',
      validationAdvice: '1) 购样用游标卡尺多点复核中心与边缘厚度（排查 8.60 vs 9.29 mm）；2) 实测无线充吸力与手机贴合温升；3) 核验必易微电量计在低温下的 SOC 跳变。',
      dataGap: '① 原文厚度口径内部冲突（差 0.69 mm）；② 无 15W 无线持续输出功率/温升曲线与磁吸拉力数据。',
      structure: '铝合金底壳+白色塑料前壳卡扣封装，内贴高温胶带与石墨导热贴；ATL 506578B 软包+独立 10K NTC；紫光同芯 T91-206 鉴权。',
      interaction: '金属中框齐平电源键；USB-C 线直连手机“绿联智联”APP 或电脑网页读取循环/温度/电芯追溯码。',
      material: '星光银阳极氧化铝合金背壳 + 灰白亲肤磁吸贴合面板（防刮伤手机背板与镜头）。',
      gained: '124.6 g 极轻随身体验；亲肤面防刮镜头；机身双追溯二维码符合新国标合规趋势。',
      sacrificed: '5000mAh 仅够应急补电；20W 有线/无支架；浅灰亲肤面长期摩擦易泛黄脏污（待验证）。',
      certNote: 'GB 47372-2026 新国标 + CCC；原文载通过针刺/140℃热箱/2.5吨挤压/1.3倍过充及800次循环（厂商/拆解叙述，未附检测报告编号）。',
      evidenceLimit: '原文存在 8.60 mm vs 9.29 mm 自相矛盾，且安全测试项未附 CMA/CNAS 报告号，仅作线索不可直接当认证结论。',
      openQuestions: '在 5000mAh 磁吸档位，独立电量计芯片增加的 BOM 是否显著降低“电量显示不准”差评？',
      sourceName: '充电头网拆解报告（本地原文·含口径冲突标注）',
      sourceUrl: 'https://www.chongdiantou.com/archives/1794303562730.html',
      localPath: '看板数据固化/图文数据/充电头网拆解/20261111/绿联5000mAh 20W新国标超薄磁吸无线充移动电源/',
      localPhotos: '照片1.jpg、照片2.jpg'
    },
    {
      id: 'ugreen-pb514',
      category: 'powerbank',
      brand: 'UGREEN 绿联',
      name: '22.5W 20000mAh 新国标移动电源',
      model: 'PB514（P/N 16949）',
      maker: '深圳市富士达工业有限公司（绿联委托）',
      date: '2026-12-25',
      evidenceType: 'teardown',
      riskTags: ['marketing', 'compliance', 'thermal_power'],
      dims: ['structure', 'interaction', 'material', 'repair'],
      form: '20000mAh 2C1A · 隐藏式 188 数显屏',
      sizeWeight: '116.6×71.3×29.9 mm / 362.1 g（实测）',
      coreSpecs: '额定能量 74Wh（2×亿纬锂能 126280GS3 10000mAh 并联）；单 C/A 最高 22.5W；双 C 输入 20W；多口总输出仅 5V3A（15W）',
      benchmarkFit: '适合对标：新国标入门大容量（74Wh 低于 100Wh 乘机线）控制 BOM 架构（智融 SW6236H + 普冉 PY32F005 + 沁恒 CH32L103）；防滑纹理+V0 阻燃外壳。',
      marketingTrap: '注意点：单口标称 22.5W，但三口/多口同充骤降至 5V3A（15W）共享；且 APP 连接**必须使用支持数据传输的 C 线**（若用户误插纯充电线会连不上）。',
      validationAdvice: '1) 核验 20W 自充耗时与高密度软包电芯满充温升；2) 包装与说明书醒目提示“查健康需使用数据线（非仅充电线）”；3) 复核多口同时 15W 是否引发客户误认为故障退货。',
      dataGap: '本地拆解未载实测能量转换率（Wh 实际放出值）与充满自充时长。',
      structure: '两颗亿纬锂能 10000mAh 软包并联，耐高温胶带+缓冲泡棉固定，NTC 测温；主控 SW6236H + 双 MCU 分担 BMS 与有线 APP 通信。',
      interaction: '侧面隐藏式 188 LED 数显屏（连 APP 时显通信图标）；有线直连支持开启 iPhone 灵动岛进度。',
      material: 'V0 级阻燃外壳，背面与底面防滑纹理（耐磨防刮抗指纹）；提供银/粉/蓝三色。',
      gained: '成熟高集成单芯片方案压低售价；74Wh 合规可上机；数显+防滑外观实用耐造。',
      sacrificed: '29.9 mm 偏厚重（362.1 g）；多口同充仅 15W；缺少无线/自带线与 45–65W 笔电快充能力。',
      certNote: 'GB 47372-2026 新国标认证（生产日期 2026-11-28，拆解原文）。',
      evidenceLimit: '单机拆解未测 74Wh 下 5V/9V 放电实际容量与低温衰减。',
      openQuestions: '入门大容量新国标移动电源中，“有线连 APP 查健康”用户真实启用率有多高？',
      sourceName: '充电头网拆解报告（本地原文）',
      sourceUrl: 'https://www.chongdiantou.com/archives/1798109853639.html',
      localPath: '看板数据固化/图文数据/充电头网拆解/20261226/绿联22.5W 20000mAh新国标移动电源/',
      localPhotos: '照片1.webp、照片2.webp'
    },
    {
      id: 'baseus-e00328',
      category: 'powerbank',
      brand: 'Baseus 倍思',
      name: 'PicoGo Pro 100W 随身充移动电源',
      model: 'E00328（APP 名 PicoGo AR11）',
      maker: '深圳市倍思科技有限公司',
      date: '2026-11-05',
      evidenceType: 'teardown',
      riskTags: ['marketing', 'compliance', 'thermal_power'],
      dims: ['structure', 'interaction', 'portability', 'repair'],
      form: '20000mAh 伸缩线(83cm) + 挂绳分离线(26.5cm) + 1C1A',
      sizeWeight: '136.28×56.60×49.83 mm / 502.9 g（实测）',
      coreSpecs: '73Wh（4×亿纬锂能 21700 串联）；单 C/伸缩线 100W Max、65W 自充；C线+C=65+35W；C+A=15W Max；NFC 碰一碰查健康与 3C',
      benchmarkFit: '适合对标：NFC 碰一碰免插线溯源交互（聚辰 N591）显著优于有线连 APP；4 串 21700 圆柱电芯+芯海 CPW6430/CBM8582 均衡管理。',
      marketingTrap: '注意点：① 高集成换来 **502.9 g（超 1 斤）与近 50 mm 厚度**，并非轻量“随身”；② C 口+A 口同充仅 15W Max；③ 附带 26.5 cm 挂绳线虽支持 100W/5A，数据仅 USB 2.0。',
      validationAdvice: '1) 对伸缩线卷线盘做 ≥5,000 次全行程抽拉寿命与卡滞测试；2) 实测 100W 持续放电至自动保护的壳温与剩余电量；3) 核验 NFC 贴纸在金属包内/厚壳手机下的唤醒距离。',
      dataGap: '本地拆解未载 100W 持续满载温升曲线、伸缩线拉断/疲软测试及 NFC 对 iOS/安卓机型的兼容覆盖率。',
      structure: '上层自动伸缩卷线盘、中下层双板堆叠+4 节 21700（黑色一体支架+白胶+导热胶+NTC）；芯海 CPW6430 + 南芯 SC8815A + 芯海 CBM8582。',
      interaction: '自带磁吸收纳 83 cm 伸缩线+挂绳式可拆卸 26.5 cm 短线；背面 NFC 轻碰即弹窗查 3C/健康/分串电压。',
      material: '大 R 角银色金属光泽涂层壳体 + 高光饰板（隐藏 188 数显）；扁平高白编织伸缩线。',
      gained: '出门少带两根线且支持笔电 100W 应急；NFC 查电芯健康比插线更无痛；21700 电芯一致性好。',
      sacrificed: '502.9 g 砖头级重量与 49.83 mm 厚度牺牲口袋便携；卷线盘机械结构带来长期卡滞风险。',
      certNote: '3C 认证 + 新国标（支持 App 内一键跳查 3C 证书官网，拆解原文）。',
      evidenceLimit: '单件拆解未覆盖高强度出差半年后的卷线盘回弹衰减与亮面饰板耐磨性。',
      openQuestions: 'NFC 碰一碰溯源比“有线连 App”多出的芯片/天线成本，是否能带来足够口碑与合规溢价？',
      sourceName: '充电头网拆解报告（本地原文）',
      sourceUrl: 'https://www.chongdiantou.com/archives/1793876428261.html',
      localPath: '看板数据固化/图文数据/充电头网拆解/20261105/倍思PicoGo Pro 100W随身充移动电源/',
      localPhotos: '照片1.jpg、照片2.jpg'
    },

    /* ---------- 数据线（2款） ---------- */
    {
      id: 'belkin-tb5',
      category: 'cable',
      brand: 'Belkin 贝尔金',
      name: 'Connect Thunderbolt 5 数据线（1m 无源）',
      model: 'Connect TB5（无源 1m）',
      maker: 'Belkin（拆解 E-Marker：eEver 钰群）',
      date: '2026-10-22',
      evidenceType: 'teardown',
      riskTags: ['marketing', 'compliance'],
      dims: ['structure', 'material', 'portability'],
      form: '1 m 无源雷电 5 全功能线 · 满 PIN 镀金',
      sizeWeight: '端到端实测 103 cm / 44.4 g / 线径 4.43 mm',
      coreSpecs: 'E-Marker 钰群 EJ903W（50V 5A 240W EPR，USB Gen 4，TID/XID 6918/748）；双向 80Gbps；单向 Boost 120Gbps；双屏 8K/60Hz',
      benchmarkFit: '适合对标：编织层+铝箔双重屏蔽、7 根抗拉纤维、独立镀银屏蔽同轴线芯、钢壳+铜箔根部屏蔽与加长网尾结构。',
      marketingTrap: '注意点：“雷电 4 三倍带宽 / 120Gbps”仅在 Bandwidth Boost **单向非对称视频模式**下生效，常规数据读写为双向 80Gbps；多屏 4K/144Hz 或 8K 取决于主机 GPU 原生支持。',
      validationAdvice: '1) 高低温与万次弯折后复测高速眼图与 50V/5A 压降；2) 包装与详情页必须分写“双向 80Gbps / 单向 Boost 120Gbps”；3) 核查 E-Marker TID 与整线 Intel 认证号一一对应。',
      dataGap: '本地拆解未做实测 80Gbps 持续读写速率、240W 满载端子温升及 10,000 次插拔/摇摆测试。',
      structure: '端子钢壳+铜箔根部屏蔽+PCB 小板焊接；EJ903W 芯片置于单端小板；内芯含 7 根抗拉纤维与多根独立镀银屏蔽同轴线。',
      interaction: '一端印雷电“5”标识、一端印品牌 logo，方便盲辨高速线缆避免混用降速。',
      material: '黑色橡胶外皮（4.43 mm 较粗偏挺）+ 黑色磨砂端子壳 + 加长缓冲网尾 + 满 PIN 镀金触点。',
      gained: '真无源满血 80/120Gbps + 240W EPR；双重屏蔽抗干扰与抗拉结构扎实。',
      sacrificed: '4.43 mm 线径偏粗硬（44.4 g），不如编织软线好盘卷；1 m 线长对远距离桌面走线偏短。',
      certNote: 'Intel 雷电 5 认证（包装原文）；E-Marker EJ903W 具 USB-IF TID/XID 6918/748（拆解芯片资料）。',
      evidenceLimit: '单条线拆解证明内部物料完整，但无不同品牌雷电 5 线在热插拔与长期弯折下的横向良率数据。',
      openQuestions: '普通桌面用户是否能接受 4.43 mm 粗橡胶外皮换来的低价/耐用性，还是愿意为更柔软编织外被支付溢价？',
      sourceName: '充电头网拆解报告（本地原文）',
      sourceUrl: 'https://www.chongdiantou.com/archives/1792634332039.html',
      localPath: '看板数据固化/图文数据/充电头网拆解/20261105/贝尔金240W雷电5数据线/',
      localPhotos: '照片1.jpg、照片2.jpg'
    },
    {
      id: 'bundled-240w-usb2',
      category: 'cable',
      brand: '行业对照样本',
      name: '充电器/充电宝附赠“240W E-Marker”线对照',
      model: 'MCSD067B1 附线 / C3 Pro 附线 / E00328 挂绳线',
      maker: '多品牌套装附赠样本（本地拆解交叉）',
      date: '2026-12-05',
      evidenceType: 'teardown',
      riskTags: ['marketing', 'gap'],
      dims: ['material', 'portability'],
      form: '硅胶 / 编织 / 挂绳三种 C-to-C 充电线',
      sizeWeight: '1.8 m 硅胶线（联想） / 编织线（海赛力） / 26.5 cm 挂绳线（倍思）',
      coreSpecs: '电力 E-Marker：50V 5A 240W EPR（联想/海赛力）或 20V 5A 100W（倍思）；数据传输：**实测全部仅 USB 2.0**',
      benchmarkFit: '适合对标：用于**防止误导与明确规格分层**——大功率充电线可安心用 240W E-Marker 配轻软线身（如亲肤硅胶），但必须和全功能高速线明确区分。',
      marketingTrap: '注意点：电商常见把“240W 满血线”模糊宣传成“全能顶配线”；实测三份本地拆解附赠线数据速率**全部仅 USB 2.0（480Mbps）**，接显示器无信号、传 SSD 极慢。',
      validationAdvice: '1) 所有 100W/240W 充电线在包装与网尾蚀刻明确标注“USB 2.0 充电线”或“40/80Gbps 全功能”；2) 硅胶外被须做耐油污与防缠绕老化测试。',
      dataGap: '本地拆解仅读取 E-Marker 报文，未披露附带线的线芯铜丝截面积（AWG）、温升与弯折寿命数据。',
      structure: '相比雷电5同轴线，USB 2.0 供电线省去高速同轴与重屏蔽，内部仅需供电正负线、CC、VCONN 与 2 根 USB 2.0 信号线。',
      interaction: '网尾印“5A/7A”或功率标识可帮助用户识别供电等级，但缺少“仅 USB 2.0”提示容易被误接扩展坞。',
      material: '亲肤硅胶（柔软耐弯折但易吸灰）、高密度编织（耐磨但偏挺）与注塑挂绳短线。',
      gained: '线身更细更软、成本大幅低于全功能高速线，同时完全满足 EPR 240W / PD3.1 供电握手。',
      sacrificed: '完全不具备视频输出（DP Alt）与高速数据传输能力，插错场景会直接被判为“坏线/假货”引发差评。',
      certNote: '内置 E-Marker 芯片（联想/海赛力/倍思三款均由 KM003C 实测读取，未核查整线独立 USB-IF 认证号）。',
      evidenceLimit: '系跨三份拆解原文抽取的附赠线实测对照，不含独立零售高速数据线的价格与退货率样本。',
      openQuestions: '在充电器套装里加印“仅充电 · USB 2.0”激光丝印是否能显著减少接显示器无信号的售后工单？',
      sourceName: '本地三份充电头网拆解原文交叉核对',
      sourceUrl: 'https://www.chongdiantou.com/archives/1796381013262.html',
      localPath: '看板数据固化/图文数据/充电头网拆解/20261205/联想thinkplus 67W 2C1A氮化镓快充/',
      localPhotos: '照片1.jpg、照片2.jpg（海赛力/倍思目录亦有对应图）'
    },

    /* ---------- 扩展坞（3款，公开官网规格，明确标注本地暂无拆解） ---------- */
    {
      id: 'caldigit-ts4',
      category: 'dock',
      brand: 'CalDigit',
      name: 'CalDigit TS4 雷电 4 扩展坞（行业基准）',
      model: 'TS4',
      maker: 'CalDigit（外部公开规格）',
      date: '2026-12-27（核对日）',
      evidenceType: 'official',
      riskTags: ['thermal_power', 'gap'],
      dims: ['structure', 'material', 'portability'],
      form: '18 口桌面雷电 4 扩展坞 · 外置 230W 砖头电源',
      sizeWeight: '141×42×113 mm / 0.64 kg（不含外置电源砖；官方规格）',
      coreSpecs: 'Thunderbolt 4（40Gbps）；主机持续供电最高 98W；3×TB4、8×USB 10Gbps、2.5GbE、DP 1.4、UHS-II SD/microSD',
      benchmarkFit: '适合对标：桌面多外设稳定性标杆——全铝散热机身无风扇静音、18 口接口密度与 UHS-II 满速读卡。',
      marketingTrap: '注意点：“0.64 kg 轻量铝合金”未计入外置 230W 电源砖重量与桌面占地；标准 M 系 MacBook 受系统限制，单雷电线原生多屏扩展能力不等同于 Windows MST。',
      validationAdvice: '1) 必须与内置电源坞按“机身+电源总重/总占用体积”同口径对照；2) 实测 98W+2.5GbE+双 4K 满载 4h 表面壳温与休眠唤醒稳定性。',
      dataGap: '本地仓库暂无 TS4 拆解原文，缺少内部 PCB 芯片料号实拍、外置电源实测重量及连续满载外壳温度记录（待补采/购样拆解）。',
      structure: '外置 230W 电源砖实现热源外移，主机机身仅负责低压转换与高速路由，采用全铝被动鳍片散热（零风扇噪音）。',
      interaction: '可横放或竖放，前后双面分区排布接口（高频前置、常插后置）。',
      material: '厚壁阳极氧化铝合金散热外壳（外部评测描述，未见本地拆解断面）。',
      gained: '零风扇静音、接口数高达 18 个且带 UHS-II 读卡，长周期办公桌面口碑基准。',
      sacrificed: '外置电源砖笨重不便携；98W 上行供电对高负载 16 寸游戏/工作站笔电存在微弱掉电余量风险。',
      certNote: 'Thunderbolt 4 官方标称（具体认证编号待从 Intel/USB-IF 官方目录复核）。',
      evidenceLimit: '基于品牌官网与公开评测摘要，本地无拆解原文与实测热成像图。',
      openQuestions: '目标客群是更在意“内置 GaN 桌底少一砖”，还是“外置电源零风扇静音 + 易更换电源”？',
      sourceName: 'CalDigit 官网 / Windows Central 公开规格（外部）',
      sourceUrl: 'https://www.caldigit.com/',
      localPath: '暂无本地拆解原文（待补入 看板数据固化/图文数据/）',
      localPhotos: '暂无本地配图'
    },
    {
      id: 'anker-a83b5',
      category: 'dock',
      brand: 'Anker 安克',
      name: 'Prime 雷电 5 扩展坞（14 合 1）',
      model: 'A83B5',
      maker: 'Anker Innovations（外部公开规格）',
      date: '2026-12-27（核对日）',
      evidenceType: 'official',
      riskTags: ['marketing', 'thermal_power', 'gap'],
      dims: ['structure', 'portability'],
      form: '14 合 1 立式立方体 · 内置 250W GaN + 主动风扇',
      sizeWeight: '116×116×75 mm / 1,086 g（官方规格）',
      coreSpecs: 'Thunderbolt 5（双向 80Gbps / 非对称 Boost 120Gbps）；主机供电最高 140W PD3.1；内置 250W GaN 电源；2×TB5 下行、2.5GbE、UHS-I 读卡',
      benchmarkFit: '适合对标：“250W GaN 电源+雷电 5 扩展”一体化桌面极简形态，以及 140W PD3.1 上行供电对大功率笔电的覆盖。',
      marketingTrap: '注意点：① 接雷电 4 主机时仅向下兼容 40Gbps，无法激活 80/120Gbps；② 读卡槽仅 UHS-I（对比 CalDigit TS4 的 UHS-II 存在明显降档）；③ 内置电源+主动风扇意味着有噪音与单点寿命考量。',
      validationAdvice: '1) 实测半夜静音环境（<30dBA）风扇启停噪音曲线与积灰影响；2) 实测同时 140W 上行+多口负载 2h 的降速/过温阈值；3) 明示雷电 4 主机兼容性边界。',
      dataGap: '本地仓库暂无 A83B5 拆解原文，缺少内部 Retimer/电源芯片实拍、主动风扇噪声分贝值及实际壳温数据（待补采/购样）。',
      structure: '紧凑立方体集成 250W GaN 交流电源模块，配备内置主动散热风扇压制高速芯片与大功率转换热损。',
      interaction: '桌底无需大电源砖，仅一根 AC 电源线入坞；全接口集成 14 合 1。',
      material: '官方文档未披露外壳合金牌号与表面工艺细节，待实机核验。',
      gained: '桌面极简无外置电源砖、140W PD3.1 满血上行供电与雷电 5 高带宽上限。',
      sacrificed: '整机重达 1,086 g；主动风扇引入噪音与机械寿命风险；UHS-I 读卡速度弱于专业影像需求。',
      certNote: 'Thunderbolt 5 标称（具体认证清单号待核）。',
      evidenceLimit: '基于品牌官网与公开评测参数汇总，无本地拆解报告与长期风扇可靠性证据。',
      openQuestions: '一体化内置 GaN 扩展坞若风扇或电源电容故障需整机报修，售后替换成本如何平衡？',
      sourceName: 'Anker 官网公开规格（外部参考）',
      sourceUrl: 'https://www.anker.com/',
      localPath: '暂无本地拆解原文（待补入 看板数据固化/图文数据/）',
      localPhotos: '暂无本地配图'
    },
    {
      id: 'anker-a83b6',
      category: 'dock',
      brand: 'Anker 安克',
      name: 'Prime 160W 充电扩展坞（14 合 1 非雷电）',
      model: 'A83B6',
      maker: 'Anker Innovations（外部公开规格）',
      date: '2026-12-27（核对日）',
      evidenceType: 'official',
      riskTags: ['marketing', 'gap'],
      dims: ['structure', 'interaction', 'portability'],
      form: '14 合 1 非雷电 USB-C 桌面立式坞 · 智能状态屏',
      sizeWeight: '140×97×47 mm / 888 g（官方规格）',
      coreSpecs: 'USB-C DP Alt Mode（**非雷电协议**）；上行主机最高 100W；整机多口共享 160W 功率池；双 HDMI + 屏幕实时读数',
      benchmarkFit: '适合对标：把高溢价雷电芯片替换为 USB-C DP Alt Mode + 内置 GaN + 智显屏，面向不需 40/80Gbps 存储的办公桌面细分档。',
      marketingTrap: '注意点：“160W”为全机多口功率总池而非单口主机供电（主机上限 100W）；“双 HDMI”在非 MST macOS 系统下可能仅支持镜像或需核验是否内置 DisplayLink/双路逻辑。',
      validationAdvice: '1) 核验双 HDMI 在 macOS M 系列与 Windows 核显下的“异显/镜像”精确支持矩阵；2) 实测 100W+多口接近 160W 时的被动散热温升。',
      dataGap: '本地仓库暂无 A83B6 拆解原文，缺少内部桥接芯片型号、双 HDMI 协议实测及屏幕耗电/壳温数据。',
      structure: '立式瘦身造型（47 mm 厚度），内置 GaN 电源并采用被动散热（无主动风扇标称）。',
      interaction: '配备智能状态屏直观展示功率分配与连接状态，减少桌面排查盲区。',
      material: '官方文档未披露外壳具体材料配方与耐刮测试，待购样核实。',
      gained: '比雷电 5 坞轻约 198 g、免外置砖头、状态屏直观且成本结构显著下探。',
      sacrificed: '不具备雷电 4/5 的 40–120Gbps PCIe/外置 NVMe 带宽；上行止步 100W。',
      certNote: '具体 USB-IF / 3C / UL 证书编号待官方页面核验。',
      evidenceLimit: '基于官网公开规格，未做跨系统（macOS/Windows/Linux）双屏与休眠唤醒实测。',
      openQuestions: '普通办公用户更愿意为“雷电标识”买单，还是为“内置 GaN + 状态屏 + 更低售价”买单？',
      sourceName: 'Anker 官网公开规格（外部参考）',
      sourceUrl: 'https://www.anker.com/',
      localPath: '暂无本地拆解原文（待补入 看板数据固化/图文数据/）',
      localPhotos: '暂无本地配图'
    },

    /* ---------- 耳机（4款，全部取自本地我爱音频网评测原文） ---------- */
    {
      id: 'cmf-clip-pro',
      category: 'audio',
      brand: 'CMF by Nothing',
      name: 'Clip Pro 首款耳夹式耳机（礼盒版）',
      model: 'B189',
      maker: 'CMF / Nothing（本地评测原文）',
      date: '2026-09-29',
      evidenceType: 'review',
      riskTags: ['marketing', 'thermal_power'],
      dims: ['structure', 'interaction', 'material', 'portability'],
      form: '开放式耳夹 · SmartDial 充电盒旋钮 + 物理按键',
      sizeWeight: '单耳实测 5.9 g / 整机总重 50.9 g（高精度秤实测）',
      coreSpecs: '10.8mm 双磁路动圈（TPU+LCP）；LDAC/Hi-Res；单次最长 10h / 综合 32.5h；充电 5.16V 0.40A (2.06W)；耳机 IP54 / 盒 IPX2',
      benchmarkFit: '适合对标：黄金三点支撑 + 0.5 mm 钛合金丝 C 桥（40°–53.5° 开角）；耳机物理按键防误触 + 充电盒 SmartDial 桌面旋钮差异化交互。',
      marketingTrap: '注意点：① 三档“防漏音私密聆听模式”实测通过削弱中高频实现，会改变听感；② 礼盒版便携包等配件易拉高观感，对比时须区分标准版与礼盒版；③ 仅耳塞 IP54，充电盒仅 IPX2 防滴水。',
      validationAdvice: '1) 做 ≥10,000 次 C 桥弯折疲劳与夹力衰减测试（防变松脱落）；2) 实测不同耳廓尺寸 2h 压迫痛点与眼镜腿干涉；3) 核验 1 m 漏音声压级衰减 dB。',
      dataGap: '本地评测未附客观频响曲线、THD、实验室续航实测时长（10h/32.5h 为标称）与防漏音定量 dB。',
      structure: '三段式耳夹结构（发声球体/舒适舱/C 桥），内置 0.5 mm 钛合金丝外包软胶；充电盒内耳机交叠放置以省横向空间。',
      interaction: '充电盒顶置可旋转+按压 SmartDial 旋钮 + 耳机端带颗粒纹理的物理按键（规避开放式触控误触），但旋转提示音略突兀。',
      material: '充电盒覆盖细腻软涂层（亲肤）；耳机主体光滑亮面塑料 + 金属出音网罩。',
      gained: '不堵耳道高舒适度 + 物理按键/桌面旋钮高辨识度操控 + 单次 10h 长续航标称。',
      sacrificed: '低频下潜相对偏弱；入盒交叠收纳需调整姿势；充电盒仅 IPX2；软涂层长期耐油耐磨待验。',
      certNote: 'Hi-Res AUDIO WIRELESS 认证（包装原文）；IP54（耳机）/ IPX2（盒）。',
      evidenceLimit: '主观佩戴与听感仅代表评测编辑样品体验，绝不能视作普遍用户偏好；蓝牙连接仅测编辑部 8–16 m 室内场景。',
      openQuestions: '充电盒旋钮的“桌边调音量”是高频刚需，还是多数人戴上耳机后就收进裤兜的伪创新？',
      sourceName: '我爱音频网评测（本地原文）',
      sourceUrl: 'https://www.52audio.com/archives/1790649926893.html',
      localPath: '看板数据固化/图文数据/我爱音频网评测/20261105/CMF首款耳夹耳机Clip Pro 设计挺特别/',
      localPhotos: '照片1.jpg、照片2.jpg'
    },
    {
      id: 'apple-airpods-5',
      category: 'audio',
      brand: 'Apple 苹果',
      name: 'AirPods 5 半入耳主动降噪（无线充版）',
      model: 'A3441（充电盒 A3529）',
      maker: 'Apple Inc.（本地评测原文）',
      date: '2026-09-20',
      evidenceType: 'review',
      riskTags: ['marketing', 'gap'],
      dims: ['structure', 'interaction', 'portability'],
      form: '半入耳式柄状 TWS · 全系标配主动降噪',
      sizeWeight: '单耳实测 4.3 g / 整机总重 43.2 g（高精度秤实测）',
      coreSpecs: 'H2 芯片 + 蓝牙 5.3；IP57 防尘防水；单次降噪 5h / 综合 22h；盒容量 345mAh (1.329Wh)；充电实测 5.16V 0.49A (2.52W)',
      benchmarkFit: '适合对标：4.3 g 超轻半入耳 + IP57 高防护 + ReaLab 实验室实测 THD 多数频段 <0.1%（94dB 1kHz）的声学底子。',
      marketingTrap: '注意点：① **主客观反差**：ReaLab 客观频响实测“中频塌陷严重、两头翘，中低音量加重”，但主观初听易觉通透；② **地区/生态阉割**：标称“实时翻译”依赖 Apple Intelligence，国行版暂不支持；③ 非苹果设备无独立 App，仅无线盒带查找扬声器且未升二代 UWB。',
      validationAdvice: '1) 半入耳降噪必须引入客观测试（低频稳态 vs 高频人声/键盘、晃头漏气后的降噪收敛时间）；2) 分开报告“主观听感”与“客观频响/THD”；3) 跨生态功能须注明区域/系统限制。',
      dataGap: '本地评测未载国行实时翻译可用时间表、具体降噪深度 dB 数值及非苹果手机实测续航。',
      structure: '沿用上代模具三维尺寸（成熟降本）；耳机头相对 Pro 更扁平以贴合耳廓辅助密封；压感柄新增上下滑动调音量。',
      interaction: '捏按+滑动调音量+点头/摇头控来电；iCloud 无缝切设备；但非苹果生态功能大幅受限。',
      material: '光滑钢琴烤漆质感塑料充电盒 + 银色金属合页 + 金属声学网罩。',
      gained: '极轻 4.3 g + 半入耳全系降噪 + IP57 高防护等级 + 苹果生态零学习成本。',
      sacrificed: '耳机头偏大导致小耳道用户可能撑耳/不稳；晃头细微漏气会致降噪瞬断；高频噪音抑制偏弱；中频塌陷。',
      certNote: 'IP57 防尘防水；兼容 Qi / Apple Watch / USB-C（包装原文）。',
      evidenceLimit: '主观试听与阅真实验室（单一样品）并列记录；不得把“半入耳降噪”宣传外推为等价入耳式隔音。',
      openQuestions: '国内安卓/跨平台 TWS 竞品能否通过“独立 App + 更均衡中频调音 + 无区域阉割翻译”建立错位优势？',
      sourceName: '我爱音频网评测（含 ReaLab 客观测试 · 本地原文）',
      sourceUrl: 'https://www.52audio.com/archives/1789888056764.html',
      localPath: '看板数据固化/图文数据/我爱音频网评测/20261105/加量还降价！苹果AirPods 5详细体验评测/',
      localPhotos: '照片1.jpg、照片2.jpg'
    },
    {
      id: 'sennheiser-mtw5',
      category: 'audio',
      brand: 'Sennheiser 森海塞尔',
      name: 'MOMENTUM 真无线 5 代',
      model: 'MTW5 C（充电盒）',
      maker: 'Sennheiser（本地评测原文）',
      date: '2026-09-22',
      evidenceType: 'review',
      riskTags: ['marketing', 'compliance'],
      dims: ['structure', 'material', 'repair'],
      form: '入耳式豆状 TWS · 罕见可更换电池结构',
      sizeWeight: '单耳实测 7.3 g（标称约 7 g）/ 整机总重 70 g',
      coreSpecs: '7mm TrueResponse 动圈；蓝牙 6.0 / aptX Lossless；单次 12h / 综合 40h；耳机 72mAh / 盒 760mAh；充电实测 5.22V 0.4A (2.06W)；IP54',
      benchmarkFit: '适合对标：**可维修设计前瞻样本**——耳机与充电盒均留有外露螺丝及撬槽，随盒附赠换电池工具，契合欧盟可拆卸电池法规演进方向！',
      marketingTrap: '注意点：① 宣传支持 **Auracast 广播音频**，但评测实测“**目前暂未在 App 中找到该功能**”（发布≠上市即用）；② “73% 用户认为佩戴更佳”属“据介绍”厂商口径，未披露样本量与盲测条件。',
      validationAdvice: '1) 核验外露螺丝+可撬外壳在 IP54 淋水/汗液腐蚀后的长期密封可靠性；2) 禁止将尚未 OTA 实装的协议列为首发卖点；3) 复核充电仓磁吸落位强度（实测偏弱需手动调整）。',
      dataGap: '本地评测未载客观频响/降噪深度 dB、更换电池后是否仍保 IP54 及替换电池官方备件定价。',
      structure: '耳机与充电盒均采用螺丝锁付+撬槽可拆电池架构（罕见于消费级 TWS）；内置 4 麦含骨传导语音传感器。',
      interaction: 'Smart Control Plus App 支持地理围栏“声音区域”自动切 EQ/ANC；触控灵敏但入盒磁吸对位偏弱。',
      material: '粗颗粒磨砂星光质感充电盒 + 亮棕腰线 + CD 纹顶部 logo；豆状塑料壳 + XS–L 四尺寸硅胶耳垫。',
      gained: '极长综合续航（40h）+ 可更换电池显著延长生命周期 + 音质解析均衡。',
      sacrificed: '整机 70 g、单耳 7.3 g 明显偏重（有轻微撑耳感）；外露螺丝牺牲极简视觉一体性；入盒磁吸偏弱。',
      certNote: 'Snapdragon Sound、Qi 无线充电、IP54（包装原文）；蓝牙 6.0。',
      evidenceLimit: '单一样品评测证实物理可拆工具附赠，未执行实际拆换电池与 IP54 复测；主观听感不代表全体用户。',
      openQuestions: '国内/欧洲消费者是否愿意为“可换电池延寿”容忍额外 1.5–2 g 重量与外露螺丝外观？',
      sourceName: '我爱音频网评测（本地原文）',
      sourceUrl: 'https://www.52audio.com/archives/1790059338637.html',
      localPath: '看板数据固化/图文数据/我爱音频网评测/20261105/森海塞尔MOMENTUM 真无线5代 音质仍是强项，综合体验再强化/',
      localPhotos: '照片1.jpg、照片2.jpg'
    },
    {
      id: 'bose-qc2hp',
      category: 'audio',
      brand: 'Bose',
      name: 'QuietComfort 消噪耳机 II（头戴）',
      model: 'Bose QC 2HP',
      maker: 'Bose（本地评测原文）',
      date: '2026-09-29',
      evidenceType: 'review',
      riskTags: ['thermal_power', 'gap'],
      dims: ['structure', 'interaction', 'material', 'portability'],
      form: '可折叠头戴式消噪 · 物理拨片/独立模式键',
      sizeWeight: '实测 240.2 g（高精度秤实测）',
      coreSpecs: '第二代高通 S5；USB-C 有线无损 + C-to-3.5mm；单次 24h（开沉浸音频 18h）；实测有线充电仅 5.20V 0.27A (1.38W)，充满约 3h',
      benchmarkFit: '适合对标：240.2 g 轻量头戴+低夹持力（镜腿友好）+ 全物理拨片/按键防误触（独立模式切换键）；可折叠便携收纳。',
      marketingTrap: '注意点：虽支持“快充 15 分钟听 2.5 小时”，但实测常规充电功率仅 **1.38 W**，完全充满耗时约 3 小时（远慢于竞品 1–1.5h 水平）。',
      validationAdvice: '1) 对比不同头围眼镜用户的 3h 佩戴夹压痛点与闷热温升；2) 实测从 0% 至 100% 完整充电曲线验证 3h 耗时与电池保护策略。',
      dataGap: '本地评测未附客观消噪频段曲线（dB）、频响 THD、耳罩蛋白皮耐汗水解周期及真实满充时长复核。',
      structure: '加宽无极滑动头梁 + Y 型支架（耳罩支持 >90° 左右旋转与上下角度微调），可折叠收纳进分区硬包。',
      interaction: '左侧电源/蓝牙滑块 + 独立降噪模式键，右侧实体多功能键与音量键——盲操成功率远高于全触控耳壳。',
      material: '亲肤触感外壳 + 合成皮革头梁缓冲垫与柔软耳垫（内衬亮绿撞色标识 L/R）。',
      gained: '轻盈舒适（240.2 g，戴眼镜友好）+ 清晰盲操物理键 + 折叠收纳 + 有线无损兼容。',
      sacrificed: '1.38 W 慢充耗时约 3h；仅支持基础 AAC 无线模式（无 LDAC/aptX 提及）；合成皮革耳垫长期出汗易老化剥落。',
      certNote: '评测原文未列具体 IP 防护等级（按缺失标注，不假设防水）。',
      evidenceLimit: '主观降噪与听感限于编辑部办公环境体验，未做消声室定量降噪测试。',
      openQuestions: '头戴降噪新品在 240 g 轻量目标下，全物理键布局能否明显降低差旅误触退货？',
      sourceName: '我爱音频网评测（本地原文）',
      sourceUrl: 'https://www.52audio.com/archives/1790648396885.html',
      localPath: '看板数据固化/图文数据/我爱音频网评测/20261105/Bose QuietComfort消噪耳机Ⅱ 降噪再进阶 沉浸音频有惊喜/',
      localPhotos: '照片1.jpg、照片2.jpg'
    }
  ];

  /* ==================== 上市前工程验证清单（12项，紧扣 M117 标准与 M116 痛点） ==================== */
  var CHECKLIST = [
    {
      id: 'chk-chg-avs',
      category: 'charger',
      risk: 'P0',
      title: 'PD3.2 / PD3.3 SPR AVS 动态调压与多口降功率边界验证',
      standardRef: 'USB-IF PD R3.3 V1.0 / PD 3.2（M117-01/02）',
      role: '电源研发 / 协议测试',
      method: '在 110V/220V 输入下用协议仪遍历 9–20V AVS 步进与 iPhone/Mac/安卓主流终端握手；逐一插入 C1/C2/A1 记录功率重新分配断连耗时。',
      criteria: '无反复重启握手、无过压过冲；多口总功率上限与铭牌/包装/详情页完全一致（不将单口峰值写成多口满跑）。',
      anchor: '对标：苹果 A3543 / 联想 thinkplus 67W / 海赛力 C3 Pro'
    },
    {
      id: 'chk-chg-therm',
      category: 'charger',
      risk: 'P0',
      title: '持续满载温升与外壳散热热成像（回应 M116 XHS-T01 发热焦虑）',
      standardRef: 'IEC/EN IEC 62368-1 Ed.4（M117-10）',
      role: '热设计 / 安规实验室',
      method: '在 25℃ 无风及 40℃ 密闭箱中分别进行 100% 满载连续 2h 烤机，热成像记录外壳最高点、插脚根部与 USB-C 口温度，以及触发降功率的时间点。',
      criteria: '外壳可接触面温度满足 IEC 62368-1 TS1/TS2 限值；降功率策略平顺且无异常烫手或焦味；温度开关不引发反复断充。',
      anchor: '对照：航嘉 S67 Mini（92.06%效率） / 海赛力 65℃温控开关'
    },
    {
      id: 'chk-chg-plug',
      category: 'charger',
      risk: 'P1',
      title: '新国标半包胶折叠/可拆插脚机械寿命与防刮包检查',
      standardRef: '中国新国标插脚规范 / 3C（M117 参考）',
      role: '结构工程 / 可靠性室',
      method: '折叠插脚执行 5,000 次开合及插拔测试；可拆插脚（若采用）测 1,000 次插拔锁止力与接地连续性；跌落测试后核查塑胶开裂。',
      criteria: '无弹片松弛打火、接触电阻无异常飙升、绝缘包胶无剥落。',
      anchor: '对照：联想 thinkplus MCSD067B1 / 苹果 A3612'
    },
    {
      id: 'chk-pb-gb47372',
      category: 'powerbank',
      risk: 'P0',
      title: 'GB 47372-2026 强制安全与 3C 追溯二维码落地核验',
      standardRef: 'GB 47372—2026 / CNCA-C09-02:2026 / 2025第27号公告（M117-06/07/08）',
      role: '合规认证 / BMS 团队',
      method: '按 2027-04-01 强标节点送检圆棒挤压、电池针刺、300 次循环后析锂检测；核查机身 CCC 标志右侧追溯二维码清晰度与可扫描溯源性。',
      criteria: '取得有效新版 3C 证书号；二维码 2026-03-01 新获证/2027-03-01 全量存量达标；严禁在无报告号时对外宣称“已过针刺”。',
      anchor: '对照：小米 WPB1026S / 绿联 PB514 / 绿联 PB574（缺报告号警示）'
    },
    {
      id: 'chk-pb-soc',
      category: 'powerbank',
      risk: 'P0',
      title: '电量计校准精度、低静态自放电与健康状态查询 UX（回应 XHS-T03）',
      standardRef: 'GB 47372—2026 实时监测 / UL 2056（M117-06/10）',
      role: '固件 / APP / 产品经理',
      method: '满充放 20 次并在 0℃/25℃/45℃ 下测试显示电量与实放偏差；静置 30 天记录自放电率；验证网页/NFC/有线 APP 三种查询方式的断线与误插纯充电线提示。',
      criteria: 'SOC 显示误差目标≤3%–5%，无“从 20% 骤降关机”；月自放电低于规格书上限；查健康界面明确提示线缆或 NFC 要求。',
      anchor: '对照：小米网页免装 / 倍思 NFC 碰一碰 / 绿联有线直连（PB574/PB514）'
    },
    {
      id: 'chk-pb-mag',
      category: 'powerbank',
      risk: 'P1',
      title: '磁吸无线充吸力、有线+无线同充功率与厚壳贴合温升',
      standardRef: 'Qi v2.2.1 / MPP25（M117-04）',
      role: '射频/无线充 / 结构',
      method: '分别裸机与加装 2 mm 磁吸壳测量法向/切向脱落拉力；实测无线 15W/20W 连续 1h 线圈/手机背板温升及 FOD 异物检测响应。',
      criteria: '明确披露有线+无线同充时的真实总功率（如 15W）；无线温升不触发过早断充或伤电池健康焦虑。',
      anchor: '对照：小米 WPB1026S（厚13.21mm） / 绿联 PB574（厚8.60 vs 9.29mm 冲突）'
    },
    {
      id: 'chk-cab-emarker',
      category: 'cable',
      risk: 'P0',
      title: 'E-Marker 实测核对与“充电线 vs 全功能高速线”防误导标识',
      standardRef: 'USB4 v2.0 / PD 3.1/3.2 EPR 240W（M117-02/03）',
      role: '线材研发 / 包装合规',
      method: '用协议仪逐批抽检 E-Marker 上报电流/电压/数据速率及 TID；核对包装文案与端子激光刻字是否区分“USB 2.0 仅充电”与“80/120Gbps”。',
      criteria: '100W/240W 线缆若为 USB 2.0，必须在详情首屏与包装显式标注“不支持视频传输”；雷电 5 须分写双向 80G 与 Boost 120G。',
      anchor: '对照：贝尔金 TB5（EJ903W） vs 联想/海赛力/倍思附赠 240W USB 2.0 线'
    },
    {
      id: 'chk-cab-bend',
      category: 'cable',
      risk: 'P1',
      title: '满载 240W 端子温升、屏蔽抗干扰与网尾弯折疲劳',
      standardRef: 'USB Type-C R2.2+ / 内部可靠性基准',
      role: '可靠性实验室',
      method: '模拟 50V/5A 满载 2h 测端子温升与 IR 压降；做 ±60° 摇摆弯折与拉力测试；高速线在 Wi-Fi 2.4GHz 邻近环境下测 EMI 干扰。',
      criteria: '端子温升不超安全阈值、弯折后无 E-Marker 通信中断或高速掉速；双重屏蔽+抗拉纤维无脱焊。',
      anchor: '对照：贝尔金 TB5（7根抗拉纤维+双重屏蔽+加长网尾）'
    },
    {
      id: 'chk-dock-matrix',
      category: 'dock',
      risk: 'P0',
      title: '跨系统多屏兼容矩阵、主机供电余量与睡眠唤醒验证',
      standardRef: 'USB4 v2.0 / DisplayPort Alt Mode（M117-03）',
      role: '固件 / 兼容测试组',
      method: '分别在 macOS（M 系列标准/Pro/Max）与 Windows 核显/独显机型测试单/双/三屏异显、分辨率刷新率、合盖休眠唤醒与 2.5GbE/SSD 同时并发读写。',
      criteria: '详实公示 OS 限制（禁止将 Windows MST 多屏体验宣传为通用）；高负载 2h 无断连黑屏或 SD 卡/网卡热降速。',
      anchor: '对照：CalDigit TS4 / Anker A83B5 / A83B6'
    },
    {
      id: 'chk-dock-therm',
      category: 'dock',
      risk: 'P1',
      title: '扩展坞总重（含电源）同口径标注与被动/风扇噪声评估',
      standardRef: 'IEC 62368-1 Ed.4（M117-10）',
      role: '热设计 / 声学测试',
      method: '在半消声室测内置电源+风扇坞 30 cm 处启停噪音（dBA）；测无风环境满载 4h 铝壳表面最高温；按“坞体+外置电源+标配线”记录总重量。',
      criteria: '静音办公场景风扇无高频啸叫；外置/内置电源方案口径透明；读卡器明确标注 UHS-I 或 UHS-II。',
      anchor: '对照：CalDigit TS4（外置230W无风扇） vs Anker A83B5（内置250W含风扇）'
    },
    {
      id: 'chk-aud-obj',
      category: 'audio',
      risk: 'P0',
      title: '客观频响/THD/漏音与宣传功能首发实装核查',
      standardRef: '音频实验室标准 / EU RED USB-C（M117-09）',
      role: '声学工程 / 软件 QA',
      method: '使用人工耳测量频响、94dB 1kHz THD、开放式 1 m 漏音衰减 dB 及半入耳晃头降噪恢复时间；逐项核对包装/详情功能（如 Auracast、实时翻译）是否在出货固件与国行 App 中真实可用。',
      criteria: '严禁将未 OTA 上线或地区受限功能写作“开箱即用”；客观频响缺陷与主观调音评价并列存档。',
      anchor: '对照：苹果 AirPods 5（中频塌陷/国行无翻译） / 森海塞尔 MTW5（Auracast 未上线）'
    },
    {
      id: 'chk-aud-wear',
      category: 'audio',
      risk: 'P1',
      title: '耳夹/入耳/头戴多耳型舒适度、电池可维修性与防误触评估',
      standardRef: '欧盟电池可拆卸趋势 / IP 防护验证',
      role: 'ID / 结构 / 可靠性',
      method: '覆盖小/中/大耳道与戴眼镜人群各做 2h 佩戴压力及运动稳固度盲测；耳夹 C 桥测万次弯折；若采用可换电池结构，复核换电后密封/IP 等级。',
      criteria: '充电盒与耳机 IP 等级分开标注（禁把耳机 IP54 误标为整机防水）；入盒磁吸对位可靠、不反复手动调整。',
      anchor: '对照：CMF Clip Pro / 森海塞尔 MTW5（可换电螺丝） / Bose QC II（240g物理键）'
    }
  ];

  /* ==================== 权威技术与强制标准时间线（源自 看板/分析配置/专题模块.json M117） ==================== */
  var STANDARDS = [
    { id: 'M117-01', date: '2026-11-05', maturity: '已发布标准', name: 'USB PD R3.3 (V1.0)', note: '官方文档库上线，配套源端电源合规规范扩展 AVS/DPS 覆盖（充电器/适配器）。', url: 'https://www.usb.org/document-library/usb-power-delivery' },
    { id: 'M117-02', date: '2026-05 / 09', maturity: '已发布标准', name: 'USB PD 3.2 (V1.1/V1.2) & EPR 240W', note: '覆盖 28V(140W)/36V(180W)/48V(240W) 与 100mV 步进 AVS（大功率充电器/线缆）。', url: 'https://www.usb.org/document-library/usb-power-delivery' },
    { id: 'M117-03', date: '2025-11 修订', maturity: '已发布标准', name: 'USB4® v2.0（80G / 非对称 120G）', note: 'PAM3 编码，官方页面更新至 2026-04-02（高速线缆/扩展坞）。', url: 'https://www.usb.org/document-library/usb4r-specification-v20' },
    { id: 'M117-04', date: '2025-07-23', maturity: '正式生效', name: 'WPC Qi v2.2.1（Qi2 25W / MPP25）', note: '功率较初代 Qi2 15W 提约 67%，强化 FOD 异物检测与热安全校准。', url: 'https://www.wirelesspowerconsortium.com/media/wvsmia32/qi2-25w-news-release-v72.pdf' },
    { id: 'M117-06', date: '2027-04-01 强执', maturity: '已发布标准', name: 'GB 47372—2026《移动电源安全技术规范》', note: '2026-03-31 发布，新增针刺、300 次循环析锂与唯一编码溯源；2027-04-01 起强制实施。', url: 'https://std.samr.gov.cn/gb/search/gbDetailed?mode=p&id=XwrQz5XJsII%3D' },
    { id: 'M117-07', date: '2027-04-01 强执', maturity: '已发布标准', name: 'CNCA-C09-02:2026（CCC 认证规则）', note: '将 GB 47372—2026 纳入 0914/0916 认证依据，过渡期至 2027-03-31。', url: 'https://www.cqc.com.cn/www/col68/91045.html' },
    { id: 'M117-08', date: '2026-03-01 / 2027-03-01', maturity: '正式生效', name: 'CCC 追溯二维码改革（2025第27号）', note: '2026-03-01 新获证必加施（已生效）；2027-03-01 全量存量须完成赋码。', url: 'https://www.isccc.gov.cn/xxgk1/zxgg/202603/t20260302_11189.htm' },
    { id: 'M117-09', date: '2026-04-28 笔电生效', maturity: '正式生效', name: 'EU RED 通用充电口指令 2022/2380', note: '手机平板 2024-12-28 已实施，笔记本 2026-04-28 起正式实施（统一 USB-C/PD）。', url: 'https://single-market-economy.ec.europa.eu/sectors/electrical-and-electronic-engineering-industries-eei/radio-equipment-directive-red/one-common-charging-solution-all_en' },
    { id: 'M117-10', date: '2026-10-22 起', maturity: '正式生效', name: 'ANSI/CAN/UL 2056 & IEC 62368-1 Ed.4', note: '旧 Subject 2056 已过渡为正式 UL 2056；存量最终截止 2027-10-18。', url: 'https://www.intertek.com/siteassets/resources/sun/2025/ul-subject-2056-superseded-by-ul-2056-sun-ed-10-22-2026.pdf' }
  ];

  var COMPARE_PRESETS = [
    { label: '充电器：和宏 67W vs 海赛力智显 70W', a: 'thinkplus-67w', b: 'haisaili-c3pro' },
    { label: '充电器：苹果 70W vs 航嘉 S67 Mini', a: 'apple-70w-a3543', b: 'huntkey-s67' },
    { label: '充电宝：小米 10000 磁吸 vs 绿联 5000 磁吸', a: 'xiaomi-wpb1026s', b: 'ugreen-pb574' },
    { label: '充电宝：绿联 20000 vs 倍思 100W 伸缩线', a: 'ugreen-pb514', b: 'baseus-e00328' },
    { label: '数据线：贝尔金雷电5 vs 附赠 240W USB2.0', a: 'belkin-tb5', b: 'bundled-240w-usb2' },
    { label: '扩展坞：CalDigit TS4 vs Anker 雷电5', a: 'caldigit-ts4', b: 'anker-a83b5' },
    { label: '耳机：CMF 耳夹 vs 森海塞尔可换电 TWS', a: 'cmf-clip-pro', b: 'sennheiser-mtw5' }
  ];

  /* ==================== 工具函数 ==================== */
  function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
  function normPage(p) {
    var s = String(p || '').trim().toLowerCase();
    if (s === 'product' || s === 'prd') return 'product';
    if (s === 'design' || s === 'des') return 'design';
    return '';
  }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  }
  function clearNode(n) { while (n && n.firstChild) n.removeChild(n.firstChild); }
  function safeUrl(u) {
    if (!u || typeof u !== 'string') return '';
    return /^https?:\/\//i.test(u) ? u : '';
  }
  function makeLink(label, href) {
    var clean = safeUrl(href);
    if (!clean) return el('span', '', label);
    var a = el('a', 'dns-prd-link', label);
    a.href = clean;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    return a;
  }
  function getSnapshot(data) {
    var s = isObj(data) && isObj(data._snapshot) ? data._snapshot : {};
    return {
      build_id: String(s.build_id || 'local-standalone'),
      as_of: String(s.as_of || ''),
      gate_level: String(s.gate_level || '')
    };
  }
  var FORBIDDEN_STORE_KEYS = { __proto__: 1, constructor: 1, prototype: 1 };
  function isSafeKey(k) {
    return typeof k === 'string' && k.length > 0 && k.length <= 120 && !FORBIDDEN_STORE_KEYS[k];
  }
  function sanitizeProductStore(raw) {
    var src = isObj(raw) ? raw : {};
    var out = { chkState: {}, specPicked: {}, designPicked: {}, designNotes: {} };
    if (isObj(src.chkState)) {
      Object.keys(src.chkState).forEach(function (k) {
        if (isSafeKey(k) && (src.chkState[k] === 'todo' || src.chkState[k] === 'pass' || src.chkState[k] === 'blocked' || src.chkState[k] === 'na')) {
          out.chkState[k] = src.chkState[k];
        }
      });
    }
    ['specPicked', 'designPicked'].forEach(function (field) {
      if (isObj(src[field])) {
        Object.keys(src[field]).forEach(function (k) {
          if (isSafeKey(k) && typeof src[field][k] === 'boolean') out[field][k] = src[field][k];
        });
      }
    });
    if (isObj(src.designNotes)) {
      Object.keys(src.designNotes).forEach(function (k) {
        if (isSafeKey(k) && typeof src.designNotes[k] === 'string') out.designNotes[k] = src.designNotes[k].slice(0, 2000);
      });
    }
    if (isSafeKey(src.cmpA)) out.cmpA = src.cmpA;
    if (isSafeKey(src.cmpB)) out.cmpB = src.cmpB;
    return out;
  }
  function hasProductData(s) {
    return Object.keys(s.chkState || {}).length > 0 || Object.keys(s.specPicked || {}).length > 0 ||
      Object.keys(s.designPicked || {}).length > 0 || Object.keys(s.designNotes || {}).length > 0;
  }
  function readStore(key) {
    var full = STORE_PREFIX + key;
    try {
      if (global.localStorage) {
        var raw = global.localStorage.getItem(full);
        if (raw) {
          var obj = JSON.parse(raw);
          if (isObj(obj)) return obj;
        }
      }
    } catch (_) { /* 受限模式降级内存 */ }
    return isObj(MEM_STORE[full]) ? JSON.parse(JSON.stringify(MEM_STORE[full])) : {};
  }
  function writeStore(key, val) {
    var full = STORE_PREFIX + key;
    MEM_STORE[full] = JSON.parse(JSON.stringify(val));
    try {
      if (global.localStorage) global.localStorage.setItem(full, JSON.stringify(val));
    } catch (_) { /* ignore */ }
  }
  function loadStableProductStore(page, snap) {
    var stableKey = 'stable:' + page;
    var raw = readStore(stableKey);
    var data = sanitizeProductStore(raw);
    var meta = isObj(raw._meta) ? raw._meta : null;
    if (!hasProductData(data)) {
      var candKeys = [];
      try {
        if (global.localStorage) {
          for (var i = 0; i < global.localStorage.length; i++) {
            var lk = global.localStorage.key(i);
            if (lk && lk.indexOf(STORE_PREFIX) === 0 && lk.slice(-(':' + page).length) === ':' + page) {
              var shortK = lk.slice(STORE_PREFIX.length);
              if (shortK !== stableKey && shortK.indexOf('stable:') !== 0) candKeys.push(shortK);
            }
          }
        }
      } catch (_) { /* ignore */ }
      var legacyKey = snap.build_id + ':' + page;
      if (candKeys.indexOf(legacyKey) < 0) candKeys.push(legacyKey);
      candKeys.sort().reverse();
      for (var j = 0; j < candKeys.length; j++) {
        var leg = sanitizeProductStore(readStore(candKeys[j]));
        if (hasProductData(leg)) {
          data = leg;
          meta = { last_build_id: candKeys[j].split(':')[0], last_as_of: '', updated_at: new Date().toISOString() };
          writeStore(stableKey, Object.assign({ _meta: meta }, data));
          break;
        }
      }
    }
    var prevBuild = meta && typeof meta.last_build_id === 'string' ? meta.last_build_id : '';
    return {
      key: stableKey,
      data: data,
      meta: meta || { last_build_id: snap.build_id || '', last_as_of: snap.as_of || '', updated_at: '' },
      prevBuild: prevBuild,
      baselineChanged: !!(prevBuild && snap.build_id && prevBuild !== snap.build_id)
    };
  }
  function csvCell(v) {
    var s = String(v == null ? '' : v).replace(/\r?\n/g, ' ');
    return /[",]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function downloadFile(name, content, mime) {
    try {
      var blob = new Blob([content], { type: mime });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = name;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      setTimeout(function () {
        if (a.parentNode) a.parentNode.removeChild(a);
        URL.revokeObjectURL(url);
      }, 200);
      return true;
    } catch (_) {
      return false;
    }
  }
  function legacyCopy(ta) {
    try {
      if (!ta) return false;
      ta.focus();
      ta.select();
      return !!document.execCommand('copy');
    } catch (_) {
      return false;
    }
  }
  function copyText(text, ta, cb) {
    if (global.navigator && global.navigator.clipboard && typeof global.navigator.clipboard.writeText === 'function') {
      global.navigator.clipboard.writeText(text).then(function () { cb(true); }).catch(function () { cb(legacyCopy(ta)); });
      return;
    }
    cb(legacyCopy(ta));
  }
  function findItem(id) {
    for (var i = 0; i < CATALOG.length; i++) {
      if (CATALOG[i].id === id) return CATALOG[i];
    }
    return null;
  }
  function lastSeriesVal(data, pKey) {
    if (!isObj(data) || !isObj(data[pKey]) || !Array.isArray(data[pKey].rows) || !data[pKey].rows.length) return null;
    var r = data[pKey].rows[data[pKey].rows.length - 1];
    return { date: String(r[0] || ''), value: r[1] };
  }
  function fmtFresh(data, pKey) {
    var f = isObj(data) && isObj(data._freshness) && isObj(data._freshness[pKey]) ? data._freshness[pKey] : null;
    if (!f) return '无状态记录';
    if (f.status) return String(f.status);
    return f.stale ? '超期留值' : '正常';
  }
  function matchesSearch(obj, q) {
    if (!q) return true;
    var hay = [
      obj.brand, obj.name, obj.model, obj.maker, obj.form, obj.coreSpecs,
      obj.benchmarkFit, obj.marketingTrap, obj.validationAdvice, obj.dataGap,
      obj.structure, obj.interaction, obj.material, obj.gained, obj.sacrificed,
      obj.openQuestions, obj.certNote, obj.title, obj.standardRef, obj.role, obj.method,
      CAT_LABEL[obj.category] || ''
    ].join(' ').toLowerCase();
    return hay.indexOf(q.toLowerCase()) !== -1;
  }

  /* ==================== 导出生成器 ==================== */
  function buildProductMd(snap, chkState, selectedSpecIds) {
    var lines = [];
    lines.push('# DNS 产品部 · 竞品规格对照与上市前验证导出');
    lines.push('- 基准：build_id=' + snap.build_id + (snap.as_of ? ' ｜ as_of=' + snap.as_of : ''));
    lines.push('- 说明：本清单基于本地拆解/评测原文及公开官网参数整理；缺失项已显式标出，不构成实盘销量或故障率结论。');
    lines.push('');
    var picked = CATALOG.filter(function (c) { return selectedSpecIds[c.id]; });
    lines.push('## 一、已勾选待对标竞品（' + picked.length + ' 款）');
    if (!picked.length) {
      lines.push('- （尚未勾选具体竞品卡片，可在“竞品规格对照”页签中勾选）');
    } else {
      picked.forEach(function (c, idx) {
        lines.push((idx + 1) + '. [' + CAT_LABEL[c.category] + '] ' + c.brand + ' ' + c.name + '（' + c.model + '）');
        lines.push('   - 适合对标：' + c.benchmarkFit);
        lines.push('   - 宣传/口径风险：' + c.marketingTrap);
        lines.push('   - 验证建议：' + c.validationAdvice);
        lines.push('   - 缺口：' + c.dataGap);
        lines.push('   - 来源：' + c.sourceName + ' ' + c.sourceUrl);
      });
    }
    lines.push('');
    lines.push('## 二、上市前工程验证清单（' + CHECKLIST.length + ' 项）');
    CHECKLIST.forEach(function (it, idx) {
      var rec = chkState[it.id] || {};
      var st = CHK_STATUS_LABEL[rec.status] || '待验证';
      lines.push((idx + 1) + '. [' + st + '][' + it.risk + '][' + CAT_LABEL[it.category] + '] ' + it.title);
      lines.push('   - 标准/依据：' + it.standardRef + ' ｜ 责任角色：' + it.role);
      lines.push('   - 试验方法：' + it.method);
      lines.push('   - 放行判据：' + it.criteria);
      if (rec.note && String(rec.note).trim()) lines.push('   - 备注：' + String(rec.note).trim());
    });
    return lines.join('\n');
  }

  function buildProductCsv(snap, chkState) {
    var rows = [['类型', '构建ID', '编号', '品类', '风险等级', '状态', '事项', '标准/依据', '责任角色', '试验方法', '放行判据', '备注']];
    CHECKLIST.forEach(function (it) {
      var rec = chkState[it.id] || {};
      rows.push([
        '上市前验证', snap.build_id, it.id, CAT_LABEL[it.category], it.risk,
        CHK_STATUS_LABEL[rec.status] || '待验证', it.title, it.standardRef,
        it.role, it.method, it.criteria, rec.note || ''
      ]);
    });
    return '\uFEFF' + rows.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n');
  }

  function buildDesignMd(snap, pickedIds, cmpA, cmpB, notesMap) {
    var lines = [];
    lines.push('# DNS 设计部 · 结构/操作/材料取舍与待验证事项导出');
    lines.push('- 基准：build_id=' + snap.build_id + (snap.as_of ? ' ｜ as_of=' + snap.as_of : ''));
    lines.push('- 硬性声明：媒体评测、拆解报告与局部评论样本仅作设计取舍参考线索，不代表普遍用户偏好；不含虚假型号与未核认证。');
    lines.push('');
    var a = findItem(cmpA), b = findItem(cmpB);
    if (a && b) {
      lines.push('## 一、当前双款对比');
      lines.push('- A：' + a.brand + ' ' + a.name + '（' + a.model + '）');
      lines.push('- B：' + b.brand + ' ' + b.name + '（' + b.model + '）');
      lines.push('');
    }
    var picked = CATALOG.filter(function (c) { return pickedIds[c.id]; });
    lines.push('## 二、已选设计验证事项（' + picked.length + ' 款）');
    if (!picked.length) {
      lines.push('- （尚未勾选设计卡片，可在卡片底部勾选“加入导出”）');
    } else {
      picked.forEach(function (c, idx) {
        lines.push((idx + 1) + '. [' + CAT_LABEL[c.category] + '] ' + c.brand + ' ' + c.name + '（' + c.model + '）· ' + EVIDENCE_LABELS[c.evidenceType].label);
        lines.push('   - 得到：' + c.gained);
        lines.push('   - 牺牲：' + c.sacrificed);
        lines.push('   - 待验证问题：' + c.openQuestions);
        lines.push('   - 证据边界：' + c.evidenceLimit);
        lines.push('   - 原文/本地图：' + c.sourceUrl + ' ｜ ' + c.localPath + '（' + c.localPhotos + '）');
        if (notesMap[c.id] && String(notesMap[c.id]).trim()) {
          lines.push('   - 设计备注：' + String(notesMap[c.id]).trim());
        }
      });
    }
    return lines.join('\n');
  }

  function buildDesignCsv(snap, pickedIds, notesMap) {
    var rows = [['构建ID', '型号ID', '品类', '品牌', '型号', '证据级别', '结构与散热', '材料与表面', '得到', '牺牲', '待验证问题', '证据边界', '本地照片', '原文链接', '设计备注']];
    var list = CATALOG.filter(function (c) { return pickedIds[c.id]; });
    if (!list.length) list = CATALOG;
    list.forEach(function (c) {
      rows.push([
        snap.build_id, c.id, CAT_LABEL[c.category], c.brand, c.name + ' ' + c.model,
        EVIDENCE_LABELS[c.evidenceType].label, c.structure, c.material,
        c.gained, c.sacrificed, c.openQuestions, c.evidenceLimit,
        c.localPhotos, c.sourceUrl, notesMap[c.id] || ''
      ]);
    });
    return '\uFEFF' + rows.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n');
  }

  /* ==================== 卸挂载 ==================== */
  function unmount(root) {
    if (!root) return;
    if (INSTANCES && INSTANCES.has(root)) {
      var prev = INSTANCES.get(root);
      if (prev && typeof prev.cleanup === 'function') prev.cleanup();
      INSTANCES.delete(root);
    }
    clearNode(root);
    if (root.removeAttribute) {
      root.removeAttribute('data-dns-product-mounted');
      root.removeAttribute('data-dns-product');
    }
  }

  function mount(root, opts) {
    if (!root || typeof root.appendChild !== 'function') {
      return { ok: false, reason: 'invalid_root' };
    }
    unmount(root);
    opts = isObj(opts) ? opts : {};
    var rawPage = opts.page;
    var page = normPage(rawPage);
    var data = opts.data;

    root.setAttribute('data-dns-product', '1');
    root.setAttribute('data-dns-product-mounted', page || 'invalid');

    var cleanups = [];
    function listen(target, type, fn) {
      target.addEventListener(type, fn);
      cleanups.push(function () { target.removeEventListener(type, fn); });
    }

    var shell = el('section', 'dns-prd-shell');
    shell.setAttribute('aria-label', page === 'design' ? '设计取舍与双款对比工作区' : '竞品规格对照与上市前验证工作区');
    root.appendChild(shell);

    if (!page) {
      var badHead = el('div', 'dns-prd-head');
      var bm = el('div', 'dns-prd-head-main');
      bm.appendChild(el('span', 'dns-prd-kicker', '产品验证'));
      bm.appendChild(el('h2', 'dns-prd-title', '未识别的页面参数'));
      badHead.appendChild(bm);
      shell.appendChild(badHead);
      var badBody = el('div', 'dns-prd-body');
      badBody.appendChild(el('div', 'dns-prd-empty', '传入的 page 参数「' + String(rawPage == null ? '' : rawPage) + '」不在允许范围（product / design）内，已停止渲染且未补造数据。'));
      shell.appendChild(badBody);
      var badApi = { ok: false, reason: 'invalid_page', cleanup: function () { cleanups.forEach(function (f) { f(); }); } };
      if (INSTANCES) INSTANCES.set(root, badApi);
      return badApi;
    }

    var snap = getSnapshot(data);
    var hasLiveData = isObj(data) && (isObj(data._snapshot) || Object.keys(data).some(function (k) { return /^P\d+$/.test(k); }));
    var storeInfo = loadStableProductStore(page, snap);
    var storeKey = storeInfo.key;
    var persisted = storeInfo.data;
    var storeMeta = storeInfo.meta;
    if (!isObj(persisted.chkState)) persisted.chkState = {};
    if (!isObj(persisted.specPicked)) persisted.specPicked = {};
    if (!isObj(persisted.designPicked)) persisted.designPicked = {};
    if (!isObj(persisted.designNotes)) persisted.designNotes = {};
    function save() {
      storeMeta = { last_build_id: snap.build_id || '', last_as_of: snap.as_of || '', updated_at: new Date().toISOString() };
      writeStore(storeKey, Object.assign({ _meta: storeMeta }, persisted));
    }

    var ui = {
      view: page === 'product' ? 'specs' : 'cards',
      category: 'all',
      risk: 'all',
      dim: 'all',
      chkFilter: 'all',
      search: '',
      openDetails: Object.create(null),
      drawerOpen: false,
      cmpA: persisted.cmpA || 'xiaomi-wpb1026s',
      cmpB: persisted.cmpB || 'ugreen-pb574'
    };

    var toastTimer = null;
    var drawerId = 'dns-prd-drawer-' + page;

    // 顶部栏
    var head = el('div', 'dns-prd-head');
    var hMain = el('div', 'dns-prd-head-main');
    hMain.appendChild(el('span', 'dns-prd-kicker', page === 'product' ? '产品机会 · 规格与验证' : '设计验证 · 结构/操作/材料'));
    hMain.appendChild(el('h2', 'dns-prd-title', page === 'product' ? '竞品规格对照与上市前验证清单' : '竞品设计取舍库与双款对比'));
    hMain.appendChild(el('span', 'dns-prd-meta', '样本 ' + CATALOG.length + ' 款（5品类）' + (snap.as_of ? ' · 快照 ' + snap.as_of : ' · 离线证据包')));
    head.appendChild(hMain);

    var stats = el('div', 'dns-prd-stats');
    head.appendChild(stats);
    shell.appendChild(head);

    // 纪律红线横幅
    var guard = el('div', 'dns-prd-guard');
    guard.appendChild(el('b', '', page === 'product' ? '证据红线：' : '研究边界：'));
    guard.appendChild(el(
      'span',
      '',
      page === 'product'
        ? '按拆解、评测原文与官方规格分列“仅宣传或有条件”和“适合对标”的项目。缺少实测值或来源冲突时会单独标注。可在“海外市场”交叉核对同站点的产品线索，销量估计不能证明性能。'
        : '博主观点、第三方拆解与局部评论仅作设计取舍线索，绝不陈述为普遍用户偏好；无虚构型号与未核认证。'
    ));
    shell.appendChild(guard);

    // 导航栏
    var nav = el('div', 'dns-prd-nav');
    var tabsWrap = el('div', 'dns-prd-tabs');
    tabsWrap.setAttribute('role', 'tablist');
    tabsWrap.setAttribute('aria-label', '视图切换');
    nav.appendChild(tabsWrap);

    var navActs = el('div', 'dns-prd-nav-actions');
    var exportBtn = el('button', 'dns-prd-btn is-primary', page === 'product' ? '导出验证单' : '导出设计事项');
    exportBtn.type = 'button';
    exportBtn.setAttribute('aria-expanded', 'false');
    exportBtn.setAttribute('aria-controls', drawerId);
    exportBtn.setAttribute('data-prd-focus', 'export-btn');
    var resetBtn = el('button', 'dns-prd-btn', '重置勾选');
    resetBtn.type = 'button';
    navActs.appendChild(exportBtn);
    navActs.appendChild(resetBtn);
    nav.appendChild(navActs);
    shell.appendChild(nav);

    // 主工作区
    var body = el('div', 'dns-prd-body');
    shell.appendChild(body);

    var contentArea = el('div', 'dns-prd-content');
    body.appendChild(contentArea);

    var toast = el('div', 'dns-prd-toast');
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    toast.hidden = true;
    body.appendChild(toast);

    // 导出抽屉
    var drawer = el('div', 'dns-prd-drawer');
    drawer.id = drawerId;
    drawer.hidden = true;
    var drHead = el('div', 'dns-prd-drawer-head');
    drHead.appendChild(el('h3', 'dns-prd-drawer-title', page === 'product' ? '可复制 / 导出的产品验证记录' : '可复制 / 导出的设计取舍验证单'));
    var drBtns = el('div', 'dns-prd-nav-actions');
    var copyBtn = el('button', 'dns-prd-btn is-primary', '复制文本');
    copyBtn.type = 'button';
    var dlMdBtn = el('button', 'dns-prd-btn', '导出 Markdown');
    dlMdBtn.type = 'button';
    var dlCsvBtn = el('button', 'dns-prd-btn', '导出 CSV');
    dlCsvBtn.type = 'button';
    var dlJsonBtn = el('button', 'dns-prd-btn', '导出 JSON');
    dlJsonBtn.type = 'button';
    var importJsonInput = el('input', '');
    importJsonInput.type = 'file';
    importJsonInput.accept = '.json,application/json';
    importJsonInput.hidden = true;
    var importJsonBtn = el('button', 'dns-prd-btn', '导入 JSON');
    importJsonBtn.type = 'button';
    var closeDrBtn = el('button', 'dns-prd-btn', '关闭');
    closeDrBtn.type = 'button';
    drBtns.appendChild(copyBtn);
    drBtns.appendChild(dlMdBtn);
    drBtns.appendChild(dlCsvBtn);
    drBtns.appendChild(dlJsonBtn);
    drBtns.appendChild(importJsonBtn);
    drBtns.appendChild(importJsonInput);
    drBtns.appendChild(closeDrBtn);
    drHead.appendChild(drBtns);
    drawer.appendChild(drHead);
    var drPre = el('textarea', 'dns-prd-pre');
    drPre.readOnly = true;
    drPre.setAttribute('aria-label', '导出记录预览文本');
    drawer.appendChild(drPre);
    body.appendChild(drawer);

    if (storeInfo.baselineChanged) {
      body.appendChild(el('div', 'dns-prd-guard', '已自动沿用上版验证记录（旧基线 ' + storeInfo.prevBuild + ' → 当前 ' + (snap.build_id || '未知') + '），请复核变动项。保存时将更新至当前基线。'));
    }

    body.appendChild(el(
      'div',
      'dns-prd-foot',
      '本地持久化：勾选状态、验证备注与对比选择保存在当前浏览器（跨发版自动沿用，支持 JSON 存档导入导出；零联网上传）。来源覆盖：本地充电头网拆解原文（10份）、我爱音频网评测原文（4份）、CalDigit/Anker 官方公开规格（3份，已标缺拆解）及 M117 官方标准。'
    ));

    function notify(msg) {
      toast.textContent = msg;
      toast.hidden = false;
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = setTimeout(function () { toast.hidden = true; }, 3500);
    }

    function getExportMd() {
      return page === 'product'
        ? buildProductMd(snap, persisted.chkState, persisted.specPicked)
        : buildDesignMd(snap, persisted.designPicked, ui.cmpA, ui.cmpB, persisted.designNotes);
    }
    function getExportCsv() {
      return page === 'product'
        ? buildProductCsv(snap, persisted.chkState)
        : buildDesignCsv(snap, persisted.designPicked, persisted.designNotes);
    }

    function renderStats() {
      clearNode(stats);
      var conflictN = CATALOG.filter(function (c) { return c.evidenceType === 'conflict'; }).length;
      var gapN = CATALOG.filter(function (c) { return c.evidenceType === 'official'; }).length;
      if (page === 'product') {
        var passN = 0, blkN = 0;
        CHECKLIST.forEach(function (it) {
          var st = (persisted.chkState[it.id] && persisted.chkState[it.id].status) || 'todo';
          if (st === 'pass') passN++;
          if (st === 'blocked') blkN++;
        });
        var s1 = el('span', 'dns-prd-stat is-ok', '验证通过 '); s1.appendChild(el('b', '', passN + '/' + CHECKLIST.length));
        var s2 = el('span', 'dns-prd-stat is-stop', '阻塞 '); s2.appendChild(el('b', '', String(blkN)));
        var s3 = el('span', 'dns-prd-stat is-warn', '待补拆解/冲突 '); s3.appendChild(el('b', '', String(gapN + conflictN)));
        stats.appendChild(s1);
        if (blkN > 0) stats.appendChild(s2);
        stats.appendChild(s3);
      } else {
        var pickedN = CATALOG.filter(function (c) { return persisted.designPicked[c.id]; }).length;
        var d1 = el('span', 'dns-prd-stat is-info', '本地原文 '); d1.appendChild(el('b', '', String(CATALOG.length - gapN)));
        var d2 = el('span', 'dns-prd-stat is-warn', '待补拆解 '); d2.appendChild(el('b', '', String(gapN)));
        var d3 = el('span', 'dns-prd-stat is-ok', '已选导出 '); d3.appendChild(el('b', '', String(pickedN)));
        stats.appendChild(d1); stats.appendChild(d2); stats.appendChild(d3);
      }
    }

    function renderTabs() {
      clearNode(tabsWrap);
      var defs = page === 'product'
        ? [
            { k: 'specs', label: '竞品规格对照', cnt: CATALOG.length },
            { k: 'checklist', label: '上市前验证清单', cnt: CHECKLIST.length },
            { k: 'standards', label: '标准与动态基线', cnt: STANDARDS.length }
          ]
        : [
            { k: 'cards', label: '设计取舍库', cnt: CATALOG.length },
            { k: 'compare', label: '双款并排对比', cnt: 2 }
          ];
      defs.forEach(function (d) {
        var b = el('button', 'dns-prd-tab', d.label + ' ');
        b.type = 'button';
        b.setAttribute('role', 'tab');
        b.setAttribute('data-prd-focus', 'tab:' + d.k);
        b.setAttribute('aria-selected', ui.view === d.k ? 'true' : 'false');
        b.appendChild(el('span', 'dns-prd-cnt', String(d.cnt)));
        b.addEventListener('click', function () {
          ui.view = d.k;
          render();
        });
        tabsWrap.appendChild(b);
      });
    }

    function buildCategoryToolbar(extraPills, extraFilterKey, onExtra, showSearch) {
      var tb = el('div', 'dns-prd-toolbar');
      var catPills = el('div', 'dns-prd-pills');
      catPills.setAttribute('role', 'group');
      catPills.setAttribute('aria-label', '按品类筛选');
      var sourceList = (page === 'product' && ui.view === 'checklist') ? CHECKLIST : CATALOG;
      CATEGORIES.forEach(function (cat) {
        var cnt = cat.key === 'all' ? sourceList.length : sourceList.filter(function (x) { return x.category === cat.key; }).length;
        var b = el('button', 'dns-prd-pill', cat.label + ' ');
        b.type = 'button';
        b.setAttribute('data-prd-focus', 'cat:' + cat.key);
        b.setAttribute('aria-pressed', ui.category === cat.key ? 'true' : 'false');
        b.appendChild(el('span', 'dns-prd-cnt', String(cnt)));
        b.addEventListener('click', function () {
          ui.category = cat.key;
          render();
        });
        catPills.appendChild(b);
      });
      tb.appendChild(catPills);

      if (extraPills || showSearch) {
        var sr = el('div', 'dns-prd-search-row');
        if (extraPills) {
          var sel = document.createElement('select');
          sel.className = 'dns-prd-select';
          sel.setAttribute('data-prd-focus', 'extra-filter');
          sel.setAttribute('aria-label', page === 'product' && ui.view === 'checklist' ? '按验证状态筛选' : '按维度或关注点筛选');
          extraPills.forEach(function (ep) {
            var opt = document.createElement('option');
            opt.value = ep.key;
            opt.textContent = ep.label;
            if (extraFilterKey === ep.key) opt.selected = true;
            sel.appendChild(opt);
          });
          sel.addEventListener('change', function () { onExtra(sel.value); render(); });
          sr.appendChild(sel);
        }
        if (showSearch) {
          var inp = document.createElement('input');
          inp.type = 'search';
          inp.className = 'dns-prd-input dns-prd-search';
          inp.setAttribute('data-prd-focus', 'search');
          inp.setAttribute('aria-label', '检索型号、芯片、材料或标准');
          inp.placeholder = '检索型号/芯片/材料/标准…';
          inp.value = ui.search;
          inp.addEventListener('input', function () {
            ui.search = inp.value;
            renderContentOnly();
          });
          sr.appendChild(inp);
        }
        tb.appendChild(sr);
      }
      return tb;
    }

    function filteredCatalog() {
      return CATALOG.filter(function (c) {
        if (ui.category !== 'all' && c.category !== ui.category) return false;
        if (page === 'product' && ui.risk !== 'all' && c.riskTags.indexOf(ui.risk) === -1) return false;
        if (page === 'design' && ui.dim !== 'all' && c.dims.indexOf(ui.dim) === -1) return false;
        if (!matchesSearch(c, ui.search.trim())) return false;
        return true;
      });
    }

    function filteredChecklist() {
      return CHECKLIST.filter(function (it) {
        if (ui.category !== 'all' && it.category !== ui.category) return false;
        var st = (persisted.chkState[it.id] && persisted.chkState[it.id].status) || 'todo';
        if (ui.chkFilter !== 'all' && st !== ui.chkFilter) return false;
        if (!matchesSearch(it, ui.search.trim())) return false;
        return true;
      });
    }

    function renderProductSpecs(host) {
      var list = filteredCatalog();
      if (!list.length) {
        if (ui.category === 'tag' && !ui.search.trim()) {
          var gap = data && data._fiveMarkets && data._fiveMarkets.focusGaps && data._fiveMarkets.focusGaps.tag;
          var box = el('div', 'dns-prd-empty');
          box.appendChild(el('strong', '', '防丢卡（Smart Tracker Card）· 本地拆解库待补采'));
          box.appendChild(el('p', '', '本仓库图文拆解/评测目录暂未收录防丢卡实物拆解原文，严禁凭通用参数伪造对比项。'));
          if (gap && gap.totals) {
            box.appendChild(el('p', '', '已核验市场样本参考（Track A ' + gap.trackAAsOf + ' 物品查找器 6 站）：共 ' + gap.totals.rows + ' 款，其中纯卡片形态防丢卡 ' + gap.totals.cardRows + ' 款（' + gap.totals.cardShareRowsPct + '%）/ 预估月销 ' + gap.totals.cardUnits.toLocaleString('zh-CN') + ' 件（' + gap.totals.cardShareUnitsPct + '%）。'));
          }
          box.appendChild(el('p', '', '建议优先购样拆解验证：1.6–1.9 mm 卡身抗弯与压合密封、无线充电 vs 不可换电池衰减寿命、Apple Find My + Google Find Hub 双生态实测及蜂鸣器声压级（dB）。'));
          host.appendChild(box);
          return;
        }
        host.appendChild(el('div', 'dns-prd-empty', '当前筛选/检索条件下暂无匹配竞品，请切换品类或清空关键词。'));
        return;
      }
      var grid = el('div', 'dns-prd-grid');
      list.forEach(function (c) {
        var ev = EVIDENCE_LABELS[c.evidenceType] || EVIDENCE_LABELS.review;
        var isOpen = !!ui.openDetails[c.id];
        var detId = 'dns-prd-det-' + page + '-' + c.id;

        var card = el('article', 'dns-prd-card ' + ev.card);
        card.setAttribute('data-prd-card', c.id);

        var badges = el('div', 'dns-prd-badges');
        badges.appendChild(el('span', 'dns-prd-badge is-cat', CAT_LABEL[c.category]));
        badges.appendChild(el('span', 'dns-prd-badge ' + ev.cls, ev.label));
        if (c.maker && c.maker.indexOf('和宏') !== -1) {
          badges.appendChild(el('span', 'dns-prd-badge is-info', '和宏自造样本'));
        }
        card.appendChild(badges);

        var ch = el('div', 'dns-prd-card-head');
        var cw = el('div', 'dns-prd-card-title-wrap');
        cw.appendChild(el('h3', 'dns-prd-card-title', c.brand + ' · ' + c.name));
        cw.appendChild(el('div', 'dns-prd-card-sub', '型号 ' + c.model + ' ｜ ' + c.date));
        ch.appendChild(cw);
        card.appendChild(ch);

        var kv = el('div', 'dns-prd-kv-grid');
        var k1 = el('div', 'dns-prd-kv');
        k1.appendChild(el('div', 'dns-prd-k', '形态与尺寸重量'));
        k1.appendChild(el('div', 'dns-prd-v', c.sizeWeight));
        var k2 = el('div', 'dns-prd-kv');
        k2.appendChild(el('div', 'dns-prd-k', '核实规格/实测'));
        k2.appendChild(el('div', 'dns-prd-v', c.coreSpecs));
        kv.appendChild(k1);
        kv.appendChild(k2);
        card.appendChild(kv);

        var co1 = el('div', 'dns-prd-callout is-ok');
        co1.appendChild(el('b', '', '适合对标：'));
        co1.appendChild(document.createTextNode(c.benchmarkFit.replace(/^适合对标：/, '')));
        card.appendChild(co1);

        var co2 = el('div', 'dns-prd-callout ' + (c.evidenceType === 'conflict' ? 'is-stop' : 'is-warn'));
        co2.appendChild(el('b', '', '宣传/口径风险：'));
        co2.appendChild(document.createTextNode(c.marketingTrap.replace(/^注意点：/, '')));
        card.appendChild(co2);

        var det = el('div', 'dns-prd-card-detail');
        det.id = detId;
        det.hidden = !isOpen;
        var adv = el('div', 'dns-prd-callout');
        adv.appendChild(el('b', '', '工程验证建议：'));
        adv.appendChild(document.createTextNode(c.validationAdvice));
        det.appendChild(adv);
        var gap = el('div', 'dns-prd-callout is-warn');
        gap.appendChild(el('b', '', '信息缺失/待测：'));
        gap.appendChild(document.createTextNode(c.dataGap));
        det.appendChild(gap);
        var src = el('div', 'dns-prd-source');
        src.appendChild(document.createTextNode('来源：'));
        src.appendChild(makeLink(c.sourceName + ' ↗', c.sourceUrl));
        src.appendChild(document.createTextNode(' ｜ 本地路径：'));
        src.appendChild(el('code', '', c.localPath));
        src.appendChild(document.createTextNode('（配图：' + c.localPhotos + '）'));
        det.appendChild(src);
        card.appendChild(det);

        var foot = el('div', 'dns-prd-card-foot');
        var lbl = el('label', 'dns-prd-check-label');
        var cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = !!persisted.specPicked[c.id];
        cb.setAttribute('data-prd-focus', 'spec-cb:' + c.id);
        cb.addEventListener('change', function () {
          persisted.specPicked[c.id] = cb.checked;
          save();
          if (ui.drawerOpen) drPre.value = getExportMd();
          notify(cb.checked ? '已加入对标导出：' + c.model : '已移出对标导出：' + c.model);
        });
        lbl.appendChild(cb);
        lbl.appendChild(el('span', '', '纳入导出'));
        foot.appendChild(lbl);

        var btns = el('div', 'dns-prd-card-btns');
        var tbtn = el('button', 'dns-prd-btn', isOpen ? '收起验证详情' : '验证建议与原文');
        tbtn.type = 'button';
        tbtn.setAttribute('data-prd-focus', 'spec-exp:' + c.id);
        tbtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
        tbtn.setAttribute('aria-controls', detId);
        tbtn.addEventListener('click', function () {
          ui.openDetails[c.id] = !ui.openDetails[c.id];
          renderContentOnly();
        });
        btns.appendChild(tbtn);
        foot.appendChild(btns);
        card.appendChild(foot);
        grid.appendChild(card);
      });
      host.appendChild(grid);
    }

    function renderProductChecklist(host) {
      var list = filteredChecklist();
      if (!list.length) {
        host.appendChild(el('div', 'dns-prd-empty', '当前筛选条件下暂无验证项，可切回「全部品类」与「全部状态」。'));
        return;
      }
      var wrap = el('div', 'dns-prd-checklist');
      list.forEach(function (it, idx) {
        var rec = persisted.chkState[it.id] || {};
        var st = CHK_STATUS_LABEL[rec.status] ? rec.status : 'todo';
        var item = el('article', 'dns-prd-chk-item st-' + st);
        item.setAttribute('data-prd-chk', it.id);

        var top = el('div', 'dns-prd-chk-top');
        var cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.className = 'dns-prd-chk-box';
        cb.checked = st === 'pass';
        cb.setAttribute('data-prd-focus', 'chk-cb:' + it.id);
        cb.setAttribute('aria-label', '标记通过：' + it.title);
        cb.addEventListener('change', function () {
          persisted.chkState[it.id] = { status: cb.checked ? 'pass' : 'todo', note: rec.note || '' };
          save();
          restoreAfterFilterRemoval('chk-cb', idx, it.id, st === 'pass' ? '已恢复为待验证' : '已标记验证通过');
        });
        top.appendChild(cb);

        var mid = el('div', '');
        var bg = el('div', 'dns-prd-badges');
        bg.appendChild(el('span', 'dns-prd-badge is-cat', CAT_LABEL[it.category]));
        bg.appendChild(el('span', 'dns-prd-badge ' + (it.risk === 'P0' ? 'is-stop' : 'is-warn'), it.risk));
        bg.appendChild(el('span', 'dns-prd-badge is-info', it.role));
        mid.appendChild(bg);
        mid.appendChild(el('h3', 'dns-prd-chk-title', it.title));
        mid.appendChild(el('p', 'dns-prd-chk-desc', '标准/依据：' + it.standardRef + ' ｜ ' + it.anchor));
        top.appendChild(mid);

        var sel = document.createElement('select');
        sel.className = 'dns-prd-select';
        sel.setAttribute('data-prd-focus', 'chk-sel:' + it.id);
        sel.setAttribute('aria-label', '状态：' + it.title);
        ['todo', 'pass', 'blocked', 'na'].forEach(function (k) {
          var o = document.createElement('option');
          o.value = k;
          o.textContent = CHK_STATUS_LABEL[k];
          if (st === k) o.selected = true;
          sel.appendChild(o);
        });
        sel.addEventListener('change', function () {
          persisted.chkState[it.id] = { status: sel.value, note: rec.note || '' };
          save();
          restoreAfterFilterRemoval('chk-sel', idx, it.id, '状态已更新为「' + CHK_STATUS_LABEL[sel.value] + '」');
        });
        top.appendChild(sel);
        item.appendChild(top);

        var meta = el('div', 'dns-prd-chk-meta');
        var m1 = el('div', ''); m1.appendChild(el('b', '', '试验方法：')); m1.appendChild(document.createTextNode(it.method));
        var m2 = el('div', ''); m2.appendChild(el('b', '', '放行判据：')); m2.appendChild(document.createTextNode(it.criteria));
        meta.appendChild(m1); meta.appendChild(m2);
        item.appendChild(meta);

        var nr = el('div', 'dns-prd-note-row');
        var nid = 'dns-prd-note-' + it.id;
        var nl = el('label', '', '验证备注：');
        nl.setAttribute('for', nid);
        var ni = document.createElement('input');
        ni.type = 'text';
        ni.id = nid;
        ni.className = 'dns-prd-input';
        ni.placeholder = '记录实验室结论、报告编号或阻塞原因…';
        ni.value = rec.note || '';
        ni.addEventListener('input', function () {
          var cur = persisted.chkState[it.id] || { status: st, note: '' };
          persisted.chkState[it.id] = { status: cur.status, note: ni.value };
          save();
          if (ui.drawerOpen) drPre.value = getExportMd();
        });
        nr.appendChild(nl); nr.appendChild(ni);
        item.appendChild(nr);
        wrap.appendChild(item);
      });
      host.appendChild(wrap);
    }

    function restoreAfterFilterRemoval(prefix, prevIndex, prevId, msg) {
      render();
      var same = shell.querySelector('[data-prd-focus="' + prefix + ':' + prevId + '"]');
      if (same && same.focus) {
        same.focus();
      } else {
        var remaining = shell.querySelectorAll('[data-prd-focus^="' + prefix + ':"]');
        if (remaining.length) {
          var pick = remaining[Math.min(prevIndex, remaining.length - 1)];
          if (pick && pick.focus) pick.focus();
        } else {
          var extra = shell.querySelector('[data-prd-focus="extra-filter"]') || shell.querySelector('[data-prd-focus="tab:' + ui.view + '"]');
          if (extra && extra.focus) extra.focus();
        }
      }
      notify(msg);
    }

    function renderStandardsAndLive(host) {
      // 实时读取 DDATA 关键指标（诚实缺省，不造数）
      var liveBox = el('div', 'dns-prd-live-grid');
      if (hasLiveData) {
        var p56 = lastSeriesVal(data, 'P56');
        var p66 = lastSeriesVal(data, 'P66');
        var p68 = lastSeriesVal(data, 'P68');
        var p46 = lastSeriesVal(data, 'P46');
        var cards = [
          { l: 'WPC Qi2 认证快照 (P56)', v: p56 ? String(p56.value) + ' 条' : '—', s: (p56 ? '观测 ' + p56.date + ' · ' : '') + '状态：' + fmtFresh(data, 'P56') + '（非市占率）' },
          { l: 'Amazon 线材榜 (P66)', v: p66 ? String(p66.value) + ' 条样本' : '—', s: (p66 ? '末值 ' + p66.date + ' · ' : '') + '状态：' + fmtFresh(data, 'P66') },
          { l: 'Amazon 充电配件榜 (P68)', v: p68 ? String(p68.value) + ' 条样本' : '—', s: (p68 ? '末值 ' + p68.date + ' · ' : '') + '状态：' + fmtFresh(data, 'P68') },
          { l: '全球腕戴设备出货量 (P46)', v: p46 ? String(p46.value) + ' 百万台' : '—', s: (p46 ? '末值 ' + p46.date + ' · ' : '') + '状态：' + fmtFresh(data, 'P46') }
        ];
        cards.forEach(function (c) {
          var k = el('div', 'dns-prd-kpi');
          k.appendChild(el('div', 'dns-prd-kpi-l', c.l));
          k.appendChild(el('div', 'dns-prd-kpi-v', c.v));
          k.appendChild(el('div', 'dns-prd-kpi-s', c.s));
          liveBox.appendChild(k);
        });
        host.appendChild(liveBox);
      } else {
        host.appendChild(el('div', 'dns-prd-callout is-warn', '未传入实时 DDATA 快照，仅展示已核验的静态标准节点（不补模拟指标）。'));
      }

      var notice = el('div', 'dns-prd-callout');
      notice.style.marginBottom = '10px';
      notice.appendChild(el('b', '', '口径声明：'));
      notice.appendChild(document.createTextNode('标准日期来自专题 M117，分别标明发布、生效与强制执行时间。认证目录可能重复收录同一产品。请在“海外市场”查看 Sorftime 分站点样本，不能用认证数量推算销量或市场份额。'));
      host.appendChild(notice);

      var sl = el('div', 'dns-prd-std-list');
      STANDARDS.forEach(function (s) {
        var r = el('div', 'dns-prd-std-row');
        var dCol = el('div', 'dns-prd-std-date');
        dCol.appendChild(el('div', '', s.id));
        dCol.appendChild(el('div', '', s.date));
        var mCol = el('div', '');
        var bg = el('div', 'dns-prd-badges');
        bg.appendChild(el('span', 'dns-prd-badge ' + (s.maturity === '正式生效' ? 'is-ok' : 'is-info'), s.maturity));
        bg.appendChild(el('strong', '', s.name));
        mCol.appendChild(bg);
        mCol.appendChild(el('div', 'dns-prd-v', s.note + ' '));
        mCol.lastChild.appendChild(makeLink('官方出处 ↗', s.url));
        r.appendChild(dCol);
        r.appendChild(mCol);
        sl.appendChild(r);
      });
      host.appendChild(sl);
    }

    function renderDesignCards(host) {
      // 快捷对比条
      var a = findItem(ui.cmpA), b = findItem(ui.cmpB);
      var cbar = el('div', 'dns-prd-compare-bar');
      var ctext = el('span', '', '当前双款对比槽：A = ' + (a ? a.brand + ' ' + a.model : '未选') + ' ｜ B = ' + (b ? b.brand + ' ' + b.model : '未选'));
      cbar.appendChild(ctext);
      var goCmp = el('button', 'dns-prd-btn is-primary', '打开并排对比 →');
      goCmp.type = 'button';
      goCmp.addEventListener('click', function () {
        ui.view = 'compare';
        render();
      });
      cbar.appendChild(goCmp);
      host.appendChild(cbar);

      var list = filteredCatalog();
      if (!list.length) {
        host.appendChild(el('div', 'dns-prd-empty', '当前品类/维度/关键词下暂无设计取舍卡片。'));
        return;
      }
      var grid = el('div', 'dns-prd-grid');
      list.forEach(function (c) {
        var ev = EVIDENCE_LABELS[c.evidenceType] || EVIDENCE_LABELS.review;
        var inCmp = (ui.cmpA === c.id || ui.cmpB === c.id);
        var slotTag = ui.cmpA === c.id ? 'A' : (ui.cmpB === c.id ? 'B' : '');
        var isOpen = !!ui.openDetails[c.id];
        var detId = 'dns-prd-des-det-' + c.id;

        var card = el('article', 'dns-prd-card ' + ev.card + (inCmp ? ' is-compared' : ''));
        card.setAttribute('data-prd-des-card', c.id);

        var badges = el('div', 'dns-prd-badges');
        badges.appendChild(el('span', 'dns-prd-badge is-cat', CAT_LABEL[c.category]));
        badges.appendChild(el('span', 'dns-prd-badge ' + ev.cls, ev.label));
        if (slotTag) badges.appendChild(el('span', 'dns-prd-badge is-info', '对比槽 ' + slotTag));
        c.dims.forEach(function (dk) {
          var dm = DESIGN_DIMS.filter(function (x) { return x.key === dk; })[0];
          if (dm) badges.appendChild(el('span', 'dns-prd-badge', dm.label));
        });
        card.appendChild(badges);

        var ch = el('div', 'dns-prd-card-head');
        var cw = el('div', 'dns-prd-card-title-wrap');
        cw.appendChild(el('h3', 'dns-prd-card-title', c.brand + ' · ' + c.name));
        cw.appendChild(el('div', 'dns-prd-card-sub', c.form + ' ｜ ' + c.date));
        ch.appendChild(cw);
        card.appendChild(ch);

        var kv = el('div', 'dns-prd-kv-grid');
        var g1 = el('div', 'dns-prd-kv');
        g1.appendChild(el('div', 'dns-prd-k', '结构与散热方案'));
        g1.appendChild(el('div', 'dns-prd-v', c.structure));
        var g2 = el('div', 'dns-prd-kv');
        g2.appendChild(el('div', 'dns-prd-k', '材料与表面工艺'));
        g2.appendChild(el('div', 'dns-prd-v', c.material));
        var g3 = el('div', 'dns-prd-kv is-full');
        g3.appendChild(el('div', 'dns-prd-k', '操作与交互'));
        g3.appendChild(el('div', 'dns-prd-v', c.interaction));
        kv.appendChild(g1); kv.appendChild(g2); kv.appendChild(g3);
        card.appendChild(kv);

        var coGain = el('div', 'dns-prd-callout is-ok');
        coGain.appendChild(el('b', '', '得到什么：'));
        coGain.appendChild(document.createTextNode(c.gained));
        card.appendChild(coGain);

        var coLoss = el('div', 'dns-prd-callout ' + (c.evidenceType === 'conflict' ? 'is-stop' : 'is-warn'));
        coLoss.appendChild(el('b', '', '牺牲什么：'));
        coLoss.appendChild(document.createTextNode(c.sacrificed));
        card.appendChild(coLoss);

        var det = el('div', 'dns-prd-card-detail');
        det.id = detId;
        det.hidden = !isOpen;
        var qBox = el('div', 'dns-prd-callout');
        qBox.appendChild(el('b', '', '待验证设计问题：'));
        qBox.appendChild(document.createTextNode(c.openQuestions));
        det.appendChild(qBox);
        var lim = el('div', 'dns-prd-callout is-warn');
        lim.appendChild(el('b', '', '证据局限（非普遍偏好）：'));
        lim.appendChild(document.createTextNode(c.evidenceLimit));
        det.appendChild(lim);
        var src = el('div', 'dns-prd-source');
        src.appendChild(document.createTextNode('原文证据：'));
        src.appendChild(makeLink(c.sourceName + ' ↗', c.sourceUrl));
        src.appendChild(document.createTextNode(' ｜ 本地目录：'));
        src.appendChild(el('code', '', c.localPath));
        src.appendChild(document.createTextNode(' ｜ 配图：' + c.localPhotos));
        det.appendChild(src);

        var nr = el('div', 'dns-prd-note-row');
        var nid = 'dns-prd-des-note-' + c.id;
        var nl = el('label', '', '设计备注：');
        nl.setAttribute('for', nid);
        var ni = document.createElement('input');
        ni.type = 'text';
        ni.id = nid;
        ni.className = 'dns-prd-input';
        ni.placeholder = '记录 ID/结构评估意见（随导出单保留）…';
        ni.value = persisted.designNotes[c.id] || '';
        ni.addEventListener('input', function () {
          persisted.designNotes[c.id] = ni.value;
          save();
          if (ui.drawerOpen) drPre.value = getExportMd();
        });
        nr.appendChild(nl); nr.appendChild(ni);
        det.appendChild(nr);
        card.appendChild(det);

        var foot = el('div', 'dns-prd-card-foot');
        var lbl = el('label', 'dns-prd-check-label');
        var cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = !!persisted.designPicked[c.id];
        cb.setAttribute('data-prd-focus', 'des-cb:' + c.id);
        cb.addEventListener('change', function () {
          persisted.designPicked[c.id] = cb.checked;
          save();
          renderStats();
          if (ui.drawerOpen) drPre.value = getExportMd();
          notify(cb.checked ? '已加入设计验证导出：' + c.model : '已移出导出：' + c.model);
        });
        lbl.appendChild(cb);
        lbl.appendChild(el('span', '', '加入导出'));
        foot.appendChild(lbl);

        var btns = el('div', 'dns-prd-card-btns');
        var cmpBtn = el('button', 'dns-prd-btn', slotTag ? ('在对比槽 ' + slotTag) : '设为对比');
        cmpBtn.type = 'button';
        cmpBtn.setAttribute('aria-pressed', inCmp ? 'true' : 'false');
        cmpBtn.setAttribute('data-prd-focus', 'des-cmp:' + c.id);
        cmpBtn.addEventListener('click', function () {
          if (ui.cmpA === c.id) {
            notify('该款已在对比槽 A。');
            return;
          }
          if (ui.cmpB === c.id) {
            notify('该款已在对比槽 B。');
            return;
          }
          ui.cmpB = ui.cmpA;
          ui.cmpA = c.id;
          persisted.cmpA = ui.cmpA;
          persisted.cmpB = ui.cmpB;
          save();
          renderContentOnly();
          notify('已将「' + c.brand + ' ' + c.model + '」放入对比槽 A（原 A 移至 B）。');
        });
        var tbtn = el('button', 'dns-prd-btn', isOpen ? '收起证据' : '图文证据与备注');
        tbtn.type = 'button';
        tbtn.setAttribute('data-prd-focus', 'des-exp:' + c.id);
        tbtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
        tbtn.setAttribute('aria-controls', detId);
        tbtn.addEventListener('click', function () {
          ui.openDetails[c.id] = !ui.openDetails[c.id];
          renderContentOnly();
        });
        btns.appendChild(cmpBtn);
        btns.appendChild(tbtn);
        foot.appendChild(btns);
        card.appendChild(foot);
        grid.appendChild(card);
      });
      host.appendChild(grid);
    }

    function renderDesignCompare(host) {
      var presets = el('div', 'dns-prd-presets');
      COMPARE_PRESETS.forEach(function (pr) {
        var b = el('button', 'dns-prd-pill', pr.label);
        b.type = 'button';
        b.setAttribute('aria-pressed', (ui.cmpA === pr.a && ui.cmpB === pr.b) ? 'true' : 'false');
        b.addEventListener('click', function () {
          ui.cmpA = pr.a; ui.cmpB = pr.b;
          persisted.cmpA = ui.cmpA; persisted.cmpB = ui.cmpB;
          save();
          renderContentOnly();
        });
        presets.appendChild(b);
      });
      host.appendChild(presets);

      var pickBar = el('div', 'dns-prd-toolbar');
      function makeSel(slot, curId) {
        var wrap = el('div', 'dns-prd-search-row');
        wrap.appendChild(el('strong', '', '对比款 ' + slot + '：'));
        var s = document.createElement('select');
        s.className = 'dns-prd-select';
        s.setAttribute('aria-label', '选择对比款 ' + slot);
        s.setAttribute('data-prd-focus', 'cmp-sel-' + slot);
        CATALOG.forEach(function (c) {
          var o = document.createElement('option');
          o.value = c.id;
          o.textContent = '[' + CAT_LABEL[c.category] + '] ' + c.brand + ' · ' + c.name;
          if (c.id === curId) o.selected = true;
          s.appendChild(o);
        });
        s.addEventListener('change', function () {
          if (slot === 'A') ui.cmpA = s.value;
          else ui.cmpB = s.value;
          persisted.cmpA = ui.cmpA; persisted.cmpB = ui.cmpB;
          save();
          renderContentOnly();
        });
        wrap.appendChild(s);
        return wrap;
      }
      var swapBtn = el('button', 'dns-prd-btn', '⇄ 互换 A/B');
      swapBtn.type = 'button';
      swapBtn.addEventListener('click', function () {
        var tmp = ui.cmpA; ui.cmpA = ui.cmpB; ui.cmpB = tmp;
        persisted.cmpA = ui.cmpA; persisted.cmpB = ui.cmpB;
        save();
        renderContentOnly();
      });
      pickBar.appendChild(makeSel('A', ui.cmpA));
      pickBar.appendChild(makeSel('B', ui.cmpB));
      pickBar.appendChild(swapBtn);
      host.appendChild(pickBar);

      var a = findItem(ui.cmpA) || CATALOG[0];
      var b = findItem(ui.cmpB) || CATALOG[1];
      var rows = [
        ['品类与形态', CAT_LABEL[a.category] + ' · ' + a.form, CAT_LABEL[b.category] + ' · ' + b.form],
        ['尺寸与实测重量', a.sizeWeight, b.sizeWeight],
        ['核心规格', a.coreSpecs, b.coreSpecs],
        ['结构与散热', a.structure, b.structure],
        ['材料与表面', a.material, b.material],
        ['操作与交互', a.interaction, b.interaction],
        ['得到什么', a.gained, b.gained],
        ['牺牲什么', a.sacrificed, b.sacrificed],
        ['认证与合规备注', a.certNote, b.certNote],
        ['宣传/口径风险', a.marketingTrap, b.marketingTrap],
        ['信息缺失与待测', a.dataGap, b.dataGap],
        ['证据局限', a.evidenceLimit, b.evidenceLimit],
        ['待验证设计问题', a.openQuestions, b.openQuestions],
        ['本地配图状态', a.localPhotos, b.localPhotos]
      ];

      // 桌面端表格
      var tw = el('div', 'dns-prd-table-wrap');
      var tbl = el('table', 'dns-prd-table');
      var thead = document.createElement('thead');
      var hr = document.createElement('tr');
      hr.appendChild(el('th', '', '对照维度'));
      hr.appendChild(el('th', '', 'A · ' + a.brand + ' ' + a.model + '（' + EVIDENCE_LABELS[a.evidenceType].label + '）'));
      hr.appendChild(el('th', '', 'B · ' + b.brand + ' ' + b.model + '（' + EVIDENCE_LABELS[b.evidenceType].label + '）'));
      thead.appendChild(hr);
      tbl.appendChild(thead);
      var tbody = document.createElement('tbody');
      rows.forEach(function (r) {
        var tr = document.createElement('tr');
        tr.appendChild(el('th', '', r[0]));
        tr.appendChild(el('td', '', r[1]));
        tr.appendChild(el('td', '', r[2]));
        tbody.appendChild(tr);
      });
      var trSrc = document.createElement('tr');
      trSrc.appendChild(el('th', '', '原文出处'));
      var tdA = document.createElement('td'); tdA.appendChild(makeLink(a.sourceName + ' ↗', a.sourceUrl));
      var tdB = document.createElement('td'); tdB.appendChild(makeLink(b.sourceName + ' ↗', b.sourceUrl));
      trSrc.appendChild(tdA); trSrc.appendChild(tdB);
      tbody.appendChild(trSrc);
      tbl.appendChild(tbody);
      tw.appendChild(tbl);
      host.appendChild(tw);

      // 窄屏堆叠视图（≤640px 零横向溢出）
      var stack = el('div', 'dns-prd-cmp-stack');
      rows.forEach(function (r) {
        var d = el('div', 'dns-prd-cmp-dim');
        d.appendChild(el('div', 'dns-prd-cmp-dim-t', r[0]));
        var pair = el('div', 'dns-prd-cmp-pair');
        var sa = el('div', 'dns-prd-cmp-slot'); sa.appendChild(el('b', '', 'A · ' + a.brand + ' ' + a.model)); sa.appendChild(document.createTextNode(r[1]));
        var sb = el('div', 'dns-prd-cmp-slot'); sb.appendChild(el('b', '', 'B · ' + b.brand + ' ' + b.model)); sb.appendChild(document.createTextNode(r[2]));
        pair.appendChild(sa); pair.appendChild(sb);
        d.appendChild(pair);
        stack.appendChild(d);
      });
      host.appendChild(stack);
    }

    function renderContentOnly() {
      var activeEl = document.activeElement;
      var fk = (activeEl && shell.contains(activeEl) && activeEl.getAttribute) ? activeEl.getAttribute('data-prd-focus') : '';
      var caretPos = (activeEl && activeEl.tagName === 'INPUT' && typeof activeEl.selectionStart === 'number') ? activeEl.selectionStart : null;

      var resultsHost = contentArea.querySelector('.dns-prd-results');
      if (!resultsHost) {
        render();
        return;
      }
      clearNode(resultsHost);
      if (page === 'product') {
        if (ui.view === 'specs') renderProductSpecs(resultsHost);
        else if (ui.view === 'checklist') renderProductChecklist(resultsHost);
        else renderStandardsAndLive(resultsHost);
      } else {
        if (ui.view === 'cards') renderDesignCards(resultsHost);
        else renderDesignCompare(resultsHost);
      }
      if (fk && fk !== 'search') {
        var restore = shell.querySelector('[data-prd-focus="' + fk + '"]');
        if (restore && restore.focus) {
          restore.focus();
          if (caretPos !== null && restore.setSelectionRange) {
            try { restore.setSelectionRange(caretPos, caretPos); } catch (_) { /* ignore */ }
          }
        }
      }
    }

    function render() {
      var activeEl = document.activeElement;
      var fk = (activeEl && shell.contains(activeEl) && activeEl.getAttribute) ? activeEl.getAttribute('data-prd-focus') : '';

      renderStats();
      renderTabs();
      clearNode(contentArea);

      if (page === 'product') {
        if (ui.view === 'specs') {
          contentArea.appendChild(buildCategoryToolbar(RISK_FILTERS, ui.risk, function (v) { ui.risk = v; }, true));
        } else if (ui.view === 'checklist') {
          var stOpts = [
            { key: 'all', label: '全部状态' },
            { key: 'todo', label: '待验证' },
            { key: 'pass', label: '通过' },
            { key: 'blocked', label: '阻塞' },
            { key: 'na', label: '不适用' }
          ];
          contentArea.appendChild(buildCategoryToolbar(stOpts, ui.chkFilter, function (v) { ui.chkFilter = v; }, true));
        }
      } else {
        if (ui.view === 'cards') {
          contentArea.appendChild(buildCategoryToolbar(DESIGN_DIMS, ui.dim, function (v) { ui.dim = v; }, true));
        }
      }

      var resultsHost = el('div', 'dns-prd-results');
      contentArea.appendChild(resultsHost);
      renderContentOnly();

      drawer.hidden = !ui.drawerOpen;
      exportBtn.setAttribute('aria-expanded', ui.drawerOpen ? 'true' : 'false');
      if (ui.drawerOpen) drPre.value = getExportMd();

      if (fk) {
        var restore = shell.querySelector('[data-prd-focus="' + fk + '"]');
        if (restore && restore.focus) restore.focus();
      }
    }

    // 抽屉与键盘事件
    listen(exportBtn, 'click', function () {
      ui.drawerOpen = !ui.drawerOpen;
      render();
      if (ui.drawerOpen && drPre.focus) drPre.focus();
    });
    listen(closeDrBtn, 'click', function () {
      ui.drawerOpen = false;
      render();
      exportBtn.focus();
    });
    listen(copyBtn, 'click', function () {
      drPre.value = getExportMd();
      copyText(drPre.value, drPre, function (ok) {
        notify(ok ? '已复制导出内容到剪贴板。' : '浏览器限制自动复制，已为你选中文本框，请按 Ctrl+C。');
      });
    });
    listen(dlMdBtn, 'click', function () {
      var fname = 'DNS' + (page === 'product' ? '产品验证_' : '设计取舍_') + (snap.as_of || 'snapshot') + '.md';
      notify(downloadFile(fname, getExportMd(), 'text/markdown;charset=utf-8') ? '已触发下载：' + fname : '当前环境不支持下载，请使用复制文本。');
    });
    listen(dlCsvBtn, 'click', function () {
      var fname = 'DNS' + (page === 'product' ? '产品验证_' : '设计取舍_') + (snap.as_of || 'snapshot') + '.csv';
      notify(downloadFile(fname, getExportCsv(), 'text/csv;charset=utf-8') ? '已触发下载：' + fname : '当前环境不支持下载，请使用复制文本。');
    });
    listen(dlJsonBtn, 'click', function () {
      var payload = {
        schema: 'dns-product-archive.v1',
        page: page,
        build_id: snap.build_id || '',
        as_of: snap.as_of || '',
        exported_at: new Date().toISOString(),
        state: sanitizeProductStore(persisted)
      };
      var fname = 'DNS' + (page === 'product' ? '产品验证_' : '设计取舍_') + (snap.as_of || 'snapshot') + '.json';
      notify(downloadFile(fname, JSON.stringify(payload, null, 2), 'application/json;charset=utf-8') ? '已导出存档：' + fname : '当前环境不支持下载。');
    });
    listen(importJsonBtn, 'click', function () {
      importJsonInput.value = '';
      importJsonInput.click();
    });
    listen(importJsonInput, 'change', function () {
      var file = importJsonInput.files && importJsonInput.files[0];
      if (!file) return;
      if (file.size > 1048576) { notify('存档超过 1 MB，已拒绝导入。'); return; }
      var reader = new FileReader();
      reader.onload = function () {
        try {
          var parsed = JSON.parse(String(reader.result || ''));
          if (!isObj(parsed) || parsed.schema !== 'dns-product-archive.v1' || !isObj(parsed.state)) {
            throw new Error('schema');
          }
          var cleaned = sanitizeProductStore(parsed.state);
          persisted = cleaned;
          if (cleaned.cmpA) ui.cmpA = cleaned.cmpA;
          if (cleaned.cmpB) ui.cmpB = cleaned.cmpB;
          save();
          render();
          notify('已导入验证存档' + (parsed.build_id && parsed.build_id !== snap.build_id ? '（来源基线 ' + parsed.build_id + '）' : '') + '。');
        } catch (_) {
          notify('导入失败：文件不是有效的 DNS 产品/设计验证 JSON 存档。');
        }
      };
      reader.readAsText(file, 'utf-8');
    });
    listen(resetBtn, 'click', function () {
      if (page === 'product') {
        persisted.chkState = {};
        persisted.specPicked = {};
      } else {
        persisted.designPicked = {};
        persisted.designNotes = {};
      }
      save();
      notify('已重置本页勾选与备注。');
      render();
    });
    listen(shell, 'keydown', function (e) {
      if (e.key === 'Escape' && ui.drawerOpen) {
        e.preventDefault();
        e.stopPropagation();
        ui.drawerOpen = false;
        render();
        exportBtn.focus();
      }
    });

    render();

    var api = {
      ok: true,
      page: page,
      version: VERSION,
      catalogCount: CATALOG.length,
      checklistCount: CHECKLIST.length,
      standardCount: STANDARDS.length,
      buildId: snap.build_id,
      asOf: snap.as_of,
      cleanup: function () {
        if (toastTimer) clearTimeout(toastTimer);
        cleanups.forEach(function (f) { f(); });
      }
    };
    if (INSTANCES) INSTANCES.set(root, api);
    return api;
  }

  // 仅暴露挂载接口，绝不自动挂载
  global.DNSProduct = {
    version: VERSION,
    pages: ['product', 'design'],
    mount: mount,
    unmount: unmount
  };
})(typeof window !== 'undefined' ? window : this);
