// Click-to-load live sim: <div class="sim-embed" data-src="..."> swaps its poster for an iframe.
document.querySelectorAll('.sim-embed').forEach((box) => {
  const start = box.querySelector('.sim-start');
  start?.addEventListener('click', () => {
    const f = document.createElement('iframe');
    f.src = box.dataset.src;
    f.title = 'Live SO-101 crawler sim';
    f.allow = 'fullscreen';
    start.replaceWith(f);
    f.addEventListener('load', () => f.focus());
  });
});
