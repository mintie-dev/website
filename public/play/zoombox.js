// In-page "full screen" for videos and the live sim: a dark overlay with the item enlarged.
// Click anywhere outside it (or press Esc) to return. Used instead of the browser's native
// fullscreen, which some browsers and in-app web views block.
(() => {
  if (window.__zoombox) return;  // guard against running twice
  window.__zoombox = true;
  const box = document.createElement('div');
  box.className = 'zoombox';
  box.hidden = true;
  box.innerHTML = '<div class="zoombox-item"></div><button class="zoombox-close" aria-label="Close">×</button>';
  document.body.appendChild(box);
  const slot = box.querySelector('.zoombox-item');
  let restore = null;

  function open(el, back) {
    slot.replaceChildren(el);
    restore = back;
    box.hidden = false;
    document.documentElement.style.overflow = 'hidden';
    if (el.tagName === 'IFRAME') el.addEventListener('load', () => el.focus(), { once: true });
  }
  function close() {
    if (box.hidden) return;
    box.hidden = true;
    document.documentElement.style.overflow = '';
    restore?.(slot.firstElementChild);
    slot.replaceChildren();
    restore = null;
  }
  box.addEventListener('click', (e) => { if (!slot.contains(e.target) || e.target === slot) close(); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });

  // videos: hide the native fullscreen button, add an expand button
  document.querySelectorAll('main video').forEach((v) => {
    v.setAttribute('controlsList', 'nofullscreen');
    v.disablePictureInPicture = true;
    const wrap = document.createElement('span');
    wrap.className = 'expandable';
    v.replaceWith(wrap);
    wrap.appendChild(v);
    const b = document.createElement('button');
    b.className = 'expand';
    b.setAttribute('aria-label', 'Enlarge video');
    b.textContent = '⤢';
    wrap.appendChild(b);
    b.addEventListener('click', () => {
      const t = v.currentTime;
      const big = v.cloneNode();
      big.removeAttribute('class');
      big.currentTime = t;
      v.pause();
      open(big, (el) => { v.currentTime = el.currentTime; if (!el.paused) v.play(); });
      big.play().catch(() => {});
    });
  });

  // live sim: the "full screen" link opens the sim in the overlay
  document.querySelectorAll('.sim-embed .sim-full').forEach((a) => {
    a.addEventListener('click', (e) => {
      e.preventDefault();
      const f = document.createElement('iframe');
      f.src = a.closest('.sim-embed').dataset.src;
      f.title = 'Live SO-101 crawler sim';
      open(f, null);
    });
  });
})();
