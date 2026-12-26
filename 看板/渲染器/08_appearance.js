// 08_appearance.js —— v32 双世界皮肤控制器（暖石画廊纸面 / 曜石指挥舱）
// 在 10_theme / 15_chart / 17_spark / 20_share / 55_ring 之前执行，确保首次绘制即取到正确主题色阶。
// 遵循 76_navigation.js 的存储降级策略：file://、受限存储与单文件离线 iframe 均安全同步。
(function () {
  var STORAGE_KEY = 'dns.dashboard.theme.v1';
  var MEMORY_KEY = '__DNS_DASHBOARD_THEME_V1__';
  var dash = document.getElementById('dns-dash');
  if (!dash) return;

  function normalize(value) {
    return value === 'dark' ? 'dark' : 'light';
  }
  function loadTheme() {
    var saved = '';
    try { saved = window.localStorage.getItem(STORAGE_KEY) || ''; } catch (e) {}
    try { if (!saved && window.parent && window.parent[MEMORY_KEY]) saved = window.parent[MEMORY_KEY]; } catch (e) {}
    try { if (!saved && window[MEMORY_KEY]) saved = window[MEMORY_KEY]; } catch (e) {}
    return normalize(saved);
  }
  function saveTheme(theme) {
    try { window.localStorage.setItem(STORAGE_KEY, theme); } catch (e) {}
    try { window[MEMORY_KEY] = theme; } catch (e) {}
    try { if (window.parent && window.parent !== window) window.parent[MEMORY_KEY] = theme; } catch (e) {}
  }
  function syncParentShell(theme) {
    try {
      if (window.parent && window.parent !== window && window.parent.document && window.parent.document.documentElement) {
        var bg = theme === 'dark' ? '#08090B' : '#F4F2EC';
        window.parent.document.documentElement.style.background = bg;
        if (window.parent.document.body) window.parent.document.body.style.background = bg;
      }
    } catch (e) {}
  }
  function updateButton(theme) {
    var btn = document.getElementById('themeToggle');
    if (!btn) return;
    var isDark = theme === 'dark';
    btn.setAttribute('aria-pressed', String(isDark));
    btn.setAttribute('aria-label', isDark ? '切换亮色画廊主题' : '切换暗色指挥舱主题');
    btn.title = isDark ? '当前：暗色指挥舱 · 点击切换暖石画廊' : '当前：暖石画廊 · 点击切换暗色指挥舱';
    var label = btn.querySelector('.theme-toggle-label');
    if (label) label.textContent = isDark ? '亮色' : '暗色';
  }
  function applyTheme(theme, redraw) {
    var next = normalize(theme);
    document.documentElement.setAttribute('data-theme', next);
    dash.setAttribute('data-theme', next);
    updateButton(next);
    syncParentShell(next);
    if (redraw) {
      dash.dispatchEvent(new CustomEvent('dns:theme-change', { detail: { theme: next } }));
      if (typeof charts !== 'undefined' && typeof drawChart === 'function') {
        charts.forEach(function (el) {
          var p = el.closest('[data-copanel]');
          if ((!p || !p.hidden) && el.clientWidth > 0) drawChart(el, true);
        });
      }
      if (typeof shareEls !== 'undefined' && typeof drawShare === 'function') {
        shareEls.forEach(function (el) {
          var p = el.closest('[data-copanel]');
          if ((!p || !p.hidden) && el.clientWidth > 0) drawShare(el);
        });
      }
    }
  }

  var lastPrintPaper = null;
  function redrawPrintSensitiveWidgets() {
    if (typeof charts !== 'undefined' && typeof drawChart === 'function') {
      charts.forEach(function (el) {
        var p = el.closest('[data-copanel]');
        if ((!p || !p.hidden) && el.clientWidth > 0) drawChart(el, true);
      });
    }
    if (typeof shareEls !== 'undefined' && typeof drawShare === 'function') {
      shareEls.forEach(function (el) {
        var p = el.closest('[data-copanel]');
        if ((!p || !p.hidden) && el.clientWidth > 0) drawShare(el);
      });
    }
  }
  function syncPrintPaper(active, skipRedraw) {
    var next = !!active;
    window.__dnsPrintPaper = next;
    if (next) dash.setAttribute('data-print-paper', 'true');
    else dash.removeAttribute('data-print-paper');
    if (lastPrintPaper === next) return;
    lastPrintPaper = next;
    if (skipRedraw) return;
    // 使用独立打印事件，避免触发 09_craft 的主题切换提示胶囊。
    dash.dispatchEvent(new CustomEvent('dns:print-mode-change', { detail: { print: next } }));
    redrawPrintSensitiveWidgets();
  }
  function detectPrintMedia() {
    try {
      return !!(window.matchMedia && window.matchMedia('print').matches);
    } catch (e) {
      return false;
    }
  }

  var current = loadTheme();
  applyTheme(current, false);
  syncPrintPaper(detectPrintMedia(), true);

  try {
    var printMql = window.matchMedia && window.matchMedia('print');
    if (printMql) {
      var onPrintMql = function (ev) {
        syncPrintPaper(!!(ev ? ev.matches : printMql.matches), false);
      };
      if (typeof printMql.addEventListener === 'function') printMql.addEventListener('change', onPrintMql);
      else if (typeof printMql.addListener === 'function') printMql.addListener(onPrintMql);
    }
  } catch (e) {}
  window.addEventListener('beforeprint', function () {
    syncPrintPaper(true, false);
  });
  window.addEventListener('afterprint', function () {
    syncPrintPaper(detectPrintMedia(), false);
  });

  function bindToggle() {
    var btn = document.getElementById('themeToggle');
    if (!btn || btn.dataset.themeBound) return;
    btn.dataset.themeBound = 'true';
    updateButton(current);
    btn.addEventListener('click', function () {
      current = current === 'dark' ? 'light' : 'dark';
      saveTheme(current);
      applyTheme(current, true);
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindToggle, { once: true });
  else bindToggle();
})();
