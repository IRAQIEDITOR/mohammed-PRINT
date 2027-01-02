// قراءة الأرقام ونوع المستمسك محلياً. / On-device OCR (Tesseract): type, side, orientation and numbers.
// A card gets: ids (numbers read), runs (raw MRZ lines), kind, side, rot.
// Region boxes are [x, y, width, height] as a share of the card.

// One OCR lane owns its worker parameters. Never share a mutable Tesseract
// worker between concurrent cards, otherwise whitelists and page modes race.
const defaultOCR = { eng: null, ara: null };

function createOcrWorker(lang, cacheMethod = 'write', simd = true) {
  const root = new URL('.', location.href).href.slice(0, -1);
  return Tesseract.createWorker(lang, 1, {
    workerPath: new URL('worker.min.js', location.href).href,
    workerBlobURL: false,
    corePath: simd ? root : new URL('tesseract-core-lstm.wasm.js', location.href).href,
    langPath: root,
    gzip: false,
    cacheMethod,
    cachePath: 'sahel-models-5.1.1-v6',
    errorHandler: () => {},
  });
}

function getOCR(lane, lang) {
  if (!lane[lang]) {
    // Tesseract selects the matching SIMD/LSTM binary from the local directory.
    // Old browsers or restricted IndexedDB can fall back to the existing V5 core.
    lane[lang] = Promise.resolve()
      .then(() => createOcrWorker(lang))
      .catch(() => createOcrWorker(lang, 'none', false))
      .catch((e) => {
        lane[lang] = null;
        throw e;
      });
  }
  return lane[lang];
}

async function closeOCR(lane) {
  if (!lane) return;
  await Promise.all(
    ['eng', 'ara'].map(async (lang) => {
      const p = lane[lang];
      lane[lang] = null;
      if (p)
        try {
          await (await p).terminate();
        } catch {}
    }),
  );
}

function ocrInput(a) {
  return typeof HTMLCanvasElement !== 'undefined' && a instanceof HTMLCanvasElement
    ? a
    : typeof a?.toDataURL === 'function'
      ? a.toDataURL()
      : a;
}

async function recognize(img, lane = defaultOCR) {
  let o = await getOCR(lane, 'eng');
  await o.setParameters({ tessedit_pageseg_mode: '11', tessedit_char_whitelist: '' });
  let res = (await o.recognize(ocrInput(img))).data;
  return tokens(res);
}

function layout(a) {
  const w = 320,
    h = 200,
    c = surface(w, h),
    ctx = c.getContext('2d');
  ctx.drawImage(a, 0, 0, w, h);
  const v = ctx.getImageData(0, 0, w, h).data;
  function signal(bottom) {
    let color = 0,
      bars = 0,
      band = 0;
    for (let j = 3; j < 87; j++) {
      let row = 0,
        changes = 0,
        prev = 0;
      for (let i = 10; i < 310; i++) {
        let k = ((bottom ? h - j - 1 : j) * w + (bottom ? w - i - 1 : i)) * 4;
        let R = v[k],
          G = v[k + 1],
          B = v[k + 2],
          Y = (R + G + B) / 3;
        if (Math.max(R, G, B) - Math.min(R, G, B) > 48 && Y < 205 && Y > 32 && j < 42) row++;
        if (i < 187 && i > 13 && Math.abs(Y - prev) > 13) changes++;
        prev = Y;
      }
      if (row > 175) color++;
      if (changes > 19) bars++;
      if (changes > 45) band++;
    }
    return { color, bars: bars + band };
  }
  let top = signal(false),
    bottom = signal(true);
  if (Math.max(top.color, bottom.color) > 7 && Math.abs(top.color - bottom.color) > 5)
    return { side: 'front', flip: bottom.color > top.color };
  if (Math.max(top.bars, bottom.bars) > 16 && Math.abs(top.bars - bottom.bars) > 13)
    return { side: 'back', flip: bottom.bars > top.bars };
  return { side: '', flip: false };
}

function tokens(res) {
  const txt = res.text.toUpperCase(),
    ids = new Set(),
    runs = [];
  for (let w of res.words || []) {
    let s = w.text.toUpperCase().replace(/\s/g, '');
    if (w.confidence > 60 && /^\d{8,16}$/.test(s)) ids.add(s);
    if (w.confidence > 50 && /^[A-Z]{1,3}\d{6,10}$/.test(s)) ids.add(s);
  }
  for (let line of txt.split('\n')) {
    let s = line.replace(/\s/g, '');
    if (!/[<]|IDIRQ|IRQ|^[A-Z]{3,}/.test(s)) continue;
    for (let v of s.match(/[A-Z0-9]{8,}/g) || []) runs.push(v);
  }
  return {
    ids: [...ids],
    runs,
    explicit: /\b(?:FRONT|BACK)\b/.test(txt),
    side: /\bBACK\b|IDIRQ|<<</.test(txt) ? 'back' : /\bFRONT\b/.test(txt) ? 'front' : '',
    kind: /RESIDEN|HOUSING/.test(txt) ? 'home' : 'id',
  };
}

function iraq(a) {
  const c = surface(300, 190),
    ctx = c.getContext('2d');
  ctx.drawImage(a, 0, 0, 300, 190);
  const v = ctx.getImageData(0, 0, 300, 190).data;
  function check(f) {
    let green = 0,
      blue = 0,
      dark = 0,
      lower = 0,
      stamp = 0,
      top = 0,
      mrz = 0;
    for (let y = 0; y < 190; y++) {
      let row = 0,
        last = 0;
      for (let x = 0; x < 300; x++) {
        let k = (f ? 56999 - y * 300 - x : y * 300 + x) * 4,
          R = v[k],
          G = v[k + 1],
          B = v[k + 2],
          L = (R + G + B) / 3;
        if (x > 88 && x < 206 && y > 56 && y < 142 && G - B > 21 && G > R - 5) green++;
        if (x > 242 && x < 291 && y > 25 && y < 80 && B - R > 28 && B - G > 8) blue++;
        if (x > 182 && x < 274 && y > 18 && y < 97 && B - R > 21 && B > G + 6) stamp++;
        if (x > 12 && x < 79 && y > 16 && y < 88 && L < 147) dark++;
        if (y > 88 && y < 154 && x > 12 && x < 85 && L < 150) lower++;
        if (x > 135 && x < 166 && y > 5 && y < 34 && R - B > 27 && G - B > 12) top++;
        if (y > 116 && y < 178 && x > 13 && x < 288 && Math.abs(L - last) > 9) row++;
        last = L;
      }
      if (row > 75) mrz++;
    }
    return { green, blue, dark, lower, stamp, top, mrz };
  }
  let t = check(false),
    b = check(true);
  if (Math.max(t.green, b.green) > 1700) {
    let front = Math.max(t.dark, b.dark) > 1400 && Math.max(t.stamp, b.stamp) < 1900;
    return { kind: 'home', side: front ? 'front' : 'back', flip: front ? b.dark > t.dark : b.stamp > t.stamp };
  }
  if (Math.max(t.blue, b.blue) > 310 && Math.max(t.top, b.top) > 95)
    return { kind: 'id', side: 'front', flip: b.blue > t.blue };
  if (Math.max(t.mrz, b.mrz) > 19 && Math.min(t.mrz, b.mrz) > 12 && Math.max(t.blue, b.blue) < 240)
    return { kind: 'id', side: 'back', flip: b.mrz > t.mrz + 6 };
  return null;
}

// Identify the Iraqi national card's visually distinct security patch relative to
// the rest of the card, including under a blue cast or uneven lighting.
function iraqFront(a) {
  let c = surface(300, 190),
    ctx = c.getContext('2d');
  ctx.drawImage(a, 0, 0, 300, 190);
  let v = ctx.getImageData(0, 0, 300, 190).data,
    base = [];
  for (let y = 38; y < 158; y += 3)
    for (let x = 88; x < 210; x += 3) {
      let i = (y * 300 + x) * 4;
      base.push(v[i + 2] - v[i]);
    }
  base.sort((a, b) => a - b);
  let chroma = base[Math.floor(base.length * 0.55)];
  function count(f) {
    let blue = 0,
      contrast = 0;
    for (let y = 19; y < 80; y++)
      for (let x = 237; x < 294; x++) {
        let i = (f ? 56999 - y * 300 - x : y * 300 + x) * 4,
          R = v[i],
          G = v[i + 1],
          B = v[i + 2],
          Y = (R + G + B) / 3;
        if (B - R > Math.max(23, chroma + 17) && B - G > 8 && Y < 185) blue++;
        if (B - R > 20 && B - G > 9 && Y < 115) contrast++;
      }
    return blue + contrast * 0.5;
  }
  let t = count(false),
    b = count(true);
  if (Math.max(t, b) > 235 && Math.max(t, b) > Math.min(t, b) * 2 + 80)
    return { kind: 'id', side: 'front', flip: b > t };
  return null;
}

async function processCard(c, lane = defaultOCR, readEnabled = $('read').checked) {
  let a = await source(c.img),
    other = turned(a),
    visual = iraq(a),
    front = iraqFront(a),
    iq = visual?.kind === 'home' ? visual : front || visual;
  c.ids = [];
  c.runs = [];
  const apply = (side, flip, kind, result) => {
    c.side = side;
    c.kind = kind;
    c.rot = flip ? 2 : 0;
    c.img = (flip ? other : a).toDataURL('image/jpeg', 0.97);
    if (result) {
      c.ids = result.ids;
      c.runs = result.runs;
    }
  };
  if (iq?.kind === 'home') {
    apply(iq.side, iq.flip, 'home');
    return;
  }
  if (!readEnabled) {
    let p = iq || layout(a);
    apply(p.side, p.flip, iq?.kind || 'other');
    return;
  }
  let guess = iq?.side === 'front' ? ['front', !!iq.flip] : ['back', iq?.side === 'back' ? !!iq.flip : layout(a).flip];
  // A national front and back have separate structured fields. Try the other
  // direction when the first read cannot establish the type/side.
  let plan =
    guess[0] === 'front'
      ? [guess, ['front', !guess[1]], ['back', guess[1]], ['back', !guess[1]]]
      : [guess, ['back', !guess[1]], ['front', guess[1]], ['front', !guess[1]]];
  for (let [side, flip] of plan) {
    let d = { ids: [], runs: [] };
    await readIraqi(d, flip ? other : a, side, lane);
    if ((side === 'back' && d.mrz) || (side === 'front' && d.ids.length)) {
      apply(side, flip, 'id', d);
      return;
    }
  }
  // Other documents are not treated as national identity cards by default.
  let ar = await identifyArabic(a, other, lane);
  if (ar) {
    apply(ar.side, ar.flip, ar.kind);
    return;
  }
  let pos = iq || layout(a),
    flip = !!pos.flip,
    r = await recognize(flip ? other : a, lane);
  if (!r.explicit) {
    let alt = await recognize(flip ? a : other, lane);
    if (alt.explicit || (!r.ids.length && alt.ids.length)) {
      r = alt;
      flip = !flip;
    }
  }
  apply(r.side || pos.side, flip, r.kind === 'home' ? 'home' : r.explicit ? 'other' : iq?.kind || 'other', r);
  c.review = !r.explicit || c.review;
}

async function identifyArabic(a, b, lane = defaultOCR) {
  let o = await getOCR(lane, 'ara');
  await o.setParameters({ tessedit_pageseg_mode: '11' });
  const normalize = (t) =>
    t
      .replace(/[أإآ]/g, 'ا')
      .replace(/ة/g, 'ه')
      .replace(/ى/g, 'ي')
      .replace(/[\u064b-\u065f]/g, '');
  for (let flip of [false, true]) {
    let c = flip ? b : a,
      kind = '',
      t = '';
    let rules = [
      ['home', /بطاقه السكن|مكتب معلومات|عنوان السكن/],
      ['military', /هويه عسكريه|وزاره الدفاع|القوات المسلحه|الرقم العسكري/],
      ['driver', /اجازه سوق|رخصه قياده|مديريه المرور/],
      ['voter', /بطاقه الناخب|مفوضيه الانتخابات/],
      ['student', /هويه طالب|هويه جامعيه/],
      ['work', /هويه موظف|هويه منتسب/],
      ['civil', /هويه الاحوال|شهاده الجنسيه/],
      ['food', /بطاقه تموينيه|وزاره التجاره/],
      ['id', /البطاقه الوطنيه/],
    ];
    for (let [psm, region] of [
      [11, null],
      [6, [0.015, 0.005, 0.97, 0.43]],
      [7, [0.03, 0.03, 0.94, 0.245]],
    ]) {
      await o.setParameters({ tessedit_pageseg_mode: String(psm) });
      let img = region ? ocrRegion(c, region, 1350, 0) : c;
      let r = (await o.recognize(ocrInput(img))).data;
      t +=
        ' ' +
        normalize(r.text)
          .replace(/[^\u0600-\u06ff\s]/g, ' ')
          .replace(/\s+/g, ' ');
      let compact = t.replace(/\s/g, '');
      for (let [key, re] of rules) {
        if (re.test(t) || new RegExp(re.source.replace(/ /g, '')).test(compact)) {
          kind = key;
          break;
        }
      }
      if (kind) break;
    }
    if (kind) {
      let side = /الاسم|اسم رب|فصيله الدم/.test(t)
        ? 'front'
        : /تاريخ النفاذ|تاريخ الاصدار|التسلسل/.test(t)
          ? 'back'
          : '';
      return { kind, side, flip };
    }
  }
  return null;
}

// Normalize contrast per field, not the original card: OCR may use a
// high-contrast copy while export preserves the colour and all originals.
function ocrRegion(im, rect, target = 1500, mode = 0) {
  let [x, y, w, h] = rect,
    a = surface(w * target, (h * target * im.height) / im.width),
    ctx = a.getContext('2d');
  ctx.drawImage(im, x * im.width, y * im.height, w * im.width, h * im.height, 0, 0, a.width, a.height);
  let z = ctx.getImageData(0, 0, a.width, a.height),
    p = z.data,
    W = a.width,
    H = a.height,
    gray = new Float32Array(W * H),
    hist = new Uint32Array(256),
    S = W + 1,
    I = mode === 0 ? null : new Float64Array((W + 1) * (H + 1));
  for (let Y = 0; Y < H; Y++) {
    let sum = 0;
    for (let X = 0; X < W; X++) {
      let i = Y * W + X,
        q = i * 4,
        v = mode === 2 ? (p[q] * 2 + p[q + 1]) / 3 : (p[q] + 2 * p[q + 1] + p[q + 2]) / 4;
      gray[i] = v;
      hist[Math.round(v)]++;
      if (I) {
        sum += v;
        I[(Y + 1) * S + X + 1] = I[Y * S + X + 1] + sum;
      }
    }
  }
  let lo = 0,
    hi = 255,
    n = 0;
  while (lo < 254 && (n += hist[lo]) < W * H * 0.035) lo++;
  n = 0;
  while (hi > 0 && (n += hist[hi]) < W * H * 0.025) hi--;
  let R = Math.max(8, Math.round(H * 0.28));
  for (let Y = 0; Y < H; Y++)
    for (let X = 0; X < W; X++) {
      let i = Y * W + X;
      if (mode === 0) {
        let v = Math.max(0, Math.min(255, ((gray[i] - lo) * 255) / Math.max(35, hi - lo)));
        p[4 * i] = p[4 * i + 1] = p[4 * i + 2] = v;
        continue;
      }
      let l = Math.max(0, X - R),
        r = Math.min(W, X + R + 1),
        t = Math.max(0, Y - R),
        b = Math.min(H, Y + R + 1),
        mean = (I[b * S + r] - I[b * S + l] - I[t * S + r] + I[t * S + l]) / ((r - l) * (b - t));
      let v =
        mode === 1
          ? gray[i] < mean - Math.max(7, (hi - lo) * 0.1)
            ? 0
            : 255
          : mode === 2
            ? 225 + (gray[i] - mean) * 3.4
            : Math.max(0, Math.min(255, ((gray[i] - lo) * 255) / Math.max(35, hi - lo)));
      p[4 * i] = p[4 * i + 1] = p[4 * i + 2] = v;
    }
  ctx.putImageData(z, 0, 0);
  return a;
}

function mrzFields(line) {
  let s = line
      .toUpperCase()
      .replace(/[^A-Z0-9<]/g, '')
      .split('<')[0],
    n = s.length;
  // TD1: prefix + document number + check digit + personal number.
  const digits = (t) =>
    t.replace(/[OQD]/g, '0').replace(/[IL]/g, '1').replace(/S/g, '5').replace(/B/g, '8').replace(/Z/g, '2');
  let start = s.search(/I[D0O]I[RPA][Q0OG]/);
  if (start < 0) start = s.indexOf('IRQ') - 2;
  if (start < 0 || start > 4) return null;
  s = s.slice(start);
  if (s.length < 25 || s.length > 32) return null;
  let sn = s.slice(5, 14),
    check = digits(s[14]),
    id = digits(s.slice(-12));
  let serial = sn.replace(/^([A-Z]{1,2})([A-Z0-9]+)$/, (m, pre, tail) => pre + digits(tail));
  // A second letter is optional; recover it only if the source actually contained one.
  if (!/^[A-Z]{1,2}\d{7,8}$/.test(serial)) serial = sn;
  if (!/^\d{12}$/.test(id)) return null;
  function digit(t) {
    return (
      [...t].reduce(
        (sum, c, i) => sum + (c === '<' ? 0 : /\d/.test(c) ? +c : c.charCodeAt(0) - 55) * [7, 3, 1][i % 3],
        0,
      ) % 10
    );
  }
  let valid = s.length === 27 && /^[A-Z]{1,2}\d{7,8}$/.test(serial) && String(digit(serial)) === check;
  return { id, serial: valid ? serial : '', raw: s, valid };
}

async function readIraqi(c, im, side, lane = defaultOCR) {
  let o = await getOCR(lane, 'eng');
  c.ids = [];
  c.runs = [];
  async function region(rect, psm, white, mode = 0, target = 1500) {
    let a = ocrRegion(im, rect, target, mode);
    await o.setParameters({ tessedit_pageseg_mode: String(psm), tessedit_char_whitelist: white });
    return (await o.recognize(ocrInput(a))).data.text.toUpperCase();
  }
  try {
    if (side === 'front') {
      let sn = '',
        ni = '';
      for (let [box, psm, mode] of [
        [[0.29, 0.235, 0.44, 0.153], 6, 0],
        [[0.31, 0.267, 0.42, 0.105], 7, 2],
        [[0.28, 0.21, 0.47, 0.18], 11, 1],
      ]) {
        let r = await region(box, psm, '0123456789', mode);
        let v = r.match(/\b\d{12}\b/)?.[0] || r.replace(/\s/g, '');
        if (/^\d{12}$/.test(v)) {
          if (!c.ids.includes(v)) c.ids.push(v);
          ni = v;
        }
      }
      for (let [box, mode] of [
        [[0.008, 0.857, 0.342, 0.136], 0],
        [[0.005, 0.84, 0.37, 0.15], 2],
        [[0.009, 0.867, 0.342, 0.123], 1],
      ]) {
        let v = (await region(box, 7, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', mode)).replace(/\s/g, '');
        if (/^[A-Z]{1,2}\d{7,8}$/.test(v)) {
          sn = v;
          if (!c.ids.includes(v)) c.ids.push(v);
          break;
        }
      }
    } else {
      let variants = [
        [[0.01, 0.6, 0.98, 0.37], 6, 0],
        [[0.012, 0.637, 0.976, 0.127], 7, 2],
        [[0.009, 0.62, 0.982, 0.16], 7, 1],
        [[0.008, 0.6, 0.984, 0.37], 6, 2],
      ];
      for (let [box, psm, mode] of variants) {
        let r = await region(box, psm, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<', mode, 1850);
        for (let line of r.split('\n')) {
          let fld = mrzFields(line.replace(/\s/g, ''));
          if (!fld) continue;
          c.mrz = true;
          if (!c.ids.includes(fld.id)) c.ids.push(fld.id);
          if (fld.serial && !c.ids.includes(fld.serial)) c.ids.push(fld.serial);
          if (!c.runs.includes(fld.raw)) c.runs.push(fld.raw);
          if (fld.valid) break;
        }
        if (c.mrz && c.ids.some((v) => /^[A-Z]/.test(v))) break;
      }
      if (c.mrz && !c.ids.some((v) => /^[A-Z]/.test(v)))
        for (let [box, mode] of [
          [[0.49, 0.63, 0.4, 0.135], 2],
          [[0.49, 0.64, 0.41, 0.13], 0],
        ]) {
          let v = (await region(box, 7, '0123456789', mode, 1850)).replace(/\s/g, '');
          if (/^\d{12}$/.test(v) && !c.ids.includes(v)) c.ids.push(v);
        }
    }
  } finally {
    await o.setParameters({ tessedit_char_whitelist: '' });
  }
}
