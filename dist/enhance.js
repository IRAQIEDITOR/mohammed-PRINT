// تحسين الصورة. / Reversible enhancement; always starts from card.base, the unenhanced crop.
// Method 1 (clarify): contrast and sharpness, keeps the colours.
// Method 2 (clarifyClassic): evens out the lighting and whitens the paper.

// Adaptive, reversible tonal correction, without inventing writing or details.
function clarify(canvas) {
  const W = canvas.width,
    H = canvas.height,
    ctx = canvas.getContext('2d'),
    im = ctx.getImageData(0, 0, W, H),
    d = im.data,
    N = W * H,
    S = W + 1;
  const hist = new Uint32Array(256),
    L = new Uint8Array(N),
    I = new Uint32Array(S * (H + 1));
  for (let y = 0; y < H; y++) {
    let row = 0;
    for (let x = 0; x < W; x++) {
      const j = y * W + x,
        k = j * 4,
        v = (d[k] + 2 * d[k + 1] + d[k + 2]) >> 2;
      L[j] = v;
      hist[v]++;
      row += v;
      I[(y + 1) * S + x + 1] = row + I[y * S + x + 1];
    }
  }
  function percentile(q) {
    let n = 0;
    for (let i = 0; i <= 255; i++) {
      n += hist[i];
      if (n >= N * q) return i;
    }
    return 255;
  }
  const low = percentile(0.035),
    high = percentile(0.965);
  if (high - low < 25) return canvas; // No synthetic contrast in almost uniform regions.
  // Open compressed midtones, preserve bright paper and avoid blowing out ink.
  const black = Math.min(132, low),
    white = Math.max(black + 60, high);
  const darkTarget = Math.min(black, 24 + black * 0.2),
    brightTarget = Math.min(250, Math.max(white, 244));
  const strength = Math.max(0.25, Math.min(0.92, (low - 12) / 100 + (150 - (high - low)) * 0.002));
  const curve = (y) =>
    y <= black
      ? (y * darkTarget) / Math.max(1, black)
      : y <= white
        ? darkTarget + ((brightTarget - darkTarget) * (y - black)) / (white - black)
        : brightTarget + ((255 - brightTarget) * (y - white)) / Math.max(1, 255 - white);
  const r = Math.max(1, Math.min(3, Math.round(W / 700)));
  function mean(x, y) {
    let l = Math.max(0, x - r),
      t = Math.max(0, y - r),
      u = Math.min(W, x + r + 1),
      b = Math.min(H, y + r + 1);
    return (I[b * S + u] - I[b * S + l] - I[t * S + u] + I[t * S + l]) / ((u - l) * (b - t));
  }
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const j = y * W + x,
        k = j * 4,
        v = L[j];
      let delta = v - mean(x, y);
      const sharpen = Math.sign(delta) * Math.min(9, Math.max(0, Math.abs(delta) - 2) * 0.38);
      const target = Math.max(0, Math.min(255, v + (curve(v) - v) * strength + sharpen));
      // Preserve colour relationships instead of whitening the entire card or
      // clipping individual channels, especially stamps and coloured writing.
      const sat = 1 + Math.min(0.16, strength * 0.16);
      const c0 = d[k] - v,
        c1 = d[k + 1] - v,
        c2 = d[k + 2] - v;
      const min = Math.min(c0, c1, c2),
        max = Math.max(c0, c1, c2);
      const chroma = Math.min(sat, min < 0 ? target / -min : sat, max > 0 ? (255 - target) / max : sat);
      d[k] = target + c0 * chroma;
      d[k + 1] = target + c1 * chroma;
      d[k + 2] = target + c2 * chroma;
    }
  ctx.putImageData(im, 0, 0);
  return canvas;
}

function clarifyClassic(canvas) {
  const W = canvas.width,
    H = canvas.height,
    ctx = canvas.getContext('2d'),
    im = ctx.getImageData(0, 0, W, H),
    d = im.data,
    S = W + 1,
    I = new Uint32Array(S * (H + 1));
  // Estimate illumination from locally bright paper; normalize without changing content.
  let hist = new Uint32Array(256),
    gw = 8,
    gh = 5,
    tiles = [],
    ch = [],
    br = [];
  for (let ty = 0; ty < gh; ty++)
    for (let tx = 0; tx < gw; tx++) {
      let l = Math.floor((tx * W) / gw),
        r = Math.floor(((tx + 1) * W) / gw),
        t = Math.floor((ty * H) / gh),
        b = Math.floor(((ty + 1) * H) / gh),
        h = new Uint32Array(256),
        n = 0;
      for (let y = t; y < b; y += 2)
        for (let x = l; x < r; x += 2) {
          let k = 4 * (y * W + x),
            Y = (d[k] + 2 * d[k + 1] + d[k + 2]) >> 2;
          h[Y]++;
          n++;
        }
      let m = 255,
        c = 0;
      while (m > 0 && (c += h[m]) < n * 0.2) m--;
      tiles.push(m);
    }
  for (let y = 0; y < H; y += 5)
    for (let x = 0; x < W; x += 5) {
      let k = 4 * (y * W + x),
        Y = (d[k] + 2 * d[k + 1] + d[k + 2]) / 4;
      if (Y > 170 && Math.max(d[k], d[k + 1], d[k + 2]) - Math.min(d[k], d[k + 1], d[k + 2]) < 85) {
        ch.push(d[k + 2] - d[k]);
        br.push(d[k + 1] - d[k]);
      }
    }
  ch.sort((a, b) => a - b);
  br.sort((a, b) => a - b);
  let cast = ch.length ? Math.max(0, Math.min(34, ch[ch.length >> 1] - 13)) : 0,
    green = br.length ? Math.max(0, Math.min(17, br[br.length >> 1] - 5)) : 0;
  let median = tiles.slice().sort((a, b) => a - b)[20];
  if (median > 90) {
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        let X = Math.max(0, Math.min(gw - 1, (x * gw) / W - 0.5)),
          Y = Math.max(0, Math.min(gh - 1, (y * gh) / H - 0.5)),
          i = Math.floor(X),
          j = Math.floor(Y),
          fx = X - i,
          fy = Y - j;
        let a = tiles[j * gw + i],
          b = tiles[j * gw + Math.min(gw - 1, i + 1)],
          c = tiles[Math.min(gh - 1, j + 1) * gw + i],
          e = tiles[Math.min(gh - 1, j + 1) * gw + Math.min(gw - 1, i + 1)];
        let paper = Math.max(100, (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + e * fx) * fy),
          gain = Math.max(0.96, Math.min(1.4, 225 / paper)),
          k = 4 * (y * W + x),
          Y0 = (d[k] + 2 * d[k + 1] + d[k + 2]) / 4,
          weight = Math.min(1, Y0 / 145);
        d[k] = d[k] * gain + cast * 0.53 * weight;
        d[k + 1] = d[k + 1] * gain - green * 0.12 * weight;
        d[k + 2] = d[k + 2] * gain - cast * 0.47 * weight;
      }
  }
  for (let y = 0; y < H; y++) {
    let row = 0;
    for (let x = 0; x < W; x++) {
      let n = (y * W + x) * 4,
        v = (d[n] + d[n + 1] * 2 + d[n + 2]) >> 2;
      hist[v]++;
      row += v;
      I[(y + 1) * S + x + 1] = row + I[y * S + x + 1];
    }
  }
  function mean(x, y, r) {
    let l = Math.max(0, x - r),
      t = Math.max(0, y - r),
      u = Math.min(W, x + r + 1),
      b = Math.min(H, y + r + 1);
    return (I[b * S + u] - I[b * S + l] - I[t * S + u] + I[t * S + l]) / ((u - l) * (b - t));
  }
  let white = 255,
    total = 0;
  while (white > 0 && total < W * H * 0.06) total += hist[white--];
  let high = Math.max(0, Math.min(19, 238 - white)),
    r = Math.max(1, Math.round(W / 530)),
    wide = Math.round(W * 0.065);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let i = (y * W + x) * 4,
        Y = (d[i] + d[i + 1] * 2 + d[i + 2]) / 4,
        M = mean(x, y, wide),
        detail = Y - mean(x, y, r);
      let light = Math.min(16, Math.max(0, white - 28 - M) * 0.32),
        contrast = (Y - M) * 0.18 + Math.max(-12, Math.min(12, detail * 0.76));
      let shift = (high + light) * Math.min(1, Y / 170) + contrast;
      for (let j = 0; j < 3; j++) d[i + j] += shift;
    }
  ctx.putImageData(im, 0, 0);
  return canvas;
}

// Method 1 is V8.1. Method 2 is the unchanged V7 enhancement.
async function enhanced(c, on, method = c.enhanceMode || 1) {
  if (!c.base) c.base = c.img;
  c.img = on ? (method === 2 ? clarifyClassic : clarify)(await source(c.base)).toDataURL('image/jpeg', 0.97) : c.base;
  c.enhance = on;
  c.enhanceMode = method;
}
