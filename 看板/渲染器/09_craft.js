// 09_craft.js —— v32 Rauno 精密刻度标尺 + 顶栏进度发丝 + Emil 轻柔反馈胶囊
// 全部为纯前端交互细节，不改动任何数据载荷、模块结构或 DOM 身份。
(function () {
  var dash = document.getElementById('dns-dash');
  if (!dash) return;

  function initCraft() {
    if (dash.dataset.craftReady) return;
    dash.dataset.craftReady = 'true';

    // 1. Rauno Craft 精密刻度标尺（|||‖|||）注入左侧目录头
    var railHead = dash.querySelector('.rail-head');
    var ticks = [];
    if (railHead && !railHead.querySelector('.rail-gauge')) {
      var gauge = document.createElement('div');
      gauge.className = 'rail-gauge';
      gauge.setAttribute('aria-hidden', 'true');
      var count = 17;
      for (var i = 0; i < count; i++) {
        var t = document.createElement('span');
        t.className = 'rail-tick' + (i % 4 === 0 ? ' major' : '');
        gauge.appendChild(t);
        ticks.push(t);
      }
      railHead.appendChild(gauge);
    }

    // 2. 顶栏 2px 进度发丝 + 左侧刻度指针同步滚动进度（GPU transform，零回流）
    var progressBar = dash.querySelector('.mast-progress-bar');
    var rafId = 0;
    function updateScrollTelemetry() {
      rafId = 0;
      var doc = document.documentElement;
      var maxScroll = Math.max(1, doc.scrollHeight - window.innerHeight);
      var ratio = Math.max(0, Math.min(1, window.scrollY / maxScroll));
      if (progressBar) {
        progressBar.style.transform = 'scaleX(' + ratio.toFixed(4) + ')';
      }
      if (ticks.length) {
        var idx = Math.round(ratio * (ticks.length - 1));
        for (var j = 0; j < ticks.length; j++) {
          var d = Math.abs(j - idx);
          ticks[j].classList.toggle('active', d === 0);
          ticks[j].classList.toggle('near', d === 1);
        }
      }
    }
    function queueScroll() {
      if (!rafId) rafId = window.requestAnimationFrame(updateScrollTelemetry);
    }
    window.addEventListener('scroll', queueScroll, { passive: true });
    window.addEventListener('resize', queueScroll, { passive: true });
    updateScrollTelemetry();

    // 3. Emil Sonner 风格轻柔操作反馈胶囊（不抢焦点、不阻断点击、尊重 reduced-motion）
    var toast = document.createElement('div');
    toast.className = 'craft-toast';
    toast.setAttribute('aria-live', 'polite');
    toast.setAttribute('aria-atomic', 'true');
    dash.appendChild(toast);
    var toastTimer = 0;
    function showToast(msg) {
      if (!msg) return;
      toast.textContent = msg;
      toast.classList.add('show');
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = setTimeout(function () {
        toast.classList.remove('show');
      }, 1750);
    }

    dash.addEventListener('dns:theme-change', function (ev) {
      var dark = ev && ev.detail && ev.detail.theme === 'dark';
      showToast(dark ? '已切换至暗色指挥舱' : '已切换至暖石画廊');
    });
    dash.addEventListener('dns:studio-toast', function (ev) {
      if (ev && ev.detail && ev.detail.message) showToast(ev.detail.message);
    });

    var pctl = dash.querySelector('.pctl');
    if (pctl) {
      pctl.addEventListener('click', function (ev) {
        var btn = ev.target && ev.target.closest ? ev.target.closest('button') : null;
        if (!btn) return;
        var label = (btn.textContent || '').trim();
        if (label) showToast('趋势显示窗口：' + (label === '默认' ? '指标默认周期' : label));
      });
    }

    var readingBtn = document.getElementById('readingSize');
    if (readingBtn) {
      readingBtn.addEventListener('click', function () {
        window.requestAnimationFrame(function () {
          var on = dash.classList.contains('large-reading');
          showToast(on ? '已开启放大阅读字号' : '已恢复标准阅读字号');
        });
      });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initCraft, { once: true });
  else initCraft();
})();
