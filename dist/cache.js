// Registers sw.js and prepares offline use after the page is idle.
// Photos, recognised text and exports are never cached.
(() => {
  const note = document.getElementById('engineNote');
  const say = (text, ready = false) => {
    note.textContent = text;
    note.classList.toggle('ready', ready);
  };
  // The claude.ai preview frame blocks service workers and the camera.
  if (typeof window.claude?.use === 'function') {
    document.getElementById('cameraBtn').hidden = true;
    return say('نسخة تجريبية');
  }
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return say('');

  // Tesseract loads one of two cores; only keep the one this browser uses.
  const SIMD_TEST = new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11,
  ]);
  const simd = WebAssembly.validate(SIMD_TEST);
  const skip = simd ? 'tesseract-core-lstm.wasm.js' : 'tesseract-core-simd-lstm.wasm.js';

  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data?.type === 'OFFLINE_PROGRESS' && e.data.done < e.data.total)
      say(`تجهيز العمل بدون إنترنت ${e.data.done}/${e.data.total}`);
    if (e.data?.type === 'OFFLINE_RESULT')
      say(e.data.ready ? 'جاهز للعمل بدون إنترنت' : 'يحتاج إنترنت حالياً', e.data.ready);
  });
  navigator.serviceWorker
    .register('./sw.js', { scope: './', updateViaCache: 'none' })
    .then(() => navigator.serviceWorker.ready)
    .then((reg) => {
      const prepare = () => reg.active?.postMessage({ type: 'PREPARE_OFFLINE', skip });
      const idle = () =>
        'requestIdleCallback' in window ? requestIdleCallback(prepare, { timeout: 4000 }) : setTimeout(prepare, 1500);
      if (document.readyState === 'complete') idle();
      else window.addEventListener('load', idle, { once: true });
      navigator.storage?.persist?.().catch(() => {});
    })
    .catch(() => say(''));
})();
