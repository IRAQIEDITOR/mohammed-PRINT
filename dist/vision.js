// كشف حدود المستمسكات وقصها. / Card boundary detection and perspective crop (OpenCV, main thread).
//
// findCards() tries detectors in this order and stops at the first reliable answer:
//   1. multiCardContours  several separate cards in one photo
//   2. onTable            pale cards on a darker or coloured surface
//   3. lightSurface       cards on white paper or a light desk
//   4. findCardsLegacy    close-up, patterned cloth, rescueEdges (edges.js), then a general search
// Every quadrilateral is 4 corners in 0..1 of the photo, clockwise from top-left.
// quad.review = true means "ask the user to look at this crop".
//
// What the recurring numbers mean:
//   ratio 1.2 to 2.05   accepted long/short side; an ID-1 card is 85.6/54 = 1.585, the rest is perspective
//   area  .014 to .94   accepted share of the photo covered by the card
//   angle / skew        sum of corner cosines: 0 is a perfect rectangle, above about 1.1 is rejected
//   score / value       border contrast and straightness, minus penalties for ratio and skew
// The thresholds were tuned together on photos. Change one at a time and re-run the tests.

const waitCV = async () => {
  for (let i = 0; i < 300; i++) {
    if (window.cv?.Mat) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw Error('تعذر تحميل أداة القص');
};

const frame = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];

function surface(w, h) {
  let a = document.createElement('canvas');
  a.width = Math.round(w);
  a.height = Math.round(h);
  return a;
}

async function source(src) {
  let img = new Image();
  img.src = src;
  await img.decode();
  let s = Math.min(1, 2400 / Math.max(img.width, img.height)),
    c = surface(img.width * s, img.height * s);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c;
}

function findCardsLegacy(canvas, prepared = {}) {
  const near = closeup(canvas);
  if (near) return [near];
  const patterned = patternedSurface(canvas);
  if (patterned) return patterned;
  const onDesk = 'desk' in prepared ? prepared.desk : onTable(canvas);
  if (onDesk) return onDesk.map((p) => tuneBorders(canvas, p));
  const light = 'light' in prepared ? prepared.light : lightSurface(canvas);
  if (light) return light.map((p) => tuneBorders(canvas, p));
  const rescued = typeof rescueEdges === 'function' ? rescueEdges(canvas) : null;
  // A weak landscape proposal can be a paper holding multiple cards; preserve
  // the original multi-card fallback before accepting it as a single card.
  if (rescued && (!rescued[0].review || canvas.width < canvas.height)) return rescued;
  const k = Math.min(
      1350 / Math.max(canvas.width, canvas.height),
      Math.max(1, 650 / Math.max(canvas.width, canvas.height)),
    ),
    a = surface(canvas.width * k, canvas.height * k);
  a.getContext('2d').drawImage(canvas, 0, 0, a.width, a.height);
  const mat = cv.imread(a),
    g = new cv.Mat(),
    m = new cv.Mat(),
    kernel = cv.Mat.ones(5, 5, cv.CV_8U),
    out = [],
    W = a.width,
    H = a.height;
  try {
    cv.cvtColor(mat, g, cv.COLOR_RGBA2GRAY);
    cv.GaussianBlur(g, g, new cv.Size(5, 5), 0);
    const gray = g.data;
    function rate(p, area) {
      let l = lengths(p),
        ratio = (l[0] + l[2]) / (l[1] + l[3]);
      ratio = Math.max(ratio, 1 / ratio);
      if (ratio < 1.2 || ratio > 2.05 || Math.min(...l) < 36) return;
      let strength = [],
        angle = 0,
        border = 0;
      for (let j = 0; j < 4; j++) {
        let [x, y] = p[j],
          [u, v] = p[(j + 1) % 4],
          [xx, yy] = p[(j + 2) % 4],
          dx = (u - x) / l[j],
          dy = (v - y) / l[j];
        angle += Math.abs(dx * (xx - u) + dy * (yy - v)) / l[(j + 1) % 4];
        if (x < 0.018 * W || x > W * 0.982 || y < 0.018 * H || y > H * 0.982) border++;
        let edge = 0;
        for (let i = 1; i < 31; i++) {
          let X = x + ((u - x) * i) / 31,
            Y = y + ((v - y) * i) / 31,
            max = 0;
          for (let t = -4; t <= 4; t += 2) {
            let A = Math.round(X - (t + 3) * dy),
              B = Math.round(Y + (t + 3) * dx),
              C = Math.round(X - (t - 3) * dy),
              D = Math.round(Y + (t - 3) * dx);
            if (Math.min(A, C, B, D) >= 0 && Math.max(A, C) < W && Math.max(B, D) < H)
              max = Math.max(max, Math.abs(gray[A + B * W] - gray[C + D * W]));
          }
          edge += Math.min(1, max / 26);
        }
        strength.push(edge / 30);
      }
      if (border === 4 || angle > 1.45) return;
      let score =
        (1.7 * strength.reduce((s, t) => s + t, 0)) / 4 +
        0.55 * Math.min(...strength) -
        angle * 0.12 -
        Math.abs(ratio - 1.58) * 0.98 +
        Math.sqrt(area) * 0.65 -
        border * 0.09;
      if (Math.max(canvas.width, canvas.height) > 380) {
        let beyond = 0,
          streak = 0,
          texture = 0,
          mask = 0;
        for (let j = 0; j < 4; j++) {
          let [x, y] = p[j],
            [u, v] = p[(j + 1) % 4],
            dx = (u - x) / l[j],
            dy = (v - y) / l[j],
            span = Math.min(...l);
          function at(z, t) {
            let X = Math.round(x + dx * z + dy * t),
              Y = Math.round(y + dy * z - dx * t);
            return X >= 0 && X < W && Y >= 0 && Y < H ? gray[X + W * Y] : NaN;
          }
          for (let i = 1; i <= 20; i++) {
            let z = (l[j] * i) / 21;
            for (let t of [0.032, 0.089, 0.165]) {
              let a = at(z, span * t),
                b = at(z, span * t + 5),
                c = at(z, span * t - 5);
              if (Math.abs(a - b) > 11 || Math.abs(a - c) > 11) beyond++;
              if (Math.abs(at(z, -span * t) - at(z, -span * t - 5)) > 9) texture++;
            }
            for (let Z of [-i * span * 0.008, l[j] + i * span * 0.008]) {
              if (Math.abs(at(Z, 3) - at(Z, -3)) > 14) streak++;
            }
            let outer = at(z, span * 0.07),
              inner = at(z, -span * 0.04);
            if (inner < 110 && outer > 135) mask++;
          }
        }
        score += Math.min(texture / 130, 0.38) - beyond / 125 - streak / 170 - mask / 200;
      }
      if (score < 0.67) return;
      let X = p.map((t) => t[0]),
        Y = p.map((t) => t[1]);
      out.push({
        score,
        area,
        mx: X.reduce((a, b) => a + b) / 4,
        my: Y.reduce((a, b) => a + b) / 4,
        x: Math.min(...X),
        r: Math.max(...X),
        y: Math.min(...Y),
        b: Math.max(...Y),
        p: p.map(([x, y]) => [Math.max(0, Math.min(1, x / W)), Math.max(0, Math.min(1, y / H))]),
      });
    }
    for (let pass = 0; pass < 9; pass++) {
      if (pass < 4) cv.Canny(g, m, [25, 7, 45, 12][pass], [75, 24, 135, 42][pass]);
      else
        cv.threshold(
          g,
          m,
          [0, 0, 0, 0, 0, 172, 205, 224, 238][pass],
          255,
          pass === 4 ? cv.THRESH_BINARY | cv.THRESH_OTSU : cv.THRESH_BINARY,
        );
      if (pass !== 3) cv.morphologyEx(m, m, cv.MORPH_CLOSE, kernel);
      let contours = new cv.MatVector(),
        hier = new cv.Mat();
      try {
        cv.findContours(m, contours, hier, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE);
        for (let i = 0; i < contours.size(); i++) {
          let c = contours.get(i),
            poly = new cv.Mat(),
            hull = new cv.Mat();
          try {
            let area = cv.contourArea(c) / (W * H);
            if (area < 0.014 || area > 0.94) continue;
            cv.convexHull(c, hull);
            let perimeter = cv.arcLength(hull, true);
            for (let eps of [0.014, 0.026, 0.045]) {
              cv.approxPolyDP(hull, poly, eps * perimeter, true);
              if (poly.rows !== 4 || !cv.isContourConvex(poly) || cv.contourArea(c) < cv.contourArea(poly) * 0.65)
                continue;
              let p = Array.from({ length: 4 }, (_, j) => [poly.data32S[2 * j], poly.data32S[2 * j + 1]]),
                mx = p.reduce((s, t) => s + t[0] / 4, 0),
                my = p.reduce((s, t) => s + t[1] / 4, 0);
              p.sort((u, v) => Math.atan2(u[1] - my, u[0] - mx) - Math.atan2(v[1] - my, v[0] - mx));
              let ss = p.map((t) => t[0] + t[1]);
              p.push(...p.splice(0, ss.indexOf(Math.min(...ss))));
              rate(p, area);
              break;
            }
            let rect = cv.minAreaRect(hull),
              { width: w, height: h } = rect.size;
            if (area * W * H > 0.68 * w * h) {
              let r = (rect.angle * Math.PI) / 180,
                co = Math.cos(r),
                si = Math.sin(r),
                p = [
                  [-1, -1],
                  [1, -1],
                  [1, 1],
                  [-1, 1],
                ].map(([x, y]) => [
                  rect.center.x + (x * w * co - y * h * si) / 2,
                  rect.center.y + (x * w * si + y * h * co) / 2,
                ]);
              let ss = p.map((t) => t[0] + t[1]);
              p.push(...p.splice(0, ss.indexOf(Math.min(...ss))));
              rate(p, area);
            }
          } finally {
            c.delete();
            poly.delete();
            hull.delete();
          }
        }
      } finally {
        contours.delete();
        hier.delete();
      }
    }
    // Look for four independently tilted borders, including on patterned backgrounds.
    if (Math.max(canvas.width, canvas.height) > 380) {
      let lines = new cv.Mat(),
        S = Math.min(W, H),
        edges = [];
      try {
        cv.Canny(g, m, 11, 35);
        cv.HoughLinesP(m, lines, 1, Math.PI / 360, Math.round(S * 0.07), S * 0.155, S * 0.035);
        for (let j = 0; j < lines.rows; j++) {
          let [x, y, u, v] = lines.data32S.slice(4 * j, 4 * j + 4),
            l = Math.hypot(x - u, y - v),
            A = (v - y) / l,
            B = (x - u) / l;
          edges.push({ x: (x + u) / 2, y: (y + v) / 2, A, B, C: A * x + B * y, l });
        }
      } finally {
        lines.delete();
      }
      const dot = (a, b) => a.A * b.A + a.B * b.B,
        dist = (a, b) => a.A * b.x + a.B * b.y - a.C;
      const cross = (a, b) => {
        let d = a.A * b.B - a.B * b.A;
        return [(a.C * b.B - a.B * b.C) / d, (a.A * b.C - a.C * b.A) / d];
      };
      let sparse = [],
        pairs = [];
      for (let a of edges.sort((a, b) => b.l - a.l)) {
        if (sparse.some((t) => Math.abs(dot(t, a)) > 0.998 && Math.abs(dist(t, a)) < S * 0.013)) continue;
        for (let b of sparse) {
          if (Math.abs(dot(a, b)) < 0.914 || Math.abs(dist(a, b)) < S * 0.18 || Math.abs(dist(b, a)) < S * 0.18)
            continue;
          pairs.push([a, b]);
        }
        sparse.push(a);
        if (sparse.length >= 32) break;
      }
      for (let i = 0; i < pairs.length; i++) {
        let [a, b] = pairs[i];
        for (let j = 0; j < i; j++) {
          let [c, d] = pairs[j];
          if (Math.max(Math.abs(dot(a, c)), Math.abs(dot(a, d)), Math.abs(dot(b, c)), Math.abs(dot(b, d))) > 0.39)
            continue;
          let p = [cross(a, c), cross(b, c), cross(b, d), cross(a, d)];
          if (p.some(([x, y]) => x < 1 || y < 1 || x >= W - 1 || y >= H - 1)) continue;
          let ls = lengths(p);
          if (
            Math.min(...ls) < S * 0.185 ||
            [c, b, d, a].some(
              (t, i) =>
                t.l < ls[i] * 0.32 ||
                Math.hypot(t.x - (p[i][0] + p[(i + 1) % 4][0]) / 2, t.y - (p[i][1] + p[(i + 1) % 4][1]) / 2) >
                  ls[i] * 0.5,
            )
          )
            continue;
          let area = p.reduce((s, [x, y], i) => s + x * p[(i + 1) % 4][1] - y * p[(i + 1) % 4][0], 0) / (2 * W * H);
          if (Math.abs(area) < 0.075) continue;
          if (area < 0) p.reverse();
          let ss = p.map((t) => t[0] + t[1]);
          p.push(...p.splice(0, ss.indexOf(Math.min(...ss))));
          let n = out.length;
          rate(p, Math.abs(area));
          if (out.length > n) {
            let e = out.at(-1);
            e.fitted = true;
            e.score += 0.18;
          }
        }
      }
    }
    if (!out.some((o) => o.score > 2.35 && o.area > 0.095)) {
      let lines = new cv.Mat(),
        S = Math.min(W, H);
      try {
        cv.Canny(g, m, 9, 32);
        cv.HoughLinesP(m, lines, 1, Math.PI / 360, Math.round(S * 0.08), S * 0.22, S * 0.055);
        let seg = [];
        for (let i = 0; i < lines.rows; i++) {
          let [x, y, u, v] = lines.data32S.slice(i * 4, i * 4 + 4),
            len = Math.hypot(x - u, y - v);
          seg.push({ x: (x + u) / 2, y: (y + v) / 2, len, t: Math.atan2(v - y, u - x) });
        }
        seg.sort((a, b) => b.len - a.len);
        seg = seg.slice(0, 32);
        for (let l of seg) {
          let co = Math.cos(l.t),
            si = Math.sin(l.t),
            L = l.len;
          function proposal(cx, cy, w, h) {
            let p = [
              [-1, -1],
              [1, -1],
              [1, 1],
              [-1, 1],
            ].map(([x, y]) => [cx + (x * w * co - y * h * si) / 2, cy + (x * w * si + y * h * co) / 2]);
            if (p.some(([x, y]) => x < -4 || y < -4 || x > W + 4 || y > H + 4) || w * h < W * H * 0.084) return;
            let ss = p.map((t) => t[0] + t[1]);
            p.push(...p.splice(0, ss.indexOf(Math.min(...ss))));
            rate(p, (w * h) / (W * H));
          }
          for (let l2 of seg) {
            if (l === l2 || Math.abs(Math.sin(l2.t - l.t)) > 0.105) continue;
            let dh = -(l2.x - l.x) * si + (l2.y - l.y) * co,
              dw = (l2.x - l.x) * co + (l2.y - l.y) * si;
            if (Math.abs(dh) < S * 0.19 || Math.abs(dw) > L * 0.5) continue;
            for (let ratio of [1.585, 0.63]) {
              let w = ratio * Math.abs(dh);
              if (w < L * 0.85 || w > L * 1.9) continue;
              for (let offset of [0, dw / 2, (w - L) / 2, (L - w) / 2])
                proposal(l.x + offset * co - (dh * si) / 2, l.y + offset * si + (dh * co) / 2, w, Math.abs(dh));
            }
          }
          for (let sign of [-1, 1])
            for (let ratio of [1.58, 0.63])
              for (let f of [1, 1.06, 1.14, 1.24]) {
                let w = L * f,
                  h = w / ratio;
                for (let offset of [0, (w - L) / 2, (L - w) / 2])
                  proposal(l.x + offset * co - (sign * h * si) / 2, l.y + offset * si + (sign * h * co) / 2, w, h);
              }
        }
      } finally {
        lines.delete();
      }
    }
  } finally {
    [mat, g, m, kernel].forEach((t) => t.delete());
  }
  if (out.some((t) => t.area > 0.1)) for (let t of out) if (t.area < 0.065) t.score -= 1.25;
  let keep = [];
  for (let e of out.sort((a, b) => b.score - a.score)) {
    if (keep.length && (e.score < 1.55 || e.area < keep[0].area * 0.2)) continue;
    if (
      !keep.some(
        (t) =>
          Math.max(0, Math.min(t.r, e.r) - Math.max(t.x, e.x)) * Math.max(0, Math.min(t.b, e.b) - Math.max(t.y, e.y)) >
          0.38 * Math.min((e.r - e.x) * (e.b - e.y), (t.r - t.x) * (t.b - t.y)),
      )
    )
      keep.push(e);
  }
  if (rescued && keep.length < 2) return rescued;
  return keep
    .sort((a, b) => a.my - b.my + 0.12 * (a.mx - b.mx))
    .slice(0, 16)
    .map((e) => {
      if (!e.fitted) e.p = refine(a, e.p, keep.length > 1);
      e.p.review = e.score < 1.85;
      return keep.length === 1 ? tuneBorders(canvas, e.p) : e.p;
    });
}

// Search independently for several complete card borders before the legacy
// single-card shortcuts. A lone candidate never overrides the tuned V7 path.
function multiCardContours(canvas) {
  const k = Math.min(1, 1000 / Math.max(canvas.width, canvas.height)),
    a = surface(canvas.width * k, canvas.height * k),
    W = a.width,
    H = a.height;
  if (Math.min(W, H) < 170) return [];
  const g2 = a.getContext('2d');
  g2.drawImage(canvas, 0, 0, W, H);
  const pixels = g2.getImageData(0, 0, W, H).data,
    mat = cv.imread(a),
    gray = new cv.Mat(),
    mask = new cv.Mat(),
    K = cv.Mat.ones(5, 5, cv.CV_8U),
    out = [];
  const area = (p) =>
    Math.abs(p.reduce((sum, [x, y], i) => sum + x * p[(i + 1) % 4][1] - y * p[(i + 1) % 4][0], 0) / 2);
  const bounds = (p) => [
    Math.min(...p.map((v) => v[0])),
    Math.min(...p.map((v) => v[1])),
    Math.max(...p.map((v) => v[0])),
    Math.max(...p.map((v) => v[1])),
  ];
  const overlap = (a, b) =>
    (Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) *
      Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]))) /
    Math.min((a[2] - a[0]) * (a[3] - a[1]), (b[2] - b[0]) * (b[3] - b[1]));
  function rgb(x, y) {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || x >= W || y < 0 || y >= H) return null;
    const i = (y * W + x) * 4;
    return [pixels[i], pixels[i + 1], pixels[i + 2]];
  }
  function rate(p, fill) {
    const A = area(p) / (W * H),
      l = lengths(p),
      q = (l[0] + l[2]) / (l[1] + l[3]),
      r = Math.max(q, 1 / q),
      short = Math.min(...l);
    if (A < 0.027 || A > 0.82 || r < 1.27 || r > 1.97 || short < 52 || fill < 0.76) return;
    if (p.some(([x, y]) => x < 2 || y < 2 || x > W - 3 || y > H - 3)) return;
    let ang = 0;
    for (let j = 0; j < 4; j++) {
      let [x, y] = p[j],
        [u, v] = p[(j + 1) % 4],
        [z, t] = p[(j + 2) % 4];
      ang += Math.abs((u - x) * (z - u) + (v - y) * (t - v)) / (l[j] * l[(j + 1) % 4]);
    }
    if (ang > 1.15) return;
    // Contrast is measured across all four *external* borders rather than
    // just text inside the document. Require reliable evidence on each side.
    const borders = [];
    for (let j = 0; j < 4; j++) {
      const [x, y] = p[j],
        [u, v] = p[(j + 1) % 4],
        nx = (v - y) / l[j],
        ny = (x - u) / l[j],
        step = Math.max(2, short * 0.019);
      let good = 0,
        mean = 0;
      for (let i = 2; i <= 22; i++) {
        const X = x + ((u - x) * i) / 24,
          Y = y + ((v - y) * i) / 24;
        let best = 0;
        for (let t of [-step, 0, step]) {
          const a = rgb(X + nx * (t - step), Y + ny * (t - step)),
            b = rgb(X + nx * (t + step), Y + ny * (t + step));
          if (a && b) best = Math.max(best, a.reduce((s, v, k) => s + Math.abs(v - b[k]), 0) / 3);
        }
        good += best > 20;
        mean += Math.min(70, best);
      }
      borders.push({ good: good / 21, mean: mean / 21 });
    }
    if (borders.some((b) => b.good < 0.52 || b.mean < 17)) return;
    let score = borders.reduce((s, t) => s + t.mean, 0) / 4 + 30 * Math.sqrt(A) - 12 * ang - 7 * Math.abs(r - 1.58);
    out.push({ p, b: bounds(p), A, score });
  }
  try {
    cv.cvtColor(mat, gray, cv.COLOR_RGBA2GRAY);
    cv.GaussianBlur(gray, gray, new cv.Size(3, 3), 0);
    for (let pass = 0; pass < 7; pass++) {
      if (pass < 3) cv.Canny(gray, mask, [16, 32, 55][pass], [48, 96, 165][pass]);
      else
        cv.threshold(
          gray,
          mask,
          [0, 0, 0, 0, 150, 195, 225][pass],
          255,
          pass === 3 ? cv.THRESH_BINARY | cv.THRESH_OTSU : cv.THRESH_BINARY,
        );
      cv.morphologyEx(mask, mask, cv.MORPH_CLOSE, K);
      const contours = new cv.MatVector(),
        hier = new cv.Mat();
      try {
        cv.findContours(mask, contours, hier, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE);
        for (let i = 0; i < contours.size(); i++) {
          const c = contours.get(i),
            hull = new cv.Mat(),
            poly = new cv.Mat();
          try {
            const A = cv.contourArea(c);
            if (A < W * H * 0.027 || A > W * H * 0.84) continue;
            cv.convexHull(c, hull);
            for (const eps of [0.014, 0.025, 0.038]) {
              cv.approxPolyDP(hull, poly, eps * cv.arcLength(hull, true), true);
              if (poly.rows !== 4 || !cv.isContourConvex(poly)) continue;
              let p = Array.from({ length: 4 }, (_, j) => [poly.data32S[j * 2], poly.data32S[j * 2 + 1]]);
              if (cv.contourArea(poly, true) < 0) p.reverse();
              const ss = p.map((t) => t[0] + t[1]);
              p.push(...p.splice(0, ss.indexOf(Math.min(...ss))));
              rate(p, A / Math.max(1, area(p)));
              break;
            }
          } finally {
            c.delete();
            hull.delete();
            poly.delete();
          }
        }
      } finally {
        contours.delete();
        hier.delete();
      }
    }
  } finally {
    mat.delete();
    gray.delete();
    mask.delete();
    K.delete();
  }
  // Prefer complete boundaries to smaller rectangular fields inside a card.
  const keep = [];
  for (const t of out.sort((a, b) => b.score - a.score || b.A - a.A)) {
    if (keep.some((v) => overlap(t.b, v.b) > 0.18)) continue;
    keep.push(t);
    if (keep.length === 16) break;
  }
  if (keep.length < 2) return [];
  const max = Math.max(...keep.map((t) => t.A)),
    reliable = keep.filter((t) => t.A >= max * 0.24);
  if (reliable.length < 2) return [];
  return reliable
    .sort((a, b) => (Math.abs(a.b[1] - b.b[1]) > H * 0.08 ? a.b[1] - b.b[1] : a.b[0] - b.b[0]))
    .map((t) => {
      const p = t.p.map(([x, y]) => [x / W, y / H]);
      p.review = false;
      return p;
    });
}

// When two detected candidates overlap across a broad, almost blank gutter,
// constrain only their inner edges. Do not independently re-crop the halves:
// that can mistake a portrait or a stamp for the document border.
function separateGutters(canvas, points) {
  if (points.length < 2) return points;
  const W = canvas.width,
    H = canvas.height,
    scale = Math.min(1, 850 / Math.max(W, H)),
    a = surface(W * scale, H * scale),
    g = a.getContext('2d');
  g.drawImage(canvas, 0, 0, a.width, a.height);
  const data = g.getImageData(0, 0, a.width, a.height).data,
    bounds = (p) => [
      Math.min(...p.map((t) => t[0])),
      Math.min(...p.map((t) => t[1])),
      Math.max(...p.map((t) => t[0])),
      Math.max(...p.map((t) => t[1])),
    ];
  const lum = (x, y) => {
    let i = (y * a.width + x) * 4;
    return (data[i] + 2 * data[i + 1] + data[i + 2]) / 4;
  };
  const out = points.map((p) =>
    Object.assign(
      p.map((t) => t.slice()),
      { review: p.review },
    ),
  );
  for (let i = 0; i < out.length; i++)
    for (let j = i + 1; j < out.length; j++) {
      let [L, R] = [out[i], out[j]],
        l = bounds(L),
        r = bounds(R);
      // For a horizontal pair, both candidates span the same vertical area.
      if (l[0] > r[0]) {
        [L, R] = [R, L];
        [l, r] = [r, l];
      }
      const y0 = Math.max(l[1], r[1]),
        y1 = Math.min(l[3], r[3]);
      if (y1 - y0 < 0.68 * Math.min(l[3] - l[1], r[3] - r[1]) || l[2] < r[0] || l[0] >= r[0] || l[2] >= r[2]) continue;
      const x0 = Math.round(((l[0] + l[2]) / 2) * a.width),
        x1 = Math.round(((r[0] + r[2]) / 2) * a.width);
      let start = -1,
        lastBlank = -1,
        best = null;
      for (let x = x0; x < x1; x++) {
        let n = 0,
          bright = 0,
          variation = 0;
        for (
          let y = Math.max(1, Math.round((y0 + 0.09 * (y1 - y0)) * a.height));
          y < Math.min(a.height - 1, Math.round((y1 - 0.09 * (y1 - y0)) * a.height));
          y++
        ) {
          const v = lum(x, y);
          bright += v > 215;
          variation += Math.abs(v - lum(x, y - 1));
          n++;
        }
        const blank = n && bright / n > 0.9 && variation / n < 2.8;
        if (blank) {
          if (start < 0) start = x;
          lastBlank = x;
        }
        // Bridge tiny faint fold/scan marks inside a light gutter.
        if (start >= 0 && (x - lastBlank > Math.max(3, Math.round(a.width * 0.009)) || x === x1 - 1)) {
          const end = lastBlank + 1;
          if (!best || end - start > best[1] - best[0]) best = [start, end];
          start = -1;
          lastBlank = -1;
        }
      }
      if (!best || (best[1] - best[0]) / a.width < 0.028) continue;
      const width = best[1] - best[0],
        left = (best[0] + width * 0.25) / a.width,
        right = (best[1] - width * 0.25) / a.width;
      if (left < l[0] + (l[2] - l[0]) * 0.68 || right > r[2] - (r[2] - r[0]) * 0.68) continue;
      const lp = L.map(([x, y]) => [Math.min(x, left), y]),
        rp = R.map(([x, y]) => [Math.max(x, right), y]);
      // Preserve the original outer edge and reject implausibly narrow results.
      const ratio = (p) => {
        const ls = lengths(p.map(([x, y]) => [x * W, y * H]));
        return (ls[0] + ls[2]) / (ls[1] + ls[3]);
      };
      if (ratio(lp) < 1.18 || ratio(rp) < 1.18) continue;
      L.splice(0, 4, ...lp);
      R.splice(0, 4, ...rp);
      L.review = R.review = true;
    }
  return out;
}

function findCards(canvas) {
  const multi = multiCardContours(canvas);
  if (multi.length > 1) return separateGutters(canvas, multi);
  const desk = onTable(canvas);
  if (desk?.length > 1)
    return separateGutters(
      canvas,
      desk.map((p) => tuneBorders(canvas, p)),
    );
  const light = lightSurface(canvas);
  if (light?.length > 1)
    return separateGutters(
      canvas,
      light.map((p) => tuneBorders(canvas, p)),
    );
  return separateGutters(canvas, findCardsLegacy(canvas, { desk, light }));
}

function lengths(p) {
  return p.map(([x, y], i) => Math.hypot(x - p[(i + 1) % 4][0], y - p[(i + 1) % 4][1]));
}

function warp(a, points, rot = 0, enhance = false) {
  let p = points.map(([x, y]) => [x * (a.width - 1), y * (a.height - 1)]),
    [l, t, r, b] = lengths(p),
    w = Math.max(l, r),
    h = Math.max(t, b);
  if (Math.min(w, h) < 12) throw Error('corners');
  if (h > w) {
    p.unshift(p.pop());
    [w, h] = [h, w];
  }
  let k = Math.min(1, 1600 / w);
  w = Math.round(w * k);
  h = Math.round(h * k);
  let mat = cv.imread(a),
    out = new cv.Mat(),
    s = cv.matFromArray(4, 1, cv.CV_32FC2, p.flat()),
    d = cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, w - 1, 0, w - 1, h - 1, 0, h - 1]),
    m = cv.getPerspectiveTransform(s, d),
    c = surface(w, h);
  try {
    cv.warpPerspective(mat, out, m, new cv.Size(w, h), cv.INTER_LINEAR);
    cv.imshow(c, out);
  } finally {
    [mat, out, s, d, m].forEach((x) => x.delete());
  }
  let v = surface(rot % 2 ? h : w, rot % 2 ? w : h),
    ctx = v.getContext('2d');
  ctx.translate(v.width / 2, v.height / 2);
  ctx.rotate((rot * Math.PI) / 2);
  ctx.drawImage(c, -w / 2, -h / 2);
  if (enhance) clarify(v);
  return v.toDataURL('image/jpeg', 0.95);
}

function refine(a, p, multi) {
  let W = a.width,
    H = a.height,
    pix = a.getContext('2d').getImageData(0, 0, W, H).data;
  let q = p.map(([x, y]) => [x * W, y * H]),
    l = lengths(q),
    short = Math.min(...l);
  let result = q.map((t) => t.slice());
  for (let j = 0; j < 4; j++) {
    let [x, y] = q[j],
      [u, v] = q[(j + 1) % 4],
      nx = (v - y) / l[j],
      ny = (x - u) / l[j],
      B = Math.max(1.5, short * 0.015),
      peak = 0,
      shift = 0;
    for (let r = -short * 0.055; r <= short * (multi ? 0.055 : 0.22); r += Math.max(0.6, short * 0.004)) {
      let strong = 0,
        raw = 0;
      for (let i = 1; i <= 36; i++) {
        let X = x + ((u - x) * i) / 37,
          Y = y + ((v - y) * i) / 37;
        let x1 = Math.round(X + nx * (r + B)),
          x2 = Math.round(X + nx * (r - B)),
          y1 = Math.round(Y + ny * (r + B)),
          y2 = Math.round(Y + ny * (r - B));
        if (Math.min(x1, x2, y1, y2) < 0 || Math.max(x1, x2) >= W || Math.max(y1, y2) >= H) continue;
        let m = (y1 * W + x1) * 4,
          n = (y2 * W + x2) * 4;
        let diff =
          (Math.abs(pix[m] - pix[n]) + Math.abs(pix[m + 1] - pix[n + 1]) + Math.abs(pix[m + 2] - pix[n + 2])) / 3;
        strong += Math.min(1, diff / 28);
        raw += diff;
      }
      let s = (strong + raw / 240) / 36;
      if (s > 0.64 && (s > peak * 0.91 || s > 0.845)) {
        peak = Math.max(peak, s);
        shift = r;
      }
    }
    if (Math.abs(shift) < short * 0.015 || peak < 0.64) continue;
    for (let k of [j, (j + 1) % 4]) {
      result[k][0] += nx * shift;
      result[k][1] += ny * shift;
    }
  }
  return result.map(([x, y]) => [Math.max(0, Math.min(1, x / W)), Math.max(0, Math.min(1, y / H))]);
}

function closeup(canvas) {
  const W = canvas.width,
    H = canvas.height,
    ratio = Math.max(W, H) / Math.min(W, H);
  if (ratio < 1.345 || ratio > 1.83) return null;
  if (H > W) {
    let a = surface(H, W),
      ctx = a.getContext('2d');
    ctx.translate(0, W);
    ctx.rotate(-Math.PI / 2);
    ctx.drawImage(canvas, 0, 0);
    let p = closeup(a);
    if (!p) return null;
    let q = p.map(([x, y]) => [1 - y, x]);
    q.push(q.shift());
    q.review = p.review;
    q.close = true;
    return q;
  }
  let a = surface(450, Math.round((450 * H) / W)),
    ctx = a.getContext('2d');
  ctx.drawImage(canvas, 0, 0, a.width, a.height);
  let v = ctx.getImageData(0, 0, a.width, a.height).data;
  function lum(x, y) {
    let k =
      (Math.min(a.height - 1, Math.max(0, Math.round(y * a.height))) * a.width +
        Math.min(a.width - 1, Math.max(0, Math.round(x * a.width)))) *
      4;
    return (v[k] + 2 * v[k + 1] + v[k + 2]) / 4;
  }
  let light = 0,
    total = 0;
  for (let i = 0; i < 32; i++)
    for (let j = 0; j < 28; j++) {
      let d = lum((i + 0.5) / 32, (j + 0.5) / 28);
      light += d > 135;
      total++;
    }
  if (light / total < 0.6) return null;
  // A channel of background between cards should trigger a full search.
  for (let j = 9; j <= 31; j++) {
    let dark = 0,
      blank = 0,
      darkY = 0,
      blankY = 0;
    for (let i = 2; i < 48; i++) {
      let x = lum(j / 40, i / 50),
        y = lum(i / 50, j / 40);
      dark += x < 82;
      darkY += y < 82;
      blank += x > 251;
      blankY += y > 251;
    }
    if (Math.max(dark, darkY, blank, blankY) > 41) return null;
  }

  let count = 0,
    bright = 0;
  function line(side) {
    let arr = [];
    for (let i = 0; i < 45; i++) {
      let x = 0.1 + (0.8 * i) / 44,
        read = (t) => (side === 0 ? lum(x, t) : side === 1 ? lum(1 - t, x) : side === 2 ? lum(x, 1 - t) : lum(t, x));
      if (read(0.074) > 145) bright++;
      let peak = 0,
        k = 0;
      for (let j = 1; j <= 43; j++) {
        let t = j * 0.0025,
          d = read(t + 0.005) - read(t - 0.005);
        if (d > peak && read(t + 0.012) > 125) {
          peak = d;
          k = t;
        }
      }
      if (peak > 21 && read(k + 0.012) - read(0.001) > 18) arr.push([x, k]);
    }
    let best = 0,
      line = [0, 0];
    for (let i = 0; i < arr.length; i++)
      for (let j = i + 1; j < arr.length; j++) {
        let [x, y] = arr[i],
          [u, v] = arr[j];
        if (u - x < 0.32) continue;
        let m = (v - y) / (u - x),
          b = y - m * x;
        if (Math.abs(m) > 0.14) continue;
        let n = arr.filter(([z, t]) => Math.abs(t - m * z - b) < 0.006).length;
        if (n > best) {
          best = n;
          line = [m, b];
        }
      }
    if (best < 23) return [0, 0];
    count++;
    return [0, 1].map((t) => Math.max(0, Math.min(0.109, line[0] * t + line[1] + 0.001)));
  }
  let [t, r, b, l] = [0, 1, 2, 3].map(line);
  if (count < 2 && (ratio < 1.39 || !iraq(a))) return null;
  let p = [
    [l[0], t[0]],
    [1 - r[0], t[1]],
    [1 - r[1], 1 - b[1]],
    [l[1], 1 - b[0]],
  ];
  p.review = count < 3;
  p.close = true;
  return p;
}

// A textured or dark tabletop usually has very different chroma than the paper.
// Fit the four borders separately to avoid including the shadow around the card.
function onTable(canvas) {
  let k = Math.min(1, 700 / Math.max(canvas.width, canvas.height)),
    a = surface(canvas.width * k, canvas.height * k),
    w = a.width,
    h = a.height;
  if (Math.min(w, h) < 270) return null;
  let ctx = a.getContext('2d');
  ctx.drawImage(canvas, 0, 0, w, h);
  let rgba = ctx.getImageData(0, 0, w, h).data,
    n = 0,
    outer = 0,
    mat = new cv.Mat(h, w, cv.CV_8U),
    mask = mat.data;
  for (let i = 0; i < w * h; i++) {
    let r = rgba[4 * i],
      g = rgba[4 * i + 1],
      b = rgba[4 * i + 2];
    let light = 0.3 * r + 0.55 * g + 0.15 * b,
      spread = Math.max(r, g, b) - Math.min(r, g, b);
    let paper = light > 118 && spread < 90 && b > 78 && g > 104;
    if (i < w * 5 || i > w * (h - 5) || i % w < 5 || i % w >= w - 5) {
      outer++;
      if (paper) n++;
    }
    mask[i] = paper ? 255 : 0;
  }
  if (n / outer > 0.24) {
    mat.delete();
    return null;
  }
  let contours = new cv.MatVector(),
    hier = new cv.Mat(),
    kernel = cv.Mat.ones(9, 9, cv.CV_8U),
    found = [];
  try {
    cv.morphologyEx(mat, mat, cv.MORPH_CLOSE, kernel);
    cv.findContours(mat, contours, hier, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_NONE);
    for (let i = 0; i < contours.size(); i++) {
      let c = contours.get(i),
        hull = new cv.Mat(),
        poly = new cv.Mat();
      try {
        if (cv.contourArea(c) < w * h * 0.018) continue;
        cv.convexHull(c, hull);
        cv.approxPolyDP(hull, poly, 0.024 * cv.arcLength(hull, true), true);
        if (poly.rows !== 4 || cv.contourArea(c) < cv.contourArea(poly) * 0.66) continue;
        let p = Array.from({ length: 4 }, (_, i) => [poly.data32S[2 * i], poly.data32S[2 * i + 1]]);
        if (cv.contourArea(poly, true) < 0) p.reverse();
        let s = p.map(([x, y]) => x + y);
        p.push(...p.splice(0, s.indexOf(Math.min(...s))));
        let l = lengths(p),
          q = (l[0] + l[2]) / (l[1] + l[3]),
          ratio = Math.max(q, 1 / q);
        if (ratio < 1.2 || ratio > 2.05 || Math.min(...l) < 58) continue;
        let lines = [],
          D = c.data32S;
        for (let j = 0; j < 4; j++) {
          let [x, y] = p[j],
            [u, v] = p[(j + 1) % 4],
            dx = (u - x) / l[j],
            dy = (v - y) / l[j],
            samples = [];
          for (let t = 0; t < D.length; t += 2) {
            let X = D[t] - x,
              Y = D[t + 1] - y,
              U = X * dx + Y * dy,
              V = Y * dx - X * dy;
            if (U > 0.06 * l[j] && U < 0.94 * l[j] && Math.abs(V) < l[j] * 0.061) samples.push([U, V]);
          }
          let m = 0,
            b = 0;
          for (let attempt = 0; attempt < 3 && samples.length > l[j] * 0.24; attempt++) {
            let X = 0,
              Y = 0,
              XY = 0,
              XX = 0,
              n = samples.length;
            for (let [U, V] of samples) {
              X += U;
              Y += V;
              XY += U * V;
              XX += U * U;
            }
            m = (XY - (X * Y) / n) / (XX - (X * X) / n || 1);
            b = (Y - m * X) / n;
            samples = samples.filter(([U, V]) => Math.abs(V - U * m - b) < (attempt ? 1.7 : 3.5));
          }
          let A = -dy - m * dx,
            B = dx - m * dy;
          lines.push([A, B, A * x + B * y + b - 0.55]);
        }
        let corners = lines.map(([A, B, C], j) => {
          let [E, F, G] = lines[(j + 3) % 4],
            det = A * F - E * B;
          return [(C * F - G * B) / det, (A * G - E * C) / det];
        });
        if (
          corners.some(
            ([x, y], j) =>
              !Number.isFinite(x + y) ||
              x < 0 ||
              y < 0 ||
              x > w ||
              y > h ||
              Math.hypot(x - p[j][0], y - p[j][1]) > Math.min(...l) * 0.13,
          )
        )
          continue;
        let pts = corners.map(([x, y]) => [x / w, y / h]);
        pts.review = ratio < 1.32 || ratio > 1.85;
        found.push(pts);
      } finally {
        c.delete();
        hull.delete();
        poly.delete();
      }
    }
  } finally {
    contours.delete();
    hier.delete();
    mat.delete();
    kernel.delete();
  }
  return found.length ? found.sort((a, b) => a[0][1] - b[0][1] + (a[0][0] - b[0][0]) * 0.12) : null;
}

function lightSurface(canvas) {
  let k = Math.min(1, 680 / Math.max(canvas.width, canvas.height)),
    a = surface(canvas.width * k, canvas.height * k),
    w = a.width,
    h = a.height;
  if (Math.min(w, h) < 290) return null;
  let ctx = a.getContext('2d');
  ctx.drawImage(canvas, 0, 0, w, h);
  let v = ctx.getImageData(0, 0, w, h).data,
    mat = new cv.Mat(h, w, cv.CV_8U),
    mask = mat.data;
  let high = 0;
  for (let y = 0; y < h; y++) {
    let sample = [];
    for (let x = 0; x < 12; x++)
      for (let z of [x, w - x - 1]) {
        let i = (y * w + z) * 4;
        sample.push((v[i] + 2 * v[i + 1] + v[i + 2]) / 4);
      }
    let target = sample.sort((a, b) => a - b)[15];
    if (target > 178) high++;
    for (let x = 0; x < w; x++) {
      let i = y * w + x,
        r = v[i * 4],
        g = v[i * 4 + 1],
        b = v[i * 4 + 2],
        l = (r + 2 * g + b) / 4;
      mask[i] = l < target - 17 || Math.max(r, g, b) - Math.min(r, g, b) > 24 ? 255 : 0;
    }
  }
  if (high < h * 0.78) {
    mat.delete();
    return null;
  }
  let contours = new cv.MatVector(),
    hier = new cv.Mat(),
    K = cv.Mat.ones(5, 5, cv.CV_8U),
    C = cv.Mat.ones(13, 13, cv.CV_8U),
    candidates = [];
  try {
    cv.morphologyEx(mat, mat, cv.MORPH_OPEN, K);
    cv.morphologyEx(mat, mat, cv.MORPH_CLOSE, C);
    cv.findContours(mat, contours, hier, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);
    for (let i = 0; i < contours.size(); i++) {
      let c = contours.get(i),
        hull = new cv.Mat(),
        poly = new cv.Mat();
      try {
        if (cv.contourArea(c) < w * h * 0.074) continue;
        cv.convexHull(c, hull);
        let l = cv.arcLength(hull, true);
        for (let e of [0.017, 0.03, 0.045, 0.055]) {
          cv.approxPolyDP(hull, poly, l * e, true);
          if (poly.rows === 4) break;
        }
        if (poly.rows !== 4 || cv.contourArea(c) < cv.contourArea(poly) * 0.71) continue;
        let p = Array.from({ length: 4 }, (_, j) => [poly.data32S[j * 2], poly.data32S[j * 2 + 1]]);
        if (cv.contourArea(poly, true) < 0) p.reverse();
        let s = p.map(([x, y]) => x + y);
        p.push(...p.splice(0, s.indexOf(Math.min(...s))));
        if (p.some(([x, y]) => x < 3 || y < 3 || x > w - 4 || y > h - 4)) continue;
        let L = lengths(p),
          ratio = (L[0] + L[2]) / (L[1] + L[3]);
        ratio = Math.max(ratio, 1 / ratio);
        if (ratio < 1.23 || ratio > 1.97) continue;
        let t = p.map(([x, y]) => [x / w, y / h]);
        t.review = true;
        candidates.push(t);
      } finally {
        c.delete();
        hull.delete();
        poly.delete();
      }
    }
  } finally {
    mat.delete();
    K.delete();
    C.delete();
    contours.delete();
    hier.delete();
  }
  return candidates.length ? candidates : null;
}

function tuneBorders(a, pts) {
  let W = a.width,
    H = a.height;
  if (Math.min(W, H) < 320) return pts;
  let pix = a.getContext('2d').getImageData(0, 0, W, H).data,
    p = pts.map(([x, y]) => [x * W, y * H]),
    L = lengths(p),
    scale = Math.min(...L),
    edges = [];
  if (scale < 115) return pts;
  for (let j = 0; j < 4; j++) {
    let [x, y] = p[j],
      [u, v] = p[(j + 1) % 4],
      dx = (u - x) / L[j],
      dy = (v - y) / L[j];
    let R = Math.min(60, Math.round(0.16 * scale)),
      h = Math.max(1, Math.round(0.005 * scale)),
      profiles = [];
    for (let i = 0; i < 39; i++) {
      let z = L[j] * (0.055 + (0.89 * i) / 38),
        X = x + z * dx,
        Y = y + z * dy,
        profile = [];
      for (let t = -R; t <= R; t++) {
        let x1 = Math.round(X + (t - h) * dy),
          y1 = Math.round(Y - (t - h) * dx),
          x2 = Math.round(X + (t + h) * dy),
          y2 = Math.round(Y - (t + h) * dx);
        if (Math.min(x1, x2, y1, y2) < 0 || Math.max(x1, x2) >= W || Math.max(y1, y2) >= H) {
          profile.push(0);
          continue;
        }
        let A = 4 * (y1 * W + x1),
          B = 4 * (y2 * W + x2);
        let g = (Math.abs(pix[A] - pix[B]) + Math.abs(pix[A + 1] - pix[B + 1]) + Math.abs(pix[A + 2] - pix[B + 2])) / 3;
        profile.push(Math.min(g / 34, 1) + Math.min(g / 140, 0.7));
      }
      profiles.push(profile);
    }
    let best = 0,
      A = 0,
      B = 0,
      start = 0;
    for (let m = -R; m <= R; m += Math.max(1, h))
      for (let n = -R; n <= R; n += Math.max(1, h)) {
        if (Math.abs(m - n) > 0.18 * L[j]) continue;
        let s = 0;
        for (let i = 0; i < 39; i++) {
          let t = Math.round(m + (n - m) * (0.055 + (0.89 * i) / 38)) + R;
          let z = profiles[i];
          s += Math.max(z[t], (z[t - 1] || 0) * 0.91, (z[t + 1] || 0) * 0.91);
        }
        s = s / 39 - (0.13 * (Math.abs(m) + Math.abs(n))) / R;
        if (s > best) {
          best = s;
          A = m;
          B = n;
        }
      }
    if (best < 0.54) {
      A = B = 0;
      pts.review = true;
    }
    let ax = x + A * dy,
      ay = y - A * dx,
      U = u + B * dy - ax,
      V = v - B * dx - ay;
    edges.push([V, -U, V * ax - U * ay]);
  }
  let q = edges.map(([A, B, C], j) => {
    let [E, F, G] = edges[(j + 3) % 4],
      d = A * F - E * B;
    return [(C * F - G * B) / d / W, (A * G - E * C) / d / H];
  });
  if (
    q.some(
      ([x, y], j) =>
        !Number.isFinite(x + y) ||
        x < -0.008 ||
        x > 1.008 ||
        y < -0.008 ||
        y > 1.008 ||
        Math.hypot(x * W - p[j][0], y * H - p[j][1]) > 0.2 * scale,
    )
  )
    return pts;
  let next = q.map((t) => t.map((x) => Math.min(1, Math.max(0, x))));
  next.review = pts.review || next.flat().some((t) => t < 0.011 || t > 0.989);
  return next;
}

// Coarse-to-fine region proposal for cards on carpets, fabrics and other textured surfaces.
// Score contrast across each border rather than the brightness of the entire scene.
function patternedSurface(canvas) {
  const W = canvas.width,
    H = canvas.height,
    k = Math.min(1, 720 / Math.max(W, H)),
    a = surface(W * k, H * k),
    w = a.width,
    h = a.height,
    ctx = a.getContext('2d');
  if (Math.min(w, h) < 240) return null;
  ctx.drawImage(canvas, 0, 0, w, h);
  const v = ctx.getImageData(0, 0, w, h).data;
  let lum = new Float32Array(w * h),
    blue = new Float32Array(w * h),
    tex = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    let p = i * 4;
    lum[i] = (v[p] + 2 * v[p + 1] + v[p + 2]) / 4;
    blue[i] = v[p + 2] - v[p];
  }
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      let i = y * w + x;
      tex[i] = (Math.abs(lum[i - 1] - lum[i + 1]) + Math.abs(lum[i - w] - lum[i + w])) * 0.5;
    }
  // Smooth local texture so that printed characters do not split a card.
  let I = new Float64Array((w + 1) * (h + 1)),
    S = w + 1;
  for (let y = 0; y < h; y++) {
    let t = 0;
    for (let x = 0; x < w; x++) {
      t += tex[y * w + x];
      I[(y + 1) * S + x + 1] = I[y * S + x + 1] + t;
    }
  }
  function texture(x, y, r = 5) {
    let l = Math.max(0, Math.round(x) - r),
      t = Math.max(0, Math.round(y) - r),
      b = Math.min(h, Math.round(y) + r + 1),
      u = Math.min(w, Math.round(x) + r + 1);
    return (I[b * S + u] - I[b * S + l] - I[t * S + u] + I[t * S + l]) / Math.max(1, (u - l) * (b - t));
  }
  const smoothTex = new Float64Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) smoothTex[y * w + x] = texture(x, y);
  // Reuse the same line-sample indexes for every quadrilateral using radius R.
  const lineTables = new Map();
  function lineTable(R) {
    if (lineTables.has(R)) return lineTables.get(R);
    const width = 2 * R + 1,
      table = new Uint16Array(width * width * 35);
    let k = 0;
    for (let m = -R; m <= R; m++)
      for (let n = -R; n <= R; n++)
        for (let i = 0; i < 35; i++) table[k++] = i * width + Math.round(m + (n - m) * (0.075 + (0.85 * i) / 34)) + R;
    lineTables.set(R, table);
    return table;
  }
  let found = [],
    seen = new Set(),
    mask = new cv.Mat(h, w, cv.CV_8U),
    K = cv.Mat.ones(5, 5, cv.CV_8U),
    C = cv.Mat.ones(11, 11, cv.CV_8U);
  function score(p) {
    const key = p.flat().join(',');
    if (seen.has(key)) return;
    seen.add(key);
    let L = lengths(p),
      s = Math.min(...L),
      ratio = (L[0] + L[2]) / (L[1] + L[3]);
    ratio = Math.max(ratio, 1 / ratio);
    if (ratio < 1.22 || ratio > 1.93 || s < Math.min(w, h) * 0.2) return;
    let area = p.reduce((z, [x, y], i) => z + x * p[(i + 1) % 4][1] - y * p[(i + 1) % 4][0], 0) / 2 / (w * h);
    if (area < 0.075 || area > 0.78 || p.some(([x, y]) => x < 3 || x > w - 4 || y < 3 || y > h - 4)) return;
    let edges = [],
      quality = [];
    for (let j = 0; j < 4; j++) {
      let [x, y] = p[j],
        [u, v] = p[(j + 1) % 4],
        dx = (u - x) / L[j],
        dy = (v - y) / L[j],
        nx = dy,
        ny = -dx,
        R = Math.min(32, Math.round(s * 0.13)),
        step = Math.max(2, Math.round(s * 0.012)),
        width = 2 * R + 1,
        profiles = new Float64Array(35 * width);
      for (let i = 0; i < 35; i++) {
        let f = 0.075 + (0.85 * i) / 34,
          X = x + (u - x) * f,
          Y = y + (v - y) * f,
          arr = [];
        for (let t = -R; t <= R; t++) {
          let A = X + nx * t,
            B = Y + ny * t,
            xi = A - nx * step,
            yi = B - ny * step,
            xo = A + nx * step,
            yo = B + ny * step;
          let ix = Math.round(xi),
            iy = Math.round(yi),
            ox = Math.round(xo),
            oy = Math.round(yo);
          if (ix < 0 || ix >= w || iy < 0 || iy >= h || ox < 0 || ox >= w || oy < 0 || oy >= h) {
            arr.push(0);
            continue;
          }
          let ii = iy * w + ix,
            oi = oy * w + ox;
          let contrast =
            (lum[ii] - lum[oi]) * 0.55 + (blue[ii] - blue[oi]) * 1.2 + (smoothTex[oi] - smoothTex[ii]) * 0.7;
          arr.push(Number.isFinite(contrast) ? Math.min(85, Math.max(-15, contrast)) : 0);
        }
        for (let t = 0; t < width; t++)
          profiles[i * width + t] = Math.max(arr[t], arr[t - 1] ?? -15, arr[t + 1] ?? -15);
      }
      let best = -Infinity,
        A = 0,
        B = 0,
        raw = 0,
        indices = lineTable(R);
      for (let m = -R; m <= R; m += 1)
        for (let n = -R; n <= R; n += 1) {
          if (Math.abs(m - n) > L[j] * 0.065) continue;
          let sum = 0,
            good = 0;
          let offset = ((m + R) * width + n + R) * 35;
          for (let i = 0; i < 35; i++) {
            let g = profiles[indices[offset + i]];
            sum += g;
            good += g > 14;
          }
          let z = sum / 35 + good * 0.85 - (6 * (Math.abs(m) + Math.abs(n))) / R;
          if (z > best) {
            best = z;
            A = m;
            B = n;
            raw = sum / 35;
          }
        }
      if (raw < 10) return;
      let ax = x + nx * A,
        ay = y + ny * A,
        U = u + nx * B - ax,
        V = v + ny * B - ay;
      edges.push([V, -U, V * ax - U * ay]);
      quality.push(raw);
    }
    let q = edges.map(([A, B, C], j) => {
      let [E, F, G] = edges[(j + 3) % 4],
        d = A * F - E * B;
      return [(C * F - G * B) / d, (A * G - E * C) / d];
    });
    if (
      q.some(
        ([x, y], i) =>
          !Number.isFinite(x + y) ||
          x < 1 ||
          x > w - 2 ||
          y < 1 ||
          y > h - 2 ||
          Math.hypot(x - p[i][0], y - p[i][1]) > s * 0.2,
      )
    )
      return;
    let ls = lengths(q),
      ar = (ls[0] + ls[2]) / (ls[1] + ls[3]);
    ar = Math.max(ar, 1 / ar);
    if (ar < 1.25 || ar > 1.9) return;
    let skew = 0;
    for (let j = 0; j < 2; j++) {
      let a = q[j],
        b = q[j + 1],
        c = q[j + 2],
        d = q[(j + 3) % 4];
      skew += Math.abs((b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0])) / ls[j] / ls[j + 2];
    }
    let opposite = Math.abs(Math.log(ls[0] / ls[2])) + Math.abs(Math.log(ls[1] / ls[3]));
    if (skew > 0.28 || opposite > 0.35) return;
    const value =
      quality.reduce((a, b) => a + b, 0) / 4 +
      Math.min(...quality) * 0.85 -
      35 * Math.abs(ar - 1.58) -
      45 * skew -
      30 * opposite +
      area * 5;
    if (value < 34) return;
    found.push({ value, p: q.map(([x, y]) => [x / w, y / h]), quality, area });
  }
  try {
    for (let pass of [12, 20, 28, 36, 44]) {
      let pixels = mask.data;
      for (let i = 0; i < w * h; i++) {
        pixels[i] = blue[i] > pass && lum[i] > 70 && smoothTex[i] < 13 ? 255 : 0;
      }
      cv.morphologyEx(mask, mask, cv.MORPH_OPEN, K);
      cv.morphologyEx(mask, mask, cv.MORPH_CLOSE, C);
      let contours = new cv.MatVector(),
        hier = new cv.Mat();
      try {
        cv.findContours(mask, contours, hier, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);
        for (let i = 0; i < contours.size(); i++) {
          let c = contours.get(i),
            hull = new cv.Mat(),
            poly = new cv.Mat();
          try {
            let area = cv.contourArea(c);
            if (area < w * h * 0.065 || area > w * h * 0.78) continue;
            cv.convexHull(c, hull);
            let per = cv.arcLength(hull, true);
            for (let eps of [0.018, 0.026, 0.04, 0.057]) {
              cv.approxPolyDP(hull, poly, eps * per, true);
              if (poly.rows === 4) break;
            }
            let r = cv.minAreaRect(hull),
              { width: rw, height: rh } = r.size,
              ang = (r.angle * Math.PI) / 180,
              co = Math.cos(ang),
              si = Math.sin(ang);
            if (area > rw * rh * 0.59) {
              let p = [
                [-1, -1],
                [1, -1],
                [1, 1],
                [-1, 1],
              ].map(([x, y]) => [
                r.center.x + (x * rw * co - y * rh * si) / 2,
                r.center.y + (x * rw * si + y * rh * co) / 2,
              ]);
              let ss = p.map((t) => t[0] + t[1]);
              p.push(...p.splice(0, ss.indexOf(Math.min(...ss))));
              score(p);
            }
            if (poly.rows !== 4 || area < cv.contourArea(poly) * 0.62) continue;
            let p = Array.from({ length: 4 }, (_, j) => [poly.data32S[j * 2], poly.data32S[j * 2 + 1]]);
            if (cv.contourArea(poly, true) < 0) p.reverse();
            let a = p.map(([x, y]) => x + y);
            p.push(...p.splice(0, a.indexOf(Math.min(...a))));
            score(p);
          } finally {
            [c, hull, poly].forEach((t) => t.delete());
          }
        }
      } finally {
        contours.delete();
        hier.delete();
      }
    }
  } finally {
    [mask, K, C].forEach((t) => t.delete());
  }
  if (!found.length) return null;
  let keep = [];
  for (let best of found.sort((a, b) => b.value - a.value)) {
    if (best.value < 42) continue;
    let bounds = (p) => [
      Math.min(...p.map((q) => q[0])),
      Math.min(...p.map((q) => q[1])),
      Math.max(...p.map((q) => q[0])),
      Math.max(...p.map((q) => q[1])),
    ];
    let b = bounds(best.p);
    if (
      keep.some((p) => {
        let a = bounds(p);
        return (
          Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) *
            Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1])) >
          0.3 * Math.min((a[2] - a[0]) * (a[3] - a[1]), (b[2] - b[0]) * (b[3] - b[1]))
        );
      })
    )
      continue;
    best.p.review = Math.min(...best.quality) < 18;
    keep.push(best.p);
  }
  return keep.length ? keep : null;
}

function turned(a) {
  let v = surface(a.width, a.height),
    ctx = v.getContext('2d');
  ctx.translate(v.width, v.height);
  ctx.rotate(Math.PI);
  ctx.drawImage(a, 0, 0);
  return v;
}
