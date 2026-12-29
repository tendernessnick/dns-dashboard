/* 可选的单次按下反馈。指针和准星完全由 CSS 原生渲染，无移动监听。 */
(() => {
  'use strict';
  const root = document.documentElement;
  if (!document.getElementById('dns-dash') || !Element.prototype.animate ||
      root.hasAttribute('data-dns-echo-ready')) return;
  root.setAttribute('data-dns-echo-ready', '');
  const motion = matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference) and (forced-colors: none)');
  let previous;
  document.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !event.isPrimary || event.pointerType !== 'mouse' ||
        !motion.matches || root.dataset.dnsCursor === 'system' ||
        !(event.target instanceof Element) ||
        getComputedStyle(event.target).getPropertyValue('--dns-cur-hit').trim() !== '1') return;

    previous?.cancel();
    const echo = document.createElement('span');
    echo.className = 'dns-cursor-echo';
    echo.setAttribute('aria-hidden', 'true');
    echo.style.left = event.clientX + 'px';
    echo.style.top = event.clientY + 'px';
    document.body.appendChild(echo);
    const animation = echo.animate([
      { transform: 'scale(.34)', opacity: .9 },
      { transform: 'scale(.79)', opacity: .52, offset: .49 },
      { transform: 'scale(1.09)', opacity: 0 }
    ], { duration: 235, easing: 'cubic-bezier(.22,.61,.36,1)', fill: 'forwards' });
    previous = animation;
    animation.oncancel = animation.onfinish = () => {
      echo.remove();
      if (previous === animation) previous = undefined;
    };
  }, { capture: true, passive: true });
})();
