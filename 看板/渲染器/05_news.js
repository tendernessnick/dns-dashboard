// 资讯/公告改为可直接打开原文的卡片，用左右按钮分页，数据保持只读。
// Wave 1 · FE-A7：固定阅读槽外部增加主题快筛胶囊（不改原数组，清空恢复全量，缺 02_analytics.js 独立加载零报错，槽高漂移 ≤1px）。
(function () {
  var DEFAULT_NEWS_THEMES = [
    { theme_id: 'all', label: '全部', match_mode: 'all', keywords_zh: [], keywords_en: [] },
    { theme_id: 'tariff_reg', label: '关税与法规', match_mode: 'any_keyword_word_boundary',
      keywords_zh: ['关税', '301', '豁免', '贸易协议', '贸易协定', '贸易战', '出口限制', '禁止中国', '制裁', '法案', '罚款', '欧盟', '新国标', '能效', '生态设计', '召回', '知识产权', '起诉', '纠纷', '利率', '加息', '降息', '议息', '货币政策', '贴现率', '央行', '美联储', '欧央行'],
      keywords_en: ['tariff', 'section 301', 'exclusion', 'trade deal', 'trade war', 'export ban', 'banning', 'fined', 'sanction', 'regulation', 'directive', 'ecodesign', 'recall', 'lawsuit', 'fomc', 'interest rate', 'discount rate', 'monetary policy', 'raises rates', 'rate hike', 'rate cut', 'federal reserve', 'ecb', 'boj'] },
    { theme_id: 'copper_cost', label: '铜铝与成本', match_mode: 'any_keyword_word_boundary',
      keywords_zh: ['铜', '伦铜', '沪铜', '铝', '锡', '无氧铜杆', '工程塑料', '布伦特', '原油价', '原油期货', '油价', '运价', 'SCFI', '涨价', '成本', '原材料', '物料', '存储芯片', '内存涨价', '汇率', '人民币', '贬值', '升值', '套期保值', '通胀'],
      keywords_en: ['copper', 'aluminum', 'aluminium', 'tin', 'resin', 'plastic', 'brent', 'crude oil', 'wti', 'freight', 'scfi', 'memory chip', 'dram', 'nand', 'raw material', 'commodity', 'core inflation', 'inflation', 'cost pressure', 'supply chain', 'exchange rate'] },
    { theme_id: 'fastcharge_qi2', label: '快充与Qi2', match_mode: 'any_keyword_word_boundary',
      keywords_zh: ['快充', '氮化镓', 'Qi2', 'Qi2.2', '磁吸', '无线充', '无线充电', '移动电源', '充电宝', '充电器', '充电头', '动态充电器', '充放电枪', '数据线', '雷电5', 'USB-C', 'USB4', 'AVS', '80 PLUS', '电源模块', '液冷', '超节点'],
      keywords_en: ['fast charg', 'gan', 'qi2', 'qi2.2', 'magsafe', 'wireless charg', 'power bank', 'charger', 'usb-c', 'usb4', 'usb-pd', 'pd 3.1', 'pd 3.2', 'thunderbolt', 'epr', 'avs', '240w', '140w', '100w', '67w', '25w', 'emarker', 'psu', 'power shelf', 'hvdc'] },
    { theme_id: 'earnings_ir', label: '财报与投关', match_mode: 'any_keyword_word_boundary',
      keywords_zh: ['财报', '季报', '三季度报告', '半年报', '半年度报告', '年报', '业绩', '营收', '净利润', '净利', '扣非', '毛利率', '现金流', '存货', '减值', '回购', '转股', '可转债', '募投', '募集资金', '股东户数', '股东人数', '收购', '股权', '并表', 'H股', '联交所', '董事会', '股东会', '受托管理', '分红', '质押'],
      keywords_en: ['earnings', 'beat-and-raise', 'revenue', 'profit', 'margin', 'guidance', 'post-earnings', 'buyback', 'dividend', 'ipo', 'cash flow', 'inventory', 'impairment', 'stock reaction', 'futures slide'] },
    { theme_id: 'launches_bigtech', label: '新品与大厂', match_mode: 'any_keyword_word_boundary',
      keywords_zh: ['苹果', 'Apple', 'iPhone', 'iPad', 'Mac', 'MacBook', 'AirPods', 'AirTag', 'Apple Watch', 'Siri', '小米', '华为', '三星', '荣耀', '联想', '惠普', '努比亚', '酷派', '魅族', '比亚迪', 'BYD', '贝尔金', '绿联', '安克', '倍思', '酷态科', '图拉斯', 'Bose', 'Beats', '谷歌', 'Google', 'ChatGPT', 'OpenAI', '美光', 'Micron', '开售', '上架', '预售', '曝光', '首发', '新品', '登场'],
      keywords_en: ['apple', 'iphone', 'ipad', 'macbook', 'airpods', 'samsung', 'google', 'pixel', 'micron', 'openai', 'chatgpt', 'xgimi', 'bose', 'beats', 'anker', 'ugreen', 'baseus', 'belkin', 'launch', 'unveil', 'debut'] }
  ];

  function node(tag, cls, text) {
    var el = document.createElement(tag); if (cls) el.className = cls;
    if (text != null) el.textContent = String(text); return el;
  }
  function webURL(value) {
    var text = String(value || '').trim(); if (!/^https?:\/\//i.test(text)) return '';
    try { var url = new URL(text); return /^https?:$/.test(url.protocol) ? url.href : ''; } catch (_) { return ''; }
  }
  function escRe(str) {
    return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  function resolveThemes() {
    if (typeof window !== 'undefined' && window.DNSAnalytics && typeof window.DNSAnalytics.getNewsThemes === 'function') {
      var list = window.DNSAnalytics.getNewsThemes();
      if (Array.isArray(list) && list.length) return list;
    }
    return DEFAULT_NEWS_THEMES;
  }
  function matchTheme(text, theme) {
    if (!theme || theme.match_mode === 'all' || theme.theme_id === 'all') return true;
    var hay = String(text || '');
    if (!hay) return false;
    var lower = hay.toLowerCase();
    var zh = Array.isArray(theme.keywords_zh) ? theme.keywords_zh : [];
    for (var i = 0; i < zh.length; i++) {
      var kw = String(zh[i] || '').trim().toLowerCase();
      if (kw && lower.indexOf(kw) >= 0) return true;
    }
    var en = Array.isArray(theme.keywords_en) ? theme.keywords_en : [];
    for (var j = 0; j < en.length; j++) {
      var ek = String(en[j] || '').trim();
      if (!ek) continue;
      var tail = /charg$/i.test(ek) ? '' : '(?=$|[^A-Za-z0-9])';
      var re = new RegExp('(?:^|[^A-Za-z0-9])' + escRe(ek) + tail, 'i');
      if (re.test(hay)) return true;
    }
    return false;
  }
  function itemCorpus(it) {
    if (!it || typeof it !== 'object') return '';
    return [it.title_display, it.title_zh, it.title, it.desc, it.summary].filter(Boolean).join(' ');
  }
  function buildNewsItems(list, emptyLabel) {
    var fragment = document.createDocumentFragment();
    list.forEach(function (it) {
      var title = String(it.title_display || it.title_zh || it.title || '未记录标题'), url = webURL(it.url);
      var item = node('li', 'news-item'), link = node(url ? 'a' : 'div', 'fi story-link');
      if (url) { link.href = url; link.target = '_blank'; link.rel = 'noopener noreferrer'; link.setAttribute('aria-label', '打开原文：' + title); }
      var meta = node('span', 'story-meta');
      meta.appendChild(node('i', 'dchip', it.iso || it.date || '日期未提供'));
      if (it.source) meta.appendChild(node('span', 'story-source', it.source));
      if (it.translation_status === 'needs_review') {
        var note = node('span', 'translation-note', '待校译'); note.title = '当前展示英文原题，中文译题待校译'; meta.appendChild(note);
      }
      meta.appendChild(node('span', 'story-open', url ? '原文 ↗' : '原文链接未提供'));
      link.appendChild(meta);
      var heading = node('span', 'story-title', title); heading.title = it.title || title; link.appendChild(heading);
      if (it.desc || it.summary) link.appendChild(node('span', 'story-summary', it.desc || it.summary));
      item.appendChild(link); fragment.appendChild(item);
    });
    if (!fragment.childNodes.length) fragment.appendChild(node('li', 'feed-empty', emptyLabel));
    return fragment;
  }

  var scopeRoot = (typeof root !== 'undefined' && root) ? root : (document.getElementById('dns-dash') || document);
  var themes = resolveThemes();

  scopeRoot.querySelectorAll('[data-news]').forEach(function (el) {
    var ul = el.matches('ul.feed') ? el : el.querySelector('ul.feed'); if (!ul) return;
    var raw = (typeof NEWS !== 'undefined' && NEWS) ? NEWS[el.getAttribute('data-news')] : null;
    var sourceItems = Array.isArray(raw) ? raw.filter(function (it) { return !!it && typeof it === 'object'; }) : [];
    var card = el.closest('.card') || el;
    var titleNode = card.querySelector('.card-top .t');
    var feedLabel = titleNode ? titleNode.textContent : '资讯';
    var activeThemeId = 'all';

    function renderFiltered(themeObj, resetPage) {
      var isAll = !themeObj || themeObj.theme_id === 'all' || themeObj.match_mode === 'all';
      var filtered = isAll ? sourceItems.slice() : sourceItems.filter(function (it) { return matchTheme(itemCorpus(it), themeObj); });
      var emptyMsg = isAll ? '暂无新消息' : '当前主题暂无新消息';
      ul.replaceChildren(buildNewsItems(filtered, emptyMsg));
      if (typeof window !== 'undefined' && window.DNSPager && typeof window.DNSPager.mount === 'function') {
        var pager = window.DNSPager.mount(ul, { kind: 'news', label: feedLabel, emptyText: emptyMsg });
        if (resetPage && pager && typeof pager.goTo === 'function') pager.goTo(0);
      }
    }

    renderFiltered(themes[0], false);

    // 置于固定阅读槽 (.content-pager) 外部，复用既有节点防止重入重复插入，严格固定单行高度零漂移
    var anchor = (ul.parentNode && ul.parentNode.classList && ul.parentNode.classList.contains('content-pager')) ? ul.parentNode : ul;
    var host = anchor.parentNode;
    if (!host) return;
    var bar = host.querySelector(':scope > .theme-filter-bar');
    if (!bar) {
      bar = node('div', 'theme-filter-bar');
      bar.setAttribute('role', 'toolbar');
      bar.setAttribute('aria-label', feedLabel + '主题快筛');
      host.insertBefore(bar, anchor);
    } else {
      bar.replaceChildren();
    }

    themes.forEach(function (th) {
      var isAll = th.theme_id === 'all' || th.match_mode === 'all';
      var cnt = isAll ? sourceItems.length : sourceItems.filter(function (it) { return matchTheme(itemCorpus(it), th); }).length;
      var btn = node('button', 'theme-pill' + (th.theme_id === activeThemeId ? ' is-active' : ''));
      btn.type = 'button';
      btn.setAttribute('data-theme-id', th.theme_id);
      btn.setAttribute('aria-pressed', th.theme_id === activeThemeId ? 'true' : 'false');
      btn.appendChild(node('span', 'theme-pill-label', th.label));
      var badge = node('span', 'theme-pill-count', String(cnt));
      btn.appendChild(badge);
      btn.addEventListener('click', function () {
        var nextTheme = (activeThemeId === th.theme_id && !isAll) ? themes[0] : th;
        activeThemeId = nextTheme.theme_id;
        Array.prototype.forEach.call(bar.querySelectorAll('.theme-pill'), function (p) {
          var on = p.getAttribute('data-theme-id') === activeThemeId;
          p.classList.toggle('is-active', on);
          p.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        renderFiltered(nextTheme, true);
        btn.focus({ preventScroll: true });
      });
      bar.appendChild(btn);
    });
  });
})();
