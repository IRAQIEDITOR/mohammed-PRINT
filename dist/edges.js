// Secondary detector for neutral, blue and warm cards on textured or unevenly lit backgrounds.
// No OCR or network calls: geometry is evaluated on a bounded-size copy.
function rescueEdges(canvas) {
  const k = Math.min(1, 700 / Math.max(canvas.width, canvas.height)),
    c = surface(canvas.width * k, canvas.height * k),
    w = c.width,
    h = c.height,
    n = w * h;
  if (Math.min(w, h) < 140) return null;
  const ctx = c.getContext('2d');
  ctx.drawImage(canvas, 0, 0, w, h);
  const rgba = ctx.getImageData(0, 0, w, h).data,
    L = new Float32Array(n),
    B = new Float32Array(n),
    S = new Float32Array(n),
    T = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const j = i * 4,
      r = rgba[j],
      g = rgba[j + 1],
      b = rgba[j + 2];
    L[i] = (r + 2 * g + b) / 4;
    B[i] = b - r;
    S[i] = Math.max(r, g, b) - Math.min(r, g, b);
  }
  const stride = w + 1,
    I = new Float64Array(stride * (h + 1));
  for (let y = 1; y < h; y++) {
    let row = 0;
    for (let x = 1; x < w; x++) {
      const i = y * w + x;
      row += x < w - 1 && y < h - 1 ? (Math.abs(L[i - 1] - L[i + 1]) + Math.abs(L[i - w] - L[i + w])) * 0.5 : 0;
      I[(y + 1) * stride + x + 1] = I[y * stride + x + 1] + row;
    }
  }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const l = Math.max(0, x - 4),
        r = Math.min(w, x + 5),
        t = Math.max(0, y - 4),
        b = Math.min(h, y + 5);
      T[y * w + x] =
        (I[b * stride + r] - I[b * stride + l] - I[t * stride + r] + I[t * stride + l]) / ((r - l) * (b - t));
    }
  const mat = new cv.Mat(h, w, cv.CV_8U),
    open = cv.Mat.ones(3, 3, cv.CV_8U),
    close = cv.Mat.ones(13, 13, cv.CV_8U);
  const candidates = [],
    seen = new Set();
  function ordered(p) {
    const x = p.reduce((s, q) => s + q[0] / 4, 0),
      y = p.reduce((s, q) => s + q[1] / 4, 0);
    p.sort((a, b) => Math.atan2(a[1] - y, a[0] - x) - Math.atan2(b[1] - y, b[0] - x));
    let j = p.map((t) => t[0] + t[1]);
    p.push(...p.splice(0, j.indexOf(Math.min(...j))));
    return p;
  }
  const sample = (x, y) => {
    x = Math.round(x);
    y = Math.round(y);
    return x >= 0 && x < w && y >= 0 && y < h ? y * w + x : -1;
  };
  function rate(p) {
    p = ordered(p);
    const key = p
      .flat()
      .map((x) => Math.round(x / 7))
      .join(',');
    if (seen.has(key)) return;
    seen.add(key);
    const l = lengths(p),
      short = Math.min(...l),
      ratio = Math.max((l[0] + l[2]) / (l[1] + l[3]), (l[1] + l[3]) / (l[0] + l[2]));
    if (
      ratio < 1.19 ||
      ratio > 2.04 ||
      short < Math.min(w, h) * 0.16 ||
      p.some(([x, y]) => x < -3 || y < -3 || x > w + 2 || y > h + 2)
    )
      return;
    let area = Math.abs(p.reduce((s, [x, y], j) => s + x * p[(j + 1) % 4][1] - y * p[(j + 1) % 4][0], 0)) / 2 / n;
    if (area < 0.035 || area > 0.87) return;
    let angle = 0;
    for (let j = 0; j < 4; j++) {
      const a = p[j],
        b = p[(j + 1) % 4],
        z = p[(j + 2) % 4];
      angle += Math.abs((b[0] - a[0]) * (z[0] - b[0]) + (b[1] - a[1]) * (z[1] - b[1])) / (l[j] * l[(j + 1) % 4]);
    }
    if (angle > 1.1) return;
    // Find the real straight border near an approximate segmentation boundary.
    // Signed contrasts must persist along most of each edge; a random pattern or
    // the edge of a printed field will otherwise win a simple Canny score.
    const lines = [],
      scores = [];
    let clipped = 0;
    for (let j = 0; j < 4; j++) {
      const [x, y] = p[j],
        [u, v] = p[(j + 1) % 4];
      const boundary = (x < 5 && u < 5) || (y < 5 && v < 5) || (x > w - 6 && u > w - 6) || (y > h - 6 && v > h - 6);
      if (boundary) {
        if (++clipped > 1) return;
        const U = u - x,
          V = v - y;
        lines.push([V, -U, V * x - U * y]);
        scores.push(30);
        continue;
      }
      const nx = (v - y) / l[j],
        ny = -(u - x) / l[j],
        R = Math.min(27, Math.max(4, Math.round(short * 0.1))),
        d = Math.max(2, Math.round(short * 0.018)),
        N = 27,
        W = 2 * R + 1,
        profiles = [];
      for (let i = 0; i < N; i++) {
        const f = 0.09 + (0.82 * i) / (N - 1),
          X = x + (u - x) * f,
          Y = y + (v - y) * f,
          arr = [];
        for (let t = -R; t <= R; t++) {
          const a = sample(X + nx * (t - d), Y + ny * (t - d)),
            b = sample(X + nx * (t + d), Y + ny * (t + d));
          arr.push(a < 0 || b < 0 ? [0, 0, 0] : [L[a] - L[b], B[a] - B[b], T[b] - T[a]]);
        }
        profiles.push(arr);
      }
      let best = -Infinity,
        hit = null;
      for (let m = -R; m <= R; m += 2)
        for (let q = -R; q <= R; q += 2) {
          if (Math.abs(m - q) > l[j] * 0.08) continue;
          let dl = 0,
            db = 0,
            dt = 0,
            al = 0,
            ab = 0,
            good = 0;
          for (let i = 0; i < N; i++) {
            const f = 0.09 + (0.82 * i) / (N - 1),
              [a, b, c] = profiles[i][Math.round(m + (q - m) * f) + R];
            dl += a;
            db += b;
            dt += c;
            al += Math.abs(a);
            ab += Math.abs(b);
            if (Math.abs(a) + Math.abs(b) > 17 || c > 5) good++;
          }
          const consistency = (Math.abs(dl) + Math.abs(db)) / (al + ab + 1);
          const val =
            (Math.abs(dl) * 0.65 + Math.abs(db) * 1.0 + Math.max(0, dt) * 1.4) / N +
            good * 0.55 +
            consistency * 8 -
            (3 * (Math.abs(m) + Math.abs(q))) / R;
          if (val > best) {
            best = val;
            hit = [m, q, good, consistency];
          }
        }
      if (!hit || best < 18 || hit[2] < 12) return;
      const [m, q] = hit,
        ax = x + nx * m,
        ay = y + ny * m,
        U = u + nx * q - ax,
        V = v + ny * q - ay;
      lines.push([V, -U, V * ax - U * ay]);
      scores.push(best);
    }
    const q = lines.map(([A, B, C], j) => {
      const [E, F, G] = lines[(j + 3) % 4],
        d = A * F - E * B;
      return [(C * F - G * B) / d, (A * G - E * C) / d];
    });
    if (
      q.some(
        ([x, y], j) =>
          !Number.isFinite(x + y) ||
          x < -5 ||
          y < -5 ||
          x > w + 5 ||
          y > h + 5 ||
          Math.hypot(x - p[j][0], y - p[j][1]) > short * 0.2,
      )
    )
      return;
    const ql = lengths(q),
      r = Math.max((ql[0] + ql[2]) / (ql[1] + ql[3]), (ql[1] + ql[3]) / (ql[0] + ql[2]));
    if (r < 1.18 || r > 2.0) return;
    const opposite = Math.abs(Math.log(ql[0] / ql[2])) + Math.abs(Math.log(ql[1] / ql[3]));
    if (opposite > 0.5) return;
    let texture = 0,
      inside = 0;
    for (let a = 0.15; a < 0.9; a += 0.12)
      for (let b = 0.15; b < 0.9; b += 0.12) {
        const x = q[0][0] * (1 - a) * (1 - b) + q[1][0] * a * (1 - b) + q[2][0] * a * b + q[3][0] * (1 - a) * b,
          y = q[0][1] * (1 - a) * (1 - b) + q[1][1] * a * (1 - b) + q[2][1] * a * b + q[3][1] * (1 - a) * b,
          z = sample(x, y);
        if (z >= 0) {
          texture += T[z];
          inside++;
        }
      }
    const value =
      scores.reduce((a, b) => a + b, 0) / 4 +
      Math.min(...scores) * 0.65 -
      30 * Math.abs(r - 1.58) -
      18 * opposite -
      (texture / Math.max(1, inside)) * 0.9 +
      area * 9;
    if (value < 36) return;
    candidates.push({
      value,
      p: q.map(([x, y]) => [Math.max(0, Math.min(1, x / w)), Math.max(0, Math.min(1, y / h))]),
      min: Math.min(...scores),
      clipped,
    });
  }
  const masks = [];
  for (const l of [80, 100, 120, 140, 160, 180, 200, 220]) masks.push((i) => L[i] > l && T[i] < 19);
  for (const b of [-16, -8, 0, 6, 12, 20, 30]) masks.push((i) => B[i] > b && L[i] > 64 && T[i] < 17);
  for (const s of [15, 25, 40, 60]) masks.push((i) => S[i] < s && L[i] > 85 && T[i] < 16);
  for (const b of [12, 15, 18, 21, 24]) {
    masks.push((i) => B[i] > b && L[i] > 95);
    masks.push((i) => B[i] > b && L[i] > 120);
    masks.push((i) => (B[i] > b && L[i] > 90) || (L[i] > 165 && T[i] < 13));
  }
  for (const t of [6, 9, 12]) masks.push((i) => T[i] < t && L[i] > 70);
  try {
    for (const test of masks) {
      const px = mat.data;
      for (let i = 0; i < n; i++) px[i] = test(i) ? 255 : 0;
      cv.morphologyEx(mat, mat, cv.MORPH_OPEN, open);
      cv.morphologyEx(mat, mat, cv.MORPH_CLOSE, close);
      const contours = new cv.MatVector(),
        hier = new cv.Mat();
      try {
        cv.findContours(mat, contours, hier, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);
        for (let j = 0; j < contours.size(); j++) {
          const a = contours.get(j),
            hull = new cv.Mat(),
            poly = new cv.Mat();
          try {
            const area = cv.contourArea(a);
            if (area < n * 0.026 || area > n * 0.86) continue;
            cv.convexHull(a, hull);
            const r = cv.minAreaRect(hull),
              { width: rw, height: rh } = r.size,
              ang = (r.angle * Math.PI) / 180,
              co = Math.cos(ang),
              si = Math.sin(ang);
            if (area > rw * rh * 0.48)
              rate(
                [
                  [-1, -1],
                  [1, -1],
                  [1, 1],
                  [-1, 1],
                ].map(([x, y]) => [
                  r.center.x + (x * rw * co - y * rh * si) / 2,
                  r.center.y + (x * rw * si + y * rh * co) / 2,
                ]),
              );
            const bb = cv.boundingRect(hull);
            if (area > bb.width * bb.height * 0.35)
              rate([
                [bb.x, bb.y],
                [bb.x + bb.width - 1, bb.y],
                [bb.x + bb.width - 1, bb.y + bb.height - 1],
                [bb.x, bb.y + bb.height - 1],
              ]);
            const per = cv.arcLength(hull, true);
            for (const eps of [0.018, 0.03, 0.05]) {
              cv.approxPolyDP(hull, poly, eps * per, true);
              if (poly.rows === 4) {
                if (area > cv.contourArea(poly) * 0.55)
                  rate(Array.from({ length: 4 }, (_, i) => [poly.data32S[i * 2], poly.data32S[i * 2 + 1]]));
                break;
              }
            }
          } finally {
            [a, hull, poly].forEach((z) => z.delete());
          }
        }
      } finally {
        contours.delete();
        hier.delete();
      }
    }
  } finally {
    [mat, open, close].forEach((z) => z.delete());
  }
  if (!candidates.length) return null;
  candidates.sort((a, b) => b.value - a.value);
  const top = candidates[0],
    p = top.p;
  p.review = !!top.clipped || top.min < 29 || top.value < 49;
  return [p];
}
