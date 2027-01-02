// ربط الوجه بالظهر والتحقق من الأرقام. / Front/back matching, duplicates by number, and mismatch checks.
// pairProblem: a detected conflict, always shown.   pairDoubt: not proven, the user can confirm it.

const LONG_ID = /^\d{12}$/;
const hasLongId = (c) => !!c.ids?.some((id) => LONG_ID.test(id));
const sameLongId = (a, b) => !!a.ids?.some((id) => LONG_ID.test(id) && b.ids?.includes(id));

// The type is guessed from colours or a few words. "other" only means it was not
// recognised, so a full 12-digit number in common outweighs it.
function kindsAgree(a, b) {
  if (!a.kind || !b.kind || a.kind === b.kind) return true;
  return (a.kind === 'other' || b.kind === 'other') && sameLongId(a, b);
}

function shared(a, b) {
  if (!kindsAgree(a, b)) return '';
  if (a === b || (a.side && a.side === b.side)) return '';
  function inBack(x, y) {
    return x.ids.find((id) => y.ids.includes(id) || (id.length >= 9 && (y.runs || []).some((v) => v.includes(id))));
  }
  return inBack(a, b) || inBack(b, a) || '';
}

function organize(cards) {
  let old = rows.filter((r) => r.c.filter(Boolean).length === 1).map((r) => r.c.find(Boolean));
  let all = old.concat(cards),
    used = new Set(),
    mates = (a) => all.filter((b) => shared(a, b));
  for (let a of cards) {
    if (used.has(a)) continue;
    let ms = mates(a),
      b = bestMate(a, ms, used);
    if (b) {
      let rev = a.side === 'back' || b.side === 'front',
        pair = rev ? [b, a] : [a, b];
      if (old.includes(b)) {
        let r = rows.find((r) => r.c.includes(b));
        if (!a.side && !b.side) r.c[r.c[0] ? 1 : 0] = a;
        else r.c = pair;
        r.suggest = true;
      } else {
        add(...pair);
        rows.at(-1).suggest = true;
      }
      used.add(b);
      used.add(a);
    } else if (a.side === 'back') add(null, a);
    else add(a);
  }
  // If opposite sides of the same type are uniquely identifiable within
  // one photograph, propose that pair without guessing between different people.
  for (const r of [...rows]) {
    const a = r.c[0];
    if (!rows.includes(r) || !a || r.c[1] || a.side !== 'front' || !a.src || a.kind === 'other') continue;
    const fronts = rows.filter(
      (v) => v.c[0]?.src === a.src && v.c[0]?.kind === a.kind && v.c[0]?.side === 'front' && !v.c[1],
    );
    const backs = rows.filter(
      (v) =>
        v.c[1]?.src === a.src &&
        v.c[1]?.kind === a.kind &&
        v.c[1]?.side === 'back' &&
        !v.c[0] &&
        !pairProblem(a, v.c[1]),
    );
    if (fronts.length === 1 && backs.length === 1) {
      r.c[1] = backs[0].c[1];
      r.provisional = !shared(a, r.c[1]);
      r.suggest = !r.provisional;
      rows.splice(rows.indexOf(backs[0]), 1);
    }
  }
  // A single unmatched front and back of the same non-national type can be grouped,
  // but no identity claim is made. Multiple candidates stay separate.
  for (let kind of ['home', 'military', 'driver', 'voter', 'student', 'work', 'civil', 'food']) {
    let fronts = rows.filter((r) => r.c[0]?.kind === kind && r.c[0].side === 'front' && !r.c[1]),
      backs = rows.filter((r) => r.c[1]?.kind === kind && r.c[1].side === 'back' && !r.c[0]);
    if (fronts.length === 1 && backs.length === 1 && !pairProblem(fronts[0].c[0], backs[0].c[1])) {
      fronts[0].c[1] = backs[0].c[1];
      fronts[0].provisional = true;
      rows.splice(rows.indexOf(backs[0]), 1);
    }
  }
}

function pairProblem(a, b) {
  if (!a || !b) return '';
  if (!kindsAgree(a, b)) return 'نوعا المستمسك مختلفان';
  if (a.side && a.side === b.side) return a.side === 'front' ? 'الصورتان وجهان' : 'الصورتان ظهران';
  if (a.side === 'back' || b.side === 'front') return 'راجع اتجاه الوجه والظهر';
  if ((a.rot || 0) % 2 !== (b.rot || 0) % 2) return 'اتجاه الوجه والظهر مختلف، راجع الدوران';
  if (
    a.kind === 'id' &&
    a.ids?.some((id) => id.length === 12) &&
    (b.ids?.length || b.runs?.some((t) => t.length >= 24)) &&
    !shared(a, b)
  )
    return 'لم يتطابق رقم الوجه مع الظهر';
  // Other document types: two complete 12-digit numbers that disagree.
  if (a.kind !== 'id' && hasLongId(a) && hasLongId(b) && !shared(a, b)) return 'الرقم المقروء بالوجه غير الظهر';
  return '';
}

// Cards showing the same number are the same document, so an extra photo of one
// side must not block the match. Prefer an unused card whose crop is not in doubt.
function bestMate(a, mates, used) {
  const free = mates.filter((c) => !used.has(c));
  if (!free.length) return null;
  const sides = new Set(free.map((c) => c.side));
  if (sides.size > 1) return null;
  return free.find((c) => !c.review) || free[0];
}

// A second photo of the same side of the same document, recognised by its full
// 12-digit number even when the picture itself looks different. Recoverable from the stash.
function dropSameNumber(cards, existing = []) {
  const same = (a, b) => a.side && a.side === b.side && sameLongId(a, b) && kindsAgree(a, b);
  const unique = [],
    duplicates = [];
  for (const c of cards) {
    if (existing.some((e) => same(c, e))) {
      duplicates.push(c);
      continue;
    }
    const i = unique.findIndex((u) => same(c, u));
    if (i < 0) unique.push(c);
    else if (unique[i].review && !c.review) {
      duplicates.push(unique[i]);
      unique[i] = c;
    } else duplicates.push(c);
  }
  return { unique, duplicates };
}

// Something that is not a mismatch but was never proven either.
const cardTags = new WeakMap();
let nextTag = 1;
function pairSignature(row) {
  return row.c
    .map((c) => {
      if (!c) return '-';
      if (!cardTags.has(c)) cardTags.set(c, nextTag++);
      return cardTags.get(c) + ':' + c.p?.flat().join();
    })
    .join('|');
}
function pairDoubt(row) {
  const [a, b] = row.c;
  if (!a || !b || (row.checked && row.checked === pairSignature(row))) return '';
  if (row.provisional) return 'ربط حسب النوع فقط، تأكد من المطابقة';
  if (a.unread || b.unread) return 'ما گدرت أقرا الرقم بعد القص، تأكد من المطابقة';
  if (a.kind === 'id' && b.kind === 'id' && !shared(a, b)) return 'ما گدرت أتأكد من تطابق الرقم';
  return '';
}

// Share of common area between two quadrilaterals (0..1), sampled on a grid.
function quadOverlap(p, q) {
  const inside = (poly, x, y) => {
    let hit = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [a, b] = poly[i],
        [c, d] = poly[j];
      if (b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a) hit = !hit;
    }
    return hit;
  };
  let both = 0,
    any = 0;
  for (let i = 0; i < 100; i++)
    for (let j = 0; j < 100; j++) {
      const x = (i + 0.5) / 100,
        y = (j + 0.5) / 100,
        u = inside(p, x, y),
        v = inside(q, x, y);
      both += u && v;
      any += u || v;
    }
  return any ? both / any : 0;
}

// Numbers for a manually re-cropped card. A small corner adjustment is still the
// same card, so its numbers stay. Otherwise (a different card in the photo, or
// nothing read before) the new crop is read again.
const SAME_CARD_OVERLAP = 0.7;
async function numbersAfterCrop(card, before, { src, p }, readEnabled) {
  const sameCard = quadOverlap(before.p, p) >= SAME_CARD_OVERLAP;
  if (sameCard && (before.ids.length || before.runs.length))
    return { ids: before.ids, runs: before.runs, unread: false };
  if (!readEnabled) return { ids: [], runs: [], unread: !sameCard };
  const { img } = await api('crop', { src, p, rot: 0, enhance: false });
  const probe = { img, kind: card.kind, side: card.side };
  try {
    await processCard(probe, defaultOCR, true);
  } catch {
    return { ids: [], runs: [], unread: true };
  }
  const found = probe.ids.length || probe.runs.length;
  // Trust the new type/side only when it comes with a number that was really read.
  return {
    ids: probe.ids,
    runs: probe.runs,
    unread: !found,
    ...(found ? { kind: probe.kind, side: probe.side || card.side } : {}),
  };
}
