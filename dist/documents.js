// V8: a single, physical A4 layout for preview, browser print, PDF and Word.
const DocumentLayout = (() => {
  const W = 210,
    H = 297,
    M = 8,
    G = 6;
  function plan(rows, { duplex = false, perDocument = false, dx = 0, dy = 0 } = {}) {
    const clean = rows
      .filter((r) => r[0] || r[1])
      .map((r) => [
        r[0],
        r[1],
        Math.max(10, Math.min(91, Number(r[2]) || 85.6)),
        Math.max(10, Math.min(62, Number(r[3]) || 54)),
        !!r[4],
        !!r[5],
      ]);
    const dims = (r, f) => (r[f + 4] ? [r[3], r[2]] : [r[2], r[3]]);
    // One A4 page per non-empty document row; missing faces aren't printed.
    if (perDocument)
      return clean.map((r, i) => {
        const items = [],
          missing = [],
          rowH = Math.max(...[0, 1].filter((f) => r[f]).map((f) => dims(r, f)[1]));
        for (const f of [0, 1]) {
          const [w, h] = dims(r, r[f] ? f : 1 - f),
            slot = { x: f === 0 ? W - M - w : M, y: M + (rowH - h) / 2, w, h, face: f };
          if (r[f]) items.push({ img: r[f], ...slot });
          else missing.push(slot);
        }
        return { sheet: i + 1, side: 'one', items, missing };
      });
    // Allocate the same physical slot on both sides, even when a face is absent.
    // Duplex fills the right column top-to-bottom, then the left column.
    const sheets = [];
    let current = [],
      col = [],
      total = 0,
      column = 0;
    const available = H - 2 * M,
      minGap = 1,
      maxRows = 5;
    function flushColumn() {
      const gap = col.length > 1 ? Math.min(G, (available - total) / (col.length - 1)) : 0;
      let y = M;
      for (const { row, h } of col) {
        current.push({ row, y, h, column });
        y += h + gap;
      }
      col = [];
      total = 0;
      if (duplex && column === 0) column = 1;
      else {
        sheets.push(current);
        current = [];
        column = 0;
      }
    }
    for (const r of clean) {
      const h = Math.max(...[0, 1].filter((f) => r[f]).map((f) => dims(r, f)[1]));
      // Compact the gaps only as necessary to fit a fifth standard row.
      // Never shrink physical sizes or overlap the next row.
      if (col.length && (col.length >= maxRows || total + h + col.length * minGap > available)) flushColumn();
      col.push({ row: r, h });
      total += h;
    }
    if (col.length) flushColumn();
    if (current.length) sheets.push(current);
    const pages = [],
      hasFront = clean.some((r) => r[0]),
      hasBack = clean.some((r) => r[1]);
    for (let i = 0; i < sheets.length; i++) {
      const make = (side, label) => {
        const items = [],
          missing = [];
        for (const { row: r, y, h: rowH, column } of sheets[i])
          for (const f of duplex ? [side] : [0, 1]) {
            const [w, h] = dims(r, r[f] ? f : 1 - f),
              right = duplex ? (column === 0) !== Boolean(side) : f === 0;
            const x = right ? W - M - w : M;
            const slot = {
              x: x + (duplex && side ? dx : 0),
              y: y + (rowH - h) / 2 + (duplex && side ? dy : 0),
              w,
              h,
              face: f,
            };
            if (r[f]) items.push({ img: r[f], ...slot });
            else missing.push(slot);
          }
        return { sheet: i + 1, side: label, items, missing };
      };
      if (!duplex) {
        pages.push(make(0, 'one'));
        continue;
      }
      const front = make(0, 'front'),
        back = make(1, 'back');
      if (!hasFront || !hasBack) {
        const only = hasFront ? front : back;
        if (only.items.length) pages.push(only);
        continue;
      }
      pages.push(front);
      // Only keep a completely blank back if a following physical sheet needs it.
      if (back.items.length || i < sheets.length - 1) pages.push(back);
    }
    return pages;
  }
  return { plan, W, H };
})();

// Compare the actual cropped image, not only the file name, OCR number, or
// source-photo hash. Strict thresholds deliberately favor keeping ambiguity.
const CardDuplicates = (() => {
  const cache = new WeakMap(),
    W = 64,
    H = 40;
  async function features(c) {
    const src = c.base || c.img,
      hit = cache.get(c);
    if (hit?.src === src) return hit;
    const im = new Image();
    im.src = src;
    await im.decode();
    const samples = [];
    // Normalize landscape and consider rotation by 180 degrees as well.
    for (const turn of im.width >= im.height ? [0, 2] : [1, 3]) {
      const can = document.createElement('canvas');
      can.width = W;
      can.height = H;
      const g = can.getContext('2d', { willReadFrequently: true });
      g.translate(W / 2, H / 2);
      g.rotate((turn * Math.PI) / 2);
      const w = turn % 2 ? H : W,
        h = turn % 2 ? W : H;
      g.drawImage(im, -w / 2, -h / 2, w, h);
      const px = g.getImageData(0, 0, W, H).data,
        a = new Float32Array(W * H),
        color = new Float32Array(W * H * 2);
      for (let i = 0; i < a.length; i++) {
        a[i] = (px[i * 4] + 2 * px[i * 4 + 1] + px[i * 4 + 2]) / 4;
        color[i * 2] = px[i * 4] - px[i * 4 + 1];
        color[i * 2 + 1] = px[i * 4 + 2] - px[i * 4 + 1];
      }
      samples.push({ a, color });
    }
    const out = { src, samples };
    cache.set(c, out);
    return out;
  }
  function score(A, B) {
    const { a, color } = A,
      b = B.a,
      otherColor = B.color;
    let best = false;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        let n = 0,
          x = 0,
          y = 0,
          xx = 0,
          yy = 0,
          xy = 0,
          d = 0,
          chroma = 0;
        const tiles = Array.from({ length: 16 }, () => [0, 0]);
        for (let j = 2; j < H - 2; j++)
          for (let i = 2; i < W - 2; i++) {
            const k = j * W + i,
              l = (j + dy) * W + i + dx,
              p = a[k],
              q = b[l];
            n++;
            x += p;
            y += q;
            xx += p * p;
            yy += q * q;
            xy += p * q;
            d += Math.abs(p - q);
            chroma += Math.abs(color[k * 2] - otherColor[l * 2]) + Math.abs(color[k * 2 + 1] - otherColor[l * 2 + 1]);
            const t = tiles[Math.floor((j * 4) / H) * 4 + Math.floor((i * 4) / W)];
            t[0] += Math.abs(p - q);
            t[1]++;
          }
        const vx = xx - (x * x) / n,
          vy = yy - (y * y) / n,
          corr = (xy - (x * y) / n) / Math.sqrt(vx * vy || 1);
        // Uniform patches are not evidence. High structure and low pixel error.
        if (
          vx / n > 150 &&
          vy / n > 150 &&
          corr > 0.982 &&
          d / n < 7.5 &&
          chroma / n < 10 &&
          tiles.every(([d, n]) => !n || d / n < 15)
        )
          best = true;
      }
    return best;
  }
  async function same(a, b) {
    if (a === b) return true;
    if (a.kind && b.kind && a.kind !== 'other' && b.kind !== 'other' && a.kind !== b.kind) return false;
    if (a.side && b.side && a.side !== b.side) return false;
    const aIds = (a.ids || []).filter((id) => id.length >= 9),
      bIds = (b.ids || []).filter((id) => id.length >= 9);
    if (aIds.length && bIds.length && !aIds.some((id) => bIds.includes(id))) return false;
    if ((a.base || a.img) === (b.base || b.img)) return true;
    try {
      const A = await features(a),
        B = await features(b);
      return A.samples.some((x) => B.samples.some((y) => score(x, y)));
    } catch {
      return false;
    }
  }
  async function filter(cards, existing = []) {
    const unique = [],
      duplicates = [];
    for (const c of cards) {
      let match = false;
      for (const other of [...existing, ...unique]) {
        if (await same(c, other)) {
          match = true;
          break;
        }
      }
      (match ? duplicates : unique).push(c);
    }
    return { unique, duplicates };
  }
  return { same, filter };
})();
