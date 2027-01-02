// V6: bounded producer/consumer pipeline. Crop in input order while OCR
// workers read previous cards. Results retain original input order for pairing.
function recommendedLanes(count, read = true, device = globalThis.navigator || {}) {
  if (!read) return 1;
  const cores = Math.max(1, Number(device.hardwareConcurrency) || 2),
    memory = Number(device.deviceMemory) || 0,
    capacity = Math.max(2, count);
  const mobile = device.userAgentData?.mobile ?? /Android|iPhone|iPad|Mobile/i.test(device.userAgent || '');
  if (cores <= 2 || (memory && memory < 3)) return 1;
  if (mobile) return Math.min(capacity, memory && memory < 4 ? 1 : 2);
  return Math.min(capacity, cores >= 12 && memory >= 8 ? 4 : cores >= 6 && (memory === 0 || memory >= 4) ? 3 : 2);
}
const yieldLocal = () => new Promise((resolve) => setTimeout(resolve, 0));
async function runLocalBatch(
  inputs,
  scan,
  {
    read = true,
    sharpen = true,
    enhancement = 1,
    lanes = recommendedLanes(inputs.length, read),
    onProgress = () => {},
    keepPrimary = true,
  } = {},
) {
  const started = performance.now(),
    results = new Array(inputs.length),
    queue = [],
    waiters = [],
    retry = [];
  let done = false,
    scanned = 0,
    detected = 0,
    processed = 0,
    failed = 0,
    errors = 0;
  lanes = Math.max(1, Math.min(lanes, Math.max(2, inputs.length), 4));
  const laneList = Array.from({ length: lanes }, (_, i) =>
    i === 0 && keepPrimary ? defaultOCR : { eng: null, ara: null },
  );
  const report = () =>
    onProgress({
      scanned,
      detected,
      processed,
      failed,
      errors,
      total: inputs.length,
      lanes,
      elapsed: performance.now() - started,
    });
  const push = (job) => {
    if (waiters.length) waiters.shift()(job);
    else queue.push(job);
  };
  const take = () =>
    queue.length ? Promise.resolve(queue.shift()) : done ? Promise.resolve(null) : new Promise((r) => waiters.push(r));
  // Warm the first model while files begin to decode; other lanes initialize only on demand.
  if (read) getOCR(laneList[0], 'eng').catch(() => {});
  const consume = async (lane) => {
    for (;;) {
      const card = await take();
      if (!card) break;
      const original = {
        img: card.img,
        rot: card.rot,
        side: card.side,
        kind: card.kind,
        review: card.review,
        ids: card.ids,
        runs: card.runs,
      };
      try {
        await processCard(card, lane, read);
        if (sharpen) await enhanced(card, true, enhancement);
      } catch (e) {
        Object.assign(card, original, { base: undefined, enhance: false });
        retry.push(card);
      } finally {
        processed++;
        report();
        await yieldLocal();
      }
    }
  };
  const consumers = laneList.map(consume);
  try {
    // OpenCV remains on the main thread (no concurrent mutation of its WASM heap).
    // OCR takes place in independent workers and overlaps the next scan.
    for (let i = 0; i < inputs.length; i++) {
      try {
        const cards = await scan(inputs[i], i);
        results[i] = cards;
        detected += cards.length;
        for (const card of cards) push(card);
      } catch (e) {
        failed++;
        results[i] = [];
      } finally {
        scanned++;
        report();
        await yieldLocal();
      }
    }
  } finally {
    done = true;
    while (waiters.length) waiters.shift()(null);
  }
  await Promise.all(consumers);
  // Free auxiliary models before retry; resource-constrained devices can recover
  // serially without dropping a scan or silently selecting a weaker algorithm.
  await Promise.all(laneList.filter((x) => x !== defaultOCR).map(closeOCR));
  if (retry.length) {
    await closeOCR(laneList[0]);
    for (const card of retry) {
      try {
        await processCard(card, laneList[0], read);
        if (sharpen) await enhanced(card, true, enhancement);
      } catch (e) {
        card.review = true;
        errors++;
      }
      report();
      await yieldLocal();
    }
  }
  if (!keepPrimary) await closeOCR(laneList[0]);
  return { cards: results.flat(), failed, errors, elapsed: performance.now() - started, lanes };
}
