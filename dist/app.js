// واجهة المستخدم وحالة المعاملة. / UI and transaction state.
// rows: [{ c: [front, back], k: kind, w, h: millimetres, suggest, provisional, checked }]
// Call remember() before any change the user should be able to undo.

const $ = (id) => document.getElementById(id),
  sizes = {
    id: [85.6, 54, 'البطاقة الوطنية'],
    home: [91, 60, 'بطاقة السكن'],
    military: [85.6, 54, 'هوية عسكرية'],
    driver: [85.6, 54, 'إجازة سوق'],
    voter: [85.6, 54, 'بطاقة الناخب'],
    student: [85.6, 54, 'هوية طالب'],
    work: [85.6, 54, 'هوية وظيفية'],
    civil: [85.6, 54, 'هوية أحوال / جنسية'],
    other: [85.6, 54, 'نوع غير محدد'],
    food: [43, 60, 'تموينية (قياس يدوي)'],
    custom: [90, 60, 'قياس مخصص'],
  };
let rows = [],
  page = 0,
  target = null,
  moving = null,
  busy = false,
  timer,
  epoch = 0,
  progressValue = 0,
  duplicateStash = [],
  nativeDrag = null,
  missingNext = null;
let enhancementMode = 1,
  touchDrag = null,
  ignoreTouchClick = null;
const CARD_DRAG = 'application/x-mohammed-card';
const exportURLs = new Set();
function progress(p, stage, detail) {
  progressValue = Math.max(progressValue, Math.min(100, p));
  $('meterFill').style.transform = 'scaleX(' + progressValue / 100 + ')';
  $('meter').setAttribute('aria-valuenow', Math.round(progressValue));
  $('progressPercent').textContent = Math.round(progressValue) + '%';
  $('progressStage').textContent = stage;
  $('progressDetail').textContent = detail;
}
function setBusy(value) {
  if (value) cancelCardDrag();
  busy = value;
  $('drop').inert = value;
  document.querySelector('.opt').inert = value;
  $('review').inert = value;
  $('printing').inert = value;
  $('resetBtn').disabled = value;
}
function tell(s, canUndo = false) {
  $('toast').hidden = false;
  $('toastText').textContent = s;
  $('toastUndo').hidden = !canUndo;
  clearTimeout(timer);
  timer = setTimeout(() => ($('toast').hidden = true), canUndo ? 8000 : 4200);
}

// In-page confirmation: native confirm() is blocked in embedded/installed views.
function ask(title, text, yes) {
  return new Promise((resolve) => {
    $('askTitle').textContent = title;
    $('askText').textContent = text;
    $('askYes').textContent = yes;
    let answer = false;
    $('askYes').onclick = () => {
      answer = true;
      $('ask').close();
    };
    $('askNo').onclick = () => $('ask').close();
    $('ask').onclose = () => resolve(answer);
    $('ask').showModal();
  });
}

// Undo. Each entry keeps the row order, row fields and card fields. Images are
// immutable strings, so an entry holds references rather than copies.
const UNDO_LIMIT = 20;
let undoStack = [];
function remember() {
  const cards = new Set([...rows.flatMap((r) => r.c).filter(Boolean), ...duplicateStash]);
  undoStack.push({
    rows: rows.map((r) => [r, { ...r, c: r.c.slice() }]),
    cards: [...cards].map((c) => [c, { ...c }]),
    stash: duplicateStash.slice(),
  });
  if (undoStack.length > UNDO_LIMIT) undoStack.shift();
}
function restoreFields(target, saved) {
  for (const k of Object.keys(target)) if (!(k in saved)) delete target[k];
  Object.assign(target, saved);
}
function undo() {
  if (busy || !undoStack.length) return;
  cancelCardDrag();
  const last = undoStack.pop();
  for (const [c, saved] of last.cards) restoreFields(c, saved);
  for (const [r, saved] of last.rows) restoreFields(r, { ...saved, c: saved.c.slice() });
  rows = last.rows.map(([r]) => r);
  duplicateStash = last.stash;
  moving = null;
  render();
  tell('تم التراجع');
}

// Nothing is stored on disk, so closing or refreshing would lose the transaction.
window.addEventListener('beforeunload', (e) => {
  if (rows.some((r) => r.c.some(Boolean))) {
    e.preventDefault();
    e.returnValue = '';
  }
});
function addRow(kind) {
  if (busy) return;
  remember();
  add();
  if (kind) setKind(rows.length - 1, kind, false);
}
function cleanRows() {
  if (busy) return;
  remember();
  rows = rows.filter((r) => r.c.some(Boolean));
  moving = null;
  render();
}
function add(a = null, b = null) {
  let k = a?.kind || b?.kind || 'id';
  if (!sizes[k]) k = 'other';
  rows.push({ c: [a, b], k, w: sizes[k][0], h: sizes[k][1] });
  if (!busy) render();
}
async function resetAll(force = false) {
  if (busy) return tell('انتظر اكتمال المعالجة');
  if (
    rows.length &&
    !force &&
    !(await ask('تبدأ معاملة جديدة؟', 'صور وبيانات المعاملة الحالية راح تنمسح من التطبيق وما ترجع.', 'امسح وابدأ'))
  )
    return;
  if (busy) return;
  setBusy(true);
  epoch++;
  rows = [];
  undoStack = [];
  duplicateStash = [];
  moving = null;
  nativeDrag = null;
  missingNext = null;
  target = null;
  page = 0;
  $('largePreview').replaceChildren();
  $('printRoot').replaceChildren();
  editing = null;
  pts = null;
  rot = 0;
  drag = -1;
  selected = [];
  chosenRow = 0;
  original.onload = null;
  original.onerror = null;
  original.removeAttribute('src');
  $('enlarged').removeAttribute('src');
  canvas.width = canvas.height = 1;
  for (const id of ['files', 'camera']) $(id).value = '';
  for (const d of document.querySelectorAll('dialog')) if (d.open) d.close();
  $('anyway').onclick = null;
  for (const id of ['warnings', 'which', 'rowTitle', 'degree']) $(id).textContent = '';
  for (const url of exportURLs) URL.revokeObjectURL(url);
  exportURLs.clear();
  $('status').textContent = '';
  $('meter').hidden = true;
  progressValue = 0;
  progress(0, 'جاري تجهيز المحرك', '');
  clearTimeout(timer);
  $('toast').hidden = true;
  render();
  try {
    await closeOCR(defaultOCR);
  } finally {
    setBusy(false);
    tell('تم مسح المعاملة. المكتبات جاهزة للاستخدام التالي.');
  }
}
function choose(i = null, j = null) {
  if (busy) return;
  target = i === null ? null : [i, j];
  $('files').multiple = true;
  $('files').click();
}
$('files').onchange = (e) => {
  const dest = target;
  target = null;
  loadFiles([...e.target.files], dest);
  e.target.value = '';
};
function slotTarget(el) {
  let slot = el?.closest?.('.slot');
  return slot ? [Number(slot.dataset.row), Number(slot.dataset.face)] : null;
}
function activeDragOrigin() {
  return nativeDrag || touchDrag?.origin;
}
function dragTarget(el, origin = activeDragOrigin()) {
  return el?.closest?.(origin?.type === 'row' ? '.row[data-index]' : '.slot') || null;
}
function dropDestination(el, origin = activeDragOrigin()) {
  return origin?.type === 'row' ? Number(el?.closest?.('.row[data-index]')?.dataset.index) : slotTarget(el);
}
function clearDrag() {
  document
    .querySelectorAll('.drag-over,.row-drop-before,.row-drop-after')
    .forEach((el) => el.classList.remove('drag-over', 'row-drop-before', 'row-drop-after'));
  $('drop').classList.remove('dragging');
}
function highlightTarget(el, origin = activeDragOrigin()) {
  clearDrag();
  if (!el) return;
  if (origin?.type === 'row') {
    const from = rows.indexOf(origin.row),
      to = Number(el.dataset.index);
    if (from < 0 || from === to) return;
    el.classList.add('drag-over', from > to ? 'row-drop-before' : 'row-drop-after');
  } else el.classList.add('drag-over');
}
function highlightDragAt(x, y) {
  highlightTarget(dragTarget(document.elementFromPoint(x, y)));
}
function scrollEdges() {
  const h = window.innerHeight,
    head = document.querySelector('.top')?.getBoundingClientRect(),
    bar = document.querySelector('.toolbar')?.getBoundingClientRect();
  const top = Math.max(0, Math.min(h * 0.25, head?.bottom || 0));
  // The export bar only covers content while it is docked (narrow screens).
  const docked = bar && bar.height && getComputedStyle(document.querySelector('.toolbar')).position === 'fixed';
  const bottom = docked ? Math.max(top + 100, bar.top) : h;
  return [top, bottom];
}
const dragScroll = CardDragScroll.create({
  active: () => !busy && (!!nativeDrag || !!touchDrag?.active),
  edges: scrollEdges,
  scroll: (pixels) => {
    document.scrollingElement.scrollTop += pixels;
  },
  highlight: highlightDragAt,
});
function beginCardDrag() {
  document.documentElement.classList.add('card-dragging');
}
function endDrag() {
  nativeDrag = null;
  dragScroll.stop();
  clearDrag();
  document.documentElement.classList.remove('card-dragging');
  document.querySelectorAll('.pick').forEach((el) => el.classList.remove('pick'));
}
function cancelCardDrag() {
  const wasDragging = !!nativeDrag || !!touchDrag?.active;
  if (touchDrag) {
    clearTimeout(touchDrag.timer);
    touchDrag.ghost?.remove();
    touchDrag = null;
  }
  if (wasDragging) endDrag();
  else dragScroll.stop();
}
function finishCardDrop(origin, dest) {
  cancelCardDrag();
  moving = null;
  if (busy) return;
  if (origin) {
    const i = rows.indexOf(origin.row);
    if (origin.type === 'row') {
      if (i >= 0 && Number.isInteger(dest) && rows[dest]) {
        moveRowTo(i, dest);
        return;
      }
    } else if (dest && i >= 0 && rows[i].c[origin.face] === origin.card) {
      swap(i, origin.face, ...dest);
      return;
    }
  }
  render();
}
document.ondragover = (e) => {
  e.preventDefault();
  if (busy) return;
  const destination = dragTarget(e.target, nativeDrag),
    internal = !!nativeDrag || [...e.dataTransfer.types].includes(CARD_DRAG),
    files = [...e.dataTransfer.types].includes('Files');
  if (nativeDrag) dragScroll.update(e.clientX, e.clientY);
  if (destination && (internal || files)) {
    highlightTarget(destination, nativeDrag);
    e.dataTransfer.dropEffect = internal ? 'move' : 'copy';
  } else if (files && !internal) {
    clearDrag();
    $('drop').classList.add('dragging');
    e.dataTransfer.dropEffect = 'copy';
  } else {
    clearDrag();
    e.dataTransfer.dropEffect = 'none';
  }
};
document.ondragleave = (e) => {
  let el = dragTarget(e.target);
  if (el && !el.contains(e.relatedTarget)) el.classList.remove('drag-over', 'row-drop-before', 'row-drop-after');
  if (!e.relatedTarget) {
    clearDrag();
    if (e.clientX <= 0 || e.clientY <= 0 || e.clientX >= innerWidth || e.clientY >= innerHeight) dragScroll.stop();
  }
};
document.ondrop = (e) => {
  e.preventDefault();
  dragScroll.stop();
  clearDrag();
  if (busy) {
    cancelCardDrag();
    return;
  }
  const dest = slotTarget(e.target),
    dt = e.dataTransfer;
  // Brave/Chromium can include a file or URI in a native image drag.
  // An internal drag is always a move/swap, never a new upload.
  if (nativeDrag || [...dt.types].includes(CARD_DRAG)) {
    finishCardDrop(nativeDrag, dropDestination(e.target, nativeDrag));
    return;
  }
  if (dt.files.length) {
    moving = null;
    loadFiles([...dt.files], dest && !rows[dest[0]]?.c[dest[1]] ? dest : null);
    return;
  }
  moving = null;
  render();
};
document.onpaste = (e) => {
  if (e.clipboardData.files.length && !busy) {
    e.preventDefault();
    loadFiles([...e.clipboardData.files]);
  }
};
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && (moving || nativeDrag || touchDrag)) {
    cancelCardDrag();
    moving = null;
    render();
  }
});
window.addEventListener('blur', cancelCardDrag);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) cancelCardDrag();
});

// Touch: a short press still opens the card and swiping normally still scrolls.
// A stationary long press starts a real move; the finger can then trigger edge scrolling.
function touchPoint(e, id) {
  return Array.from(e.changedTouches).find((t) => t.identifier === id);
}
function placeGhost(d, x, y) {
  d.ghost.style.left = x + 'px';
  d.ghost.style.top = y + 'px';
}
$('list').addEventListener(
  'touchstart',
  (e) => {
    if (busy || nativeDrag || e.touches.length !== 1) {
      if (touchDrag) cancelCardDrag();
      return;
    }
    const handle = e.target.closest?.('.row-handle'),
      img = e.target.closest?.('.slot img'),
      pos = slotTarget(img);
    let origin, el;
    if (handle) {
      const row = rows[Number(handle.dataset.index)];
      if (!row) return;
      origin = { type: 'row', row };
      el = handle;
    } else {
      if (!pos || !img) return;
      const [i, j] = pos,
        card = rows[i]?.c[j];
      if (!card) return;
      origin = { row: rows[i], face: j, card };
      el = img;
    }
    const t = e.changedTouches[0],
      d = { id: t.identifier, x: t.clientX, y: t.clientY, origin, active: false, el };
    if (touchDrag) cancelCardDrag();
    touchDrag = d;
    d.timer = setTimeout(() => {
      if (touchDrag !== d || busy || !el.isConnected) return;
      d.active = true;
      moving = null;
      beginCardDrag();
      el.closest(origin.type === 'row' ? '.row' : '.slot').classList.add('pick');
      if (origin.type === 'row') {
        d.ghost = document.createElement('div');
        d.ghost.className = 'touch-row-ghost';
        const label = document.createElement('b');
        label.textContent = 'السطر ' + (rows.indexOf(origin.row) + 1);
        d.ghost.append(label);
        for (const c of origin.row.c) {
          const thumb = document.createElement(c ? 'img' : 'span');
          if (c) {
            thumb.src = c.img;
            thumb.alt = '';
          } else thumb.textContent = '—';
          d.ghost.append(thumb);
        }
      } else {
        d.ghost = document.createElement('img');
        d.ghost.className = 'touch-card-ghost';
        d.ghost.src = origin.card.img;
        d.ghost.alt = '';
      }
      d.ghost.setAttribute('aria-hidden', 'true');
      document.body.append(d.ghost);
      placeGhost(d, d.x, d.y);
      highlightDragAt(d.x, d.y);
      dragScroll.update(d.x, d.y);
    }, 300);
  },
  { passive: true },
);
document.addEventListener(
  'touchmove',
  (e) => {
    const d = touchDrag;
    if (!d) return;
    if (e.touches.length !== 1) {
      cancelCardDrag();
      return;
    }
    const t = touchPoint(e, d.id);
    if (!t) return;
    if (!d.active) {
      if (Math.hypot(t.clientX - d.x, t.clientY - d.y) > 9) cancelCardDrag();
      return;
    }
    if (e.cancelable) e.preventDefault();
    d.x = t.clientX;
    d.y = t.clientY;
    placeGhost(d, d.x, d.y);
    highlightDragAt(d.x, d.y);
    dragScroll.update(d.x, d.y);
  },
  { passive: false },
);
document.addEventListener(
  'touchend',
  (e) => {
    const d = touchDrag;
    if (!d) return;
    const t = touchPoint(e, d.id);
    if (!t) return;
    if (!d.active) {
      cancelCardDrag();
      return;
    }
    if (e.cancelable) e.preventDefault();
    ignoreTouchClick = { x: t.clientX, y: t.clientY, until: performance.now() + 500 };
    finishCardDrop(d.origin, dropDestination(document.elementFromPoint(t.clientX, t.clientY), d.origin));
  },
  { passive: false },
);
document.addEventListener(
  'touchcancel',
  () => {
    if (touchDrag) cancelCardDrag();
  },
  { passive: true },
);
document.addEventListener('contextmenu', (e) => {
  if (touchDrag && e.target.closest?.('.slot img,.row-handle')) e.preventDefault();
});
document.addEventListener(
  'click',
  (e) => {
    const p = ignoreTouchClick;
    if (p && performance.now() < p.until && Math.hypot(e.clientX - p.x, e.clientY - p.y) < 25) {
      e.preventDefault();
      e.stopImmediatePropagation();
      ignoreTouchClick = null;
    }
  },
  true,
);
async function demo() {
  let generation = epoch;
  try {
    let r = await fetch('sample.jpg');
    if (!r.ok) throw Error('sample');
    let f = await r.blob();
    if (generation !== epoch || busy) return;
    $('read').checked = true;
    loadFiles([f]);
  } catch {
    tell('تعذر تحميل المثال، جرّب مرة أخرى');
  }
}
function data(f) {
  return new Promise((resolve, reject) => {
    let r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = reject;
    r.readAsDataURL(f);
  });
}
async function loadFiles(files, dest = null) {
  if (busy || !files.length) return;
  setBusy(true);
  moving = null;
  const read = $('read').checked,
    auto = $('auto').checked,
    sharpen = $('sharpen').checked;
  $('meter').hidden = false;
  progressValue = 0;
  $('meterFill').style.transform = 'scaleX(0)';
  $('status').textContent = '';
  progress(3, 'جاري تجهيز المحرك', 'قد يستغرق تحميل المكتبات أول مرة بعض الوقت.');
  try {
    const result = await runLocalBatch(
      files,
      async (f) => {
        if (f.size > 25 * 1024 ** 2) throw Error('file size');
        let raw = await data(f),
          src = raw;
        if (f.size > 3200000) src = (await source(raw)).toDataURL('image/jpeg', 0.97);
        let found = await api('scan', { src, auto });
        for (let c of found) Object.assign(c, { src, rot: 0, enhance: false, ids: [] });
        return found;
      },
      {
        read,
        sharpen,
        enhancement: enhancementMode,
        onProgress: ({ scanned, detected, processed, total, lanes }) => {
          const done = 3 + (24 * scanned) / Math.max(1, total) + (68 * processed) / Math.max(1, total, detected);
          progress(
            Math.min(95, done),
            scanned < total ? 'قص وتحليل المستمسكات' : 'تحليل وتوضيح الصور',
            'تم قص ' +
              scanned +
              ' من ' +
              total +
              ' • معالجة ' +
              processed +
              ' من ' +
              detected +
              ' • ' +
              lanes +
              ' مسار',
          );
        },
      },
    );
    let { cards, failed: fail, errors, elapsed } = result;
    progress(97, 'ترتيب النتائج', 'جاري تجهيز المعاينة');
    // Mark the extracted content rather than the input file; front and back
    // in one photograph stay separate. Retain removed duplicates for explicit undo.
    const filtered = await CardDuplicates.filter(cards, rows.flatMap((r) => r.c).filter(Boolean));
    const byNumber = dropSameNumber(filtered.unique, rows.flatMap((r) => r.c).filter(Boolean));
    let clean = byNumber.unique;
    const removed = [...filtered.duplicates, ...byNumber.duplicates];
    remember();
    duplicateStash.push(...removed);
    if (dest && clean.length && rows[dest[0]] && !rows[dest[0]].c[dest[1]]) {
      let r = rows[dest[0]],
        side = dest[1] ? 'back' : 'front';
      let candidates = clean.filter(
        (c) => c.side === side && (!r.c[1 - dest[1]] || !pairProblem(...(dest[1] ? [r.c[0], c] : [c, r.c[1]]))),
      );
      let c = candidates.length === 1 ? candidates[0] : clean.length === 1 ? clean[0] : null;
      if (c) {
        let pair = r.c.slice();
        pair[dest[1]] = c;
        let reason = pairProblem(...pair);
        if (!reason && (!c.side || c.side === side)) {
          r.c = pair;
          if (!pair[1 - dest[1]] && sizes[c.kind])
            Object.assign(r, { k: c.kind, w: sizes[c.kind][0], h: sizes[c.kind][1] });
          r.provisional = false;
          r.suggest = !!(pair[0] && pair[1] && shared(...pair));
          r.checked = null;
          clean = clean.filter((x) => x !== c);
        } else tell('الوجه أو النوع مختلف؛ أبقيت المستمسك في سطر مستقل للمراجعة');
      }
    }
    organize(clean);
    render();
    progress(100, 'اكتملت المعالجة', 'النتائج جاهزة للمراجعة');
    await new Promise((r) => setTimeout(r, 280));
    $('status').textContent =
      'الصور المستخرجة: ' +
      cards.length +
      ' • الأزواج المقترحة بالمعاملة: ' +
      rows.filter((r) => r.suggest).length +
      ' • الزمن: ' +
      (elapsed / 1000).toFixed(1) +
      ' ث' +
      (removed.length ? ' • استبعدت ' + removed.length + ' صورة متكررة' : '') +
      (fail ? ' • صور تعذرت قراءتها: ' + fail : '') +
      (errors ? ' • تعذرت قراءة الأرقام لبعض البطاقات' : '');
  } catch (e) {
    tell('تعذرت معالجة الدفعة، حاول رفعها مرة أخرى.');
    console.error(e?.message || 'batch failed');
  } finally {
    $('meter').hidden = true;
    setBusy(false);
  }
}
function swap(i, j, k, l) {
  if (busy) return;
  let a = rows[i],
    b = rows[k];
  if (!a || !b || (!a.c[j] && !b.c[l])) {
    moving = null;
    render();
    return;
  }
  if (i === k && j === l) {
    moving = null;
    render();
    return;
  }
  remember();
  const emptyA = !a.c.some(Boolean),
    emptyB = !b.c.some(Boolean),
    metaA = { k: a.k, w: a.w, h: a.h },
    metaB = { k: b.k, w: b.w, h: b.h };
  [a.c[j], b.c[l]] = [b.c[l], a.c[j]];
  if (emptyA && a.c.some(Boolean)) Object.assign(a, metaB);
  if (emptyB && b.c.some(Boolean)) Object.assign(b, metaA);
  a.suggest = b.suggest = false;
  a.provisional = b.provisional = false;
  moving = null;
  render();
}
function move(i, j) {
  if (moving) swap(...moving, i, j);
  else {
    moving = [i, j];
    render();
    tell('اضغط الخانة المطلوبة، أو نفس الصورة للإلغاء');
  }
}
function moveRowTo(i, k) {
  if (busy || !Number.isInteger(i) || !Number.isInteger(k) || !rows[i] || !rows[k]) return;
  if (i !== k) {
    remember();
    const [row] = rows.splice(i, 1);
    rows.splice(k, 0, row);
  }
  moving = null;
  render();
}
function reorder(i, n) {
  moveRowTo(i, i + n);
}
function removeRow(i) {
  if (busy || !rows[i]) return;
  remember();
  rows.splice(i, 1);
  moving = null;
  render();
  tell('انحذف السطر ' + (i + 1), true);
}
function setKind(i, k, record = true) {
  if (!rows[i] || !sizes[k]) return;
  if (record) remember();
  Object.assign(rows[i], { k, w: sizes[k][0], h: sizes[k][1] });
  if (!busy) render();
}
let selected = [],
  chosenRow = 0;
function rowOptions(i) {
  if (busy) return;
  chosenRow = i;
  $('rowTitle').textContent =
    'السطر ' + (i + 1) + ' • ' + sizes[rows[i].k][2] + ' • ' + rows[i].w + ' × ' + rows[i].h + ' ملم';
  $('rowMenu').showModal();
}
function inspect(i, j) {
  if (moving) return move(i, j);
  if (!rows[i].c[j]) return choose(i, j);
  selected = [i, j];
  $('which').textContent = (j ? 'الظهر' : 'الوجه') + ' • ' + (i + 1);
  $('compare').textContent = rows[i].c[j].enhance ? 'عرض الأصل' : 'توضيح الصورة';
  $('enlarged').src = rows[i].c[j].img;
  $('actions').showModal();
}
async function compareView() {
  let [i, j] = selected,
    c = rows[i].c[j],
    generation = epoch;
  $('compare').disabled = true;
  try {
    await enhanced(c, !c.enhance, c.enhanceMode || enhancementMode);
    if (generation !== epoch) return;
    $('enlarged').src = c.img;
    $('compare').textContent = c.enhance ? 'عرض الأصل' : 'توضيح الصورة';
    render();
  } finally {
    $('compare').disabled = false;
  }
}
function action(fn) {
  $('actions').close();
  $('enlarged').removeAttribute('src');
  fn(...selected);
}
async function rotateOne(i, j, step = 1) {
  if (busy) return;
  let c = rows[i]?.c[j];
  if (!c) return;
  remember();
  setBusy(true);
  try {
    let rot = (c.rot + step + 4) % 4;
    let { img } = await api('crop', { src: c.src, p: c.p, rot, enhance: false });
    Object.assign(c, { img, rot, base: img });
    await enhanced(c, c.enhance, c.enhanceMode || enhancementMode);
    render();
  } catch {
    undoStack.pop();
    tell('تعذر تدوير المستمسك');
  } finally {
    setBusy(false);
  }
}
function clearSlot(i, j) {
  if (busy || !rows[i]?.c[j]) return;
  const row = rows[i];
  cancelCardDrag();
  remember();
  row.c[j] = null;
  moving = null;
  if (!row.c.some(Boolean)) rows.splice(i, 1);
  else {
    row.suggest = false;
    row.provisional = false;
  }
  render();
  tell(j ? 'انحذف الظهر' : 'انحذف الوجه', true);
}
const ICONS = {
  cw: '<path d="M20 11a8 8 0 1 0-2.3 6.3"/><path d="M20 4v7h-7"/>',
  ccw: '<path d="M4 11a8 8 0 1 1 2.3 6.3"/><path d="M4 4v7h7"/>',
  crop: '<path d="M7 2v15h15M2 7h15v15"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  up: '<path d="M6 15l6-6 6 6"/>',
  down: '<path d="M6 9l6 6 6-6"/>',
  more: '<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3.5"/>',
};
const icon = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;

function slot(c, i, j) {
  const x = i + ',' + j,
    label = j ? 'الظهر' : 'الوجه',
    classes = ['slot', moving?.join(',') === x && 'pick', !c && rows[i].c[1 - j] && 'missing-side'];
  const tool = (name, title, call) =>
    `<button title="${title}" aria-label="${title}" onclick="${call}">${icon(name)}</button>`;
  const bar = `<div class="card-bar"><span class="face">${label}</span>${
    c
      ? `<div class="card-actions" role="group" aria-label="أدوات ${label}">
${tool('cw', 'تدوير يميناً', `rotateOne(${x},1)`)}${tool('ccw', 'تدوير يساراً', `rotateOne(${x},-1)`)}
${tool('crop', 'قص وتعديل الزوايا', `edit(${x})`)}${tool('trash', 'حذف ' + label, `clearSlot(${x})`)}</div>`
      : ''
  }</div>`;
  const body = c
    ? `<img draggable="true" alt="${label} ${i + 1}" tabindex="0" role="button" src="${c.img}"
 onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();inspect(${x})}"
 ondragstart="startDrag(event,${x})" ondragend="endDrag()" onclick="inspect(${x})">`
    : `<button class="missing" onclick="inspect(${x})"><b>${moving ? 'انقل إلى هنا' : 'أضف ' + label}</b><small>اختار صورة أو اسحب بطاقة</small></button>`;
  return `<div class="${classes.filter(Boolean).join(' ')}" data-row="${i}" data-face="${j}" style="--ratio:${rows[i].w}/${rows[i].h}">${body}${bar}</div>`;
}
function startDrag(e, i, j) {
  if (busy || touchDrag || !rows[i]?.c[j]) {
    e.preventDefault();
    return;
  }
  moving = null;
  nativeDrag = { row: rows[i], face: j, card: rows[i].c[j] };
  e.dataTransfer.clearData();
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData(CARD_DRAG, 'move');
  e.currentTarget.closest('.slot').classList.add('pick');
  beginCardDrag();
}
function startRowDrag(e, i) {
  if (busy || touchDrag || !rows[i]) {
    e.preventDefault();
    return;
  }
  moving = null;
  nativeDrag = { type: 'row', row: rows[i] };
  e.dataTransfer.clearData();
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData(CARD_DRAG, 'row');
  const handle = e.currentTarget,
    row = handle.closest('.row'),
    r = row.getBoundingClientRect(),
    h = handle.getBoundingClientRect();
  e.dataTransfer.setDragImage(row, Math.round(h.left - r.left + h.width / 2), Math.round(h.top - r.top + h.height / 2));
  row.classList.add('pick');
  beginCardDrag();
}
function copyCard(i, j) {
  let r = rows[i],
    c = r.c[j];
  if (!c) return;
  remember();
  const pair = [null, null];
  pair[j] = { ...c, ids: [...(c.ids || [])], runs: [...(c.runs || [])] };
  rows.splice(i + 1, 0, { ...r, c: pair, suggest: false, provisional: false });
  render();
}
function copyRow(i) {
  const r = rows[i];
  if (!r || !r.c.some(Boolean)) return;
  remember();
  rows.splice(i + 1, 0, {
    ...r,
    c: r.c.map((c) => (c ? { ...c, ids: [...(c.ids || [])], runs: [...(c.runs || [])] } : null)),
  });
  render();
}
function restoreDuplicates() {
  if (busy) return;
  if (!duplicateStash.length) return;
  remember();
  const cards = duplicateStash.splice(0);
  organize(cards);
  render();
  tell('استعدت ' + cards.length + ' صورة للمراجعة');
}
function syncEnhancement() {
  const cards = rows.flatMap((r) => r.c).filter(Boolean),
    all = cards.length ? cards.every((c) => c.enhance) : $('sharpen').checked,
    some = cards.some((c) => c.enhance);
  $('enhanceAll').checked = all;
  $('enhanceAll').indeterminate = cards.length > 0 && some && !all;
  for (const prefix of ['uploadEnh', 'printEnh'])
    for (const m of [1, 2]) $(prefix + m).setAttribute('aria-pressed', String(enhancementMode === m));
}
async function chooseEnhancement(method) {
  if (busy) return;
  enhancementMode = method;
  await setEnhancement(true);
}
async function setEnhancement(on) {
  if (busy) return;
  $('sharpen').checked = on;
  $('enhanceAll').checked = on;
  $('enhanceAll').indeterminate = false;
  setBusy(true);
  try {
    for (const c of rows.flatMap((r) => r.c).filter(Boolean)) {
      if (c.enhance !== on || (on && c.enhanceMode !== enhancementMode)) await enhanced(c, on, enhancementMode);
    }
  } catch {
    tell('تعذر تحسين بعض الصور');
  } finally {
    render();
    setBusy(false);
  }
}
function combine(i, k) {
  if (k === '') return;
  let a = rows[i],
    b = rows[+k];
  if (!a.c[0] || !b.c[1] || a.c[1] || b.c[0]) return;
  remember();
  a.c[1] = b.c[1];
  a.suggest = !!shared(...a.c);
  a.provisional = false;
  rows.splice(+k, 1);
  moving = null;
  render();
}
function rowKey(event, i) {
  const step = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
  if (!step) return;
  event.preventDefault();
  if (!rows[i + step]) return;
  moveRowTo(i, i + step);
  document.querySelector(`.row-handle[data-index="${i + step}"]`)?.focus();
}
function setSize(i, field, value) {
  if (busy || !rows[i]) return;
  remember();
  rows[i][field] = Math.max(10, Math.min(field === 'h' ? 62 : 91, +value || 10));
  render();
}
// The user looked at both faces; only clears "could not verify" notes, never a
// detected mismatch. Any change to either face makes the note come back.
function confirmPair(i) {
  if (busy || !rows[i]) return;
  remember();
  rows[i].checked = pairSignature(rows[i]);
  render();
}
function rowMarkup(r, i, names) {
  const problem = pairProblem(...r.c),
    doubt = pairDoubt(r);
  const notes = [];
  if (problem) notes.push(`<span class="warn">${problem}</span>`);
  if (r.c.some((c) => c?.review)) notes.push('<span class="warn">راجع القص أو القراءة</span>');
  if (!problem && doubt)
    notes.push(`<span class="warn">${doubt}</span><button onclick="confirmPair(${i})">تأكدت منه</button>`);
  if (!problem && !doubt && r.suggest) notes.push('<span class="ok">✓ الرقم متطابق بالجهتين</span>');
  const backs = rows
    .map((b, j) => (b.k === r.k && b.c[1] && !b.c[0] ? `<option value="${j}">ظهر السطر ${j + 1}</option>` : ''))
    .join('');
  if (r.c[0] && !r.c[1] && backs)
    notes.push(
      `<select aria-label="اختيار الظهر" onchange="combine(${i},this.value)"><option value="">اختر الظهر يدوياً</option>${backs}</select>`,
    );
  if (!['id', 'home'].includes(r.k)) {
    const field = (key, title) =>
      `<input type="number" title="${title} بالملم" aria-label="${title} بالملم" value="${r[key]}" onchange="setSize(${i},'${key}',this.value)">`;
    notes.push(`<span class="size">${field('w', 'عرض')} × ${field('h', 'ارتفاع')} ملم</span>`);
  }
  const kinds = Object.keys(sizes)
    .map((k) => `<option value="${k}" ${k === r.k ? 'selected' : ''}>${names[k]}</option>`)
    .join('');
  return `<div class="row" data-index="${i}">
<div class="tools">
<button type="button" class="row-handle" data-index="${i}" draggable="true" title="اسحب الرقم لنقل الوجه والظهر معاً" aria-label="نقل المستمسك ${i + 1} كاملاً؛ اسحب أو استخدم سهم الأعلى والأسفل" ondragstart="startRowDrag(event,${i})" ondragend="endDrag()" onkeydown="rowKey(event,${i})">${i + 1}</button>
<select title="نوع المستمسك" aria-label="نوع المستمسك" onchange="setKind(${i},this.value)">${kinds}</select><div class="caption">${notes.join('')}</div>
<button title="رفع السطر" aria-label="رفع السطر" onclick="reorder(${i},-1)" ${i ? '' : 'disabled'}>${icon('up')}</button>
<button title="تنزيل السطر" aria-label="تنزيل السطر" onclick="reorder(${i},1)" ${i === rows.length - 1 ? 'disabled' : ''}>${icon('down')}</button>
<button title="خيارات السطر" aria-label="خيارات السطر ${i + 1}" onclick="rowOptions(${i})">${icon('more')}</button>
</div>${slot(r.c[0], i, 0)}${slot(r.c[1], i, 1)}</div>`;
}
function render() {
  if (nativeDrag || touchDrag) cancelCardDrag();
  document.body.classList.toggle('has-review', !!rows.length);
  if (!busy)
    $('status').textContent = rows.length
      ? 'صور المعاملة: ' +
        rows.flatMap((r) => r.c).filter(Boolean).length +
        ' • الأزواج المقترحة: ' +
        rows.filter((r) => r.suggest).length
      : '';
  $('review').hidden = $('printing').hidden = !rows.length;
  $('upload').classList.toggle('compact', !!rows.length);
  $('workTitle').textContent = rows.length ? 'راجع ثم اطبع' : 'جهّز مستمسكاتك للطباعة';
  $('workSub').textContent = rows.length
    ? 'الوجه والظهر، بالترتيب الذي تختاره للطباعة.'
    : 'ارفع صور المستمسكات، وجه وظهر، بأي ترتيب.';
  $('chooseBtn').textContent = rows.length ? 'إضافة صور' : 'اختيار الصور';
  $('restoreDup').hidden = !duplicateStash.length;
  $('rowCount').textContent = rows.filter((r) => r.c.some(Boolean)).length + ' مستمسك';
  $('clean').hidden = !rows.some((r) => !r.c.some(Boolean));
  let names = {
    id: 'وطنية',
    home: 'سكن',
    food: 'تموينية',
    military: 'عسكرية',
    driver: 'سوق',
    voter: 'ناخب',
    student: 'طالب',
    work: 'وظيفية',
    civil: 'أحوال',
    other: 'غير محدد',
    custom: 'مخصص',
  };
  $('list').innerHTML = rows.map((r, i) => rowMarkup(r, i, names)).join('');
  $('undoBtn').disabled = !undoStack.length;
  syncEnhancement();
  preview();
}
function options() {
  const clamp = (id) => Math.max(-5, Math.min(5, +$(id).value || 0));
  return {
    duplex: $('mode').value === 'two',
    perDocument: $('mode').value === 'each',
    dx: clamp('dx'),
    dy: clamp('dy'),
  };
}
function printRows() {
  return rows
    .filter((r) => r.c.some(Boolean))
    .map((r) => [r.c[0]?.img || null, r.c[1]?.img || null, r.w, r.h, !!(r.c[0]?.rot % 2), !!(r.c[1]?.rot % 2)]);
}
function setMode(mode) {
  $('mode').value = mode;
  $('modeOne').setAttribute('aria-pressed', mode === 'one');
  $('modeTwo').setAttribute('aria-pressed', mode === 'two');
  $('modeEach').setAttribute('aria-pressed', mode === 'each');
  preview();
}
function makeSheet(p, showMissing = true) {
  const el = document.createElement('div');
  el.className = 'sheet';
  for (const t of p.items) {
    const im = new Image();
    im.alt = '';
    im.src = t.img;
    im.style.cssText =
      'width:' + t.w / 2.1 + '%;height:' + t.h / 2.97 + '%;left:' + t.x / 2.1 + '%;top:' + t.y / 2.97 + '%';
    el.append(im);
  }
  if (showMissing)
    for (const t of p.missing || []) {
      const mark = document.createElement('span');
      mark.className = 'missing-print-slot';
      mark.title = t.face ? 'الظهر ناقص' : 'الوجه ناقص';
      mark.style.cssText =
        'width:' + t.w / 2.1 + '%;height:' + t.h / 2.97 + '%;left:' + t.x / 2.1 + '%;top:' + t.y / 2.97 + '%';
      el.append(mark);
    }
  return el;
}
function missingPositions() {
  return rows.flatMap((r, i) => (r.c.some(Boolean) ? r.c.flatMap((c, j) => (c ? [] : [[i, j]])) : []));
}
function updateMissing() {
  const missing = missingPositions();
  $('missingWarning').hidden = !missing.length;
  $('missingCount').textContent = missing.length
    ? 'الصور الناقصة: ' + missing.length + ' — لا تُطبع الإطارات الفارغة.'
    : '';
  if (!missing.length) missingNext = null;
  $('printAnyway').textContent = missingNext && !missingNext.open ? 'نزّل على أي حال' : 'اطبع على أي حال';
}
function focusMissing() {
  const pos = missingPositions()[0];
  if (!pos) return;
  const slot = $('list').querySelector('.slot[data-row="' + pos[0] + '"][data-face="' + pos[1] + '"] .missing');
  slot?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  slot?.focus({ preventScroll: true });
}
function continueMissing() {
  const next = missingNext || { fmt: 'pdf', open: true };
  missingNext = null;
  updateMissing();
  return saveFile(next.fmt, next.open, true);
}
function pageLabel(p) {
  return (
    'ورقة ' +
    p.sheet +
    (p.side === 'one' ? '' : p.side === 'front' ? ' · الوجه' : ' · الظهر') +
    (p.items.length ? '' : ' (فارغ للمحاذاة)')
  );
}
function preview() {
  const pages = DocumentLayout.plan(printRows(), options()),
    holder = $('sheets');
  holder.replaceChildren();
  for (const p of pages) {
    const wrap = document.createElement('button');
    wrap.type = 'button';
    wrap.className = 'paper';
    wrap.setAttribute('aria-label', pageLabel(p) + '، تكبير المعاينة');
    const label = document.createElement('span');
    label.textContent = pageLabel(p);
    wrap.append(makeSheet(p), label);
    wrap.onclick = () => {
      $('largePreview').replaceChildren(makeSheet(p));
      $('previewTitle').textContent = pageLabel(p);
      $('previewDialog').showModal();
    };
    holder.append(wrap);
  }
  $('hint').textContent = pages.length
    ? options().perDocument
      ? 'كل مستمسك في ورقة A4 مستقلة، والوجه والظهر في الورقة نفسها.'
      : options().duplex
        ? 'اطبع على الوجهين مع القلب على الحافة الطويلة؛ الوجه والظهر متطابقان في الموضع.'
        : 'الوجه يمين والظهر يسار في الورقة نفسها. اختر الحجم الفعلي عند الطباعة.'
    : 'أضف مستمسكاً لتظهر معاينة الطباعة.';
  $('summary').textContent = pages.length
    ? pages.length + ' صفحة • ' + rows.flatMap((r) => r.c).filter(Boolean).length + ' صورة'
    : 'لا توجد صفحات للطباعة';
  $('printBtn').disabled = !pages.length;
  updateMissing();
}
function preparePrint(pages) {
  const root = $('printRoot');
  root.replaceChildren();
  for (const p of pages) {
    const el = makeSheet(p, false);
    el.classList.add('print-page');
    root.append(el);
  }
  return root;
}
async function printNow(pages) {
  const root = preparePrint(pages);
  await Promise.all([...root.querySelectorAll('img')].map((im) => im.decode()));
  window.print();
}
window.addEventListener('beforeprint', () => {
  if (!$('printRoot').children.length) preparePrint(DocumentLayout.plan(printRows(), options()));
});
window.addEventListener('afterprint', () => $('printRoot').replaceChildren());
$('previewDialog').addEventListener('close', () => $('largePreview').replaceChildren());
// Inside the claude.ai preview, downloads go through the host and printing is
// blocked. On a normal deployment window.claude does not exist.
const inPreviewHost = () => typeof window.claude?.use === 'function';
async function deliver(blob, filename) {
  if (inPreviewHost()) {
    const downloads = await window.claude.use('downloads');
    if (!downloads) throw Error('التنزيل غير متاح بهذه المعاينة');
    await downloads.save({ filename, data: blob });
    return;
  }
  const url = URL.createObjectURL(blob);
  exportURLs.add(url);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
    exportURLs.delete(url);
  }, 300000);
}

async function saveFile(fmt, open = false, allowMissing = false, allowIssues = false) {
  if (busy) return;
  const printable = printRows();
  if (!printable.length) return tell('أضف صور المستمسكات أولاً');
  if (missingPositions().length && !allowMissing) {
    missingNext = { fmt, open };
    updateMissing();
    $('missingWarning').scrollIntoView({ block: 'center', behavior: 'smooth' });
    $('printAnyway').focus({ preventScroll: true });
    return;
  }
  const issues = rows.flatMap((r, i) => {
    if (!r.c[0] || !r.c[1]) return [];
    const warning = pairProblem(...r.c) || pairDoubt(r);
    return warning ? ['السطر ' + (i + 1) + ' • ' + warning] : [];
  });
  if (issues.length && !allowIssues) {
    $('warnings').textContent = issues.join('\n');
    $('anyway').textContent = open ? 'اطبع على أي حال' : 'نزّل على أي حال';
    $('anyway').onclick = () => {
      $('warning').close();
      saveFile(fmt, open, true, true);
    };
    $('warning').showModal();
    return;
  }
  const generation = epoch,
    opts = options();
  setBusy(true);
  try {
    if (open && inPreviewHost()) {
      tell('الطباعة المباشرة ما تشتغل داخل المعاينة؛ راح ينزل PDF جاهز للطباعة.');
    } else if (open) {
      await printNow(DocumentLayout.plan(printable, opts));
      return;
    }
    const blob = await api(fmt, { ...opts, rows: printable }, true);
    if (generation !== epoch) return;
    await deliver(blob, 'Mohammed-' + Date.now() + '.' + fmt);
  } catch (e) {
    tell(e?.message || 'تعذر تجهيز الطباعة');
  } finally {
    setBusy(false);
  }
}
let original = new Image(),
  editing,
  pts,
  rot,
  drag = -1,
  canvas = $('cv'),
  ctx = canvas.getContext('2d');
function edit(i, j) {
  if (busy || !rows[i]?.c[j]) return;
  moving = null;
  editing = rows[i].c[j];
  $('editorMsg').hidden = true;
  pts = editing.p.map((p) => p.slice());
  rot = editing.rot;
  $('enh').checked = editing.enhance;
  original.onload = () => {
    let s = Math.min(1, 1100 / Math.max(original.width, original.height));
    canvas.width = original.width * s;
    canvas.height = original.height * s;
    draw();
    $('editor').showModal();
  };
  original.src = editing.src;
}
function turn() {
  rot = (rot + 1) % 4;
  draw();
}
function full() {
  pts = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ];
  draw();
}
function draw() {
  let w = canvas.width,
    h = canvas.height;
  $('degree').textContent = rot * 90 + '°';
  ctx.drawImage(original, 0, 0, w, h);
  ctx.beginPath();
  pts.forEach(([x, y]) => ctx.lineTo(x * w, y * h));
  ctx.closePath();
  ctx.strokeStyle = '#00ffcb';
  ctx.lineWidth = w / 250;
  ctx.stroke();
  ctx.fillStyle = '#00ffcb22';
  ctx.fill();
  ctx.fillStyle = '#00776b';
  ctx.strokeStyle = 'white';
  for (let [x, y] of pts) {
    ctx.beginPath();
    ctx.arc(x * w, y * h, Math.max(w, h) * 0.018, 0, 7);
    ctx.fill();
    ctx.stroke();
  }
}
function point(e) {
  let b = canvas.getBoundingClientRect();
  return [(e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height].map((x) => Math.max(0, Math.min(1, x)));
}
canvas.onpointerdown = (e) => {
  let [x, y] = point(e),
    ds = pts.map(([a, b]) => Math.hypot(a - x, b - y));
  drag = ds.indexOf(Math.min(...ds));
  canvas.setPointerCapture(e.pointerId);
};
canvas.onpointermove = (e) => {
  if (drag >= 0) {
    pts[drag] = point(e);
    draw();
  }
};
canvas.onpointerup = canvas.onpointercancel = () => (drag = -1);
// Corners must go round the card without crossing and enclose a usable area.
function validQuad(p) {
  const turns = p.map(([x, y], i) => {
    const [a, b] = p[(i + 1) % 4],
      [c, d] = p[(i + 2) % 4];
    return (a - x) * (d - b) - (b - y) * (c - a);
  });
  return turns.every((t) => t > 1e-4);
}
async function applyEdit() {
  if (busy) return;
  if (!validQuad(pts)) {
    $('editorMsg').textContent = 'تحقق من ترتيب الزوايا الأربع دون تقاطع.';
    $('editorMsg').hidden = false;
    return;
  }
  const card = editing,
    generation = epoch,
    before = { p: card.p, ids: card.ids || [], runs: card.runs || [] },
    args = { src: card.src, p: pts.map((t) => t.slice()), rot, enhance: $('enh').checked };
  remember();
  setBusy(true);
  $('applyBtn').disabled = true;
  $('applyBtn').textContent = 'جاري التطبيق…';
  try {
    const res = await api('crop', { ...args, enhance: false });
    if (generation !== epoch) return;
    // The numbers must survive a re-crop: they drive the front/back mismatch check.
    const numbers = await numbersAfterCrop(card, before, args, $('read').checked);
    if (generation !== epoch) return;
    Object.assign(card, args, res, { base: res.img, review: false }, numbers);
    await enhanced(card, args.enhance, card.enhanceMode || enhancementMode);
    for (const row of rows.filter((r) => r.c.includes(card))) {
      row.suggest = !!(row.c[0] && row.c[1] && shared(...row.c));
      row.checked = null;
    }
    $('editor').close();
    render();
  } catch {
    undoStack.pop();
    $('editorMsg').textContent = 'تعذر القص. عدّل الزوايا وحاول مرة ثانية.';
    $('editorMsg').hidden = false;
  } finally {
    $('applyBtn').disabled = false;
    $('applyBtn').textContent = 'تطبيق';
    setBusy(false);
  }
}
document.addEventListener('keydown', (e) => {
  const typing = e.target.closest?.('input,select,textarea,dialog');
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.code === 'KeyZ' && !typing) {
    e.preventDefault();
    undo();
  }
});
render();
