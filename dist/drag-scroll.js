// Continuous, frame-rate-independent vertical scrolling during an internal card drag.
const CardDragScroll = (() => {
  const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
  function velocity(y, top, bottom) {
    if (!Number.isFinite(y) || bottom <= top) return 0;
    const band = Math.min(108, (bottom - top) * 0.29);
    const strength =
      y < top + band
        ? -clamp((top + band - y) / band, 0, 1)
        : y > bottom - band
          ? clamp((y - bottom + band) / band, 0, 1)
          : 0;
    return Math.sign(strength) * 1600 * Math.pow(Math.abs(strength), 1.35);
  }
  function create({ active, edges, scroll, highlight, raf = requestAnimationFrame, caf = cancelAnimationFrame }) {
    let point = null,
      frame = 0,
      last = 0,
      carry = 0;
    function stop() {
      if (frame) caf(frame);
      frame = 0;
      point = null;
      last = 0;
      carry = 0;
    }
    function tick(now) {
      frame = 0;
      if (!point || !active()) {
        stop();
        return;
      }
      const [top, bottom] = edges(),
        speed = velocity(point.y, top, bottom);
      if (!speed) {
        last = 0;
        carry = 0;
        return;
      }
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
      last = now;
      const amount = carry + speed * dt,
        pixels = Math.trunc(amount);
      carry = amount - pixels;
      if (pixels) {
        scroll(pixels);
        highlight(point.x, point.y);
      }
      frame = raf(tick);
    }
    function update(x, y) {
      if (!active() || !Number.isFinite(x) || !Number.isFinite(y)) {
        stop();
        return;
      }
      point = { x, y };
      if (!frame) frame = raf(tick);
    }
    return { update, stop };
  }
  return { velocity, create };
})();
