// V9 regressions, through the real crop + OCR pipeline. Synthetic cards only.
// Serve dist/ first; see README. TEST_URL overrides the address.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const base = process.env.TEST_URL || 'http://localhost:8765';
const launch = {
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
  ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
    ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE }
    : {}),
};
const idle = (p) => p.waitForFunction(() => !busy, null, { timeout: 180000 });
const MISMATCH = /لم يتطابق|غير الظهر/;

(async () => {
  const browser = await chromium.launch(launch);
  try {
    const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
    const p = await context.newPage();
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(base);
    await p.waitForFunction(() => window.cv?.Mat);

    // 1. Example: two pairs, matched by number.
    await p.locator('#demo').click();
    await p.waitForFunction(() => rows.length === 2 && !busy, null, { timeout: 180000 });
    assert.equal(await p.locator('.ok').count(), 2);

    // 2. Wrong backs: warned before AND after re-cropping, and the export stops.
    await p.evaluate(() => swap(0, 1, 1, 1));
    const problems = () => p.evaluate(() => rows.map((r) => pairProblem(...r.c)));
    for (const t of await problems()) assert.match(t, MISMATCH);
    for (const [i, face] of [
      [0, 'الوجه'],
      [1, 'الظهر'],
    ]) {
      const slot = p.locator(`.slot[data-row="${i}"][data-face="${face === 'الوجه' ? 0 : 1}"]`);
      await slot.getByRole('button', { name: 'قص وتعديل الزوايا' }).click();
      await p.locator('#editor').waitFor({ state: 'visible' });
      await p.evaluate(() => {
        pts[0] = [pts[0][0] + 0.006, pts[0][1] + 0.006];
        draw();
      });
      await p.locator('#applyBtn').click();
      await p.waitForFunction(() => !busy && !$('editor').open);
    }
    for (const t of await problems()) assert.match(t, MISMATCH);
    await p.getByRole('button', { name: 'نزّل PDF', exact: true }).click();
    assert.equal(await p.locator('#warning').evaluate((d) => d.open), true);
    await p.locator('#warning button.primary').click();
    console.log('PASS mismatch warning survives re-crop');

    // 3. Corners moved onto a different card in the same photo: numbers are read again.
    const moved = await p.evaluate(async () => {
      const wanted = rows[0].c[1].ids.find((id) => id.length === 12),
        target = rows[1].c[0]; // the matching front of row 0's back
      edit(0, 0);
      await new Promise((r) => setTimeout(r, 500));
      pts = target.p.map((t) => t.slice());
      await applyEdit();
      return { wanted, ids: rows[0].c[0].ids, problem: pairProblem(...rows[0].c), suggest: rows[0].suggest };
    });
    assert.ok(moved.ids.includes(moved.wanted));
    assert.equal(moved.problem, '');
    assert.equal(moved.suggest, true);
    // 4. Nothing readable in the new crop: say so instead of staying silent.
    const blank = await p.evaluate(async () => {
      edit(0, 0);
      await new Promise((r) => setTimeout(r, 500));
      pts = [
        [0.06, 0.08],
        [0.16, 0.08],
        [0.16, 0.15],
        [0.06, 0.15],
      ];
      await applyEdit();
      const row = rows[0],
        doubt = pairDoubt(row) || pairProblem(...row.c);
      confirmPair(0);
      return { doubt, ids: row.c[0].ids, after: pairDoubt(row) };
    });
    assert.deepEqual(blank.ids, []);
    assert.notEqual(blank.doubt, '');
    assert.equal(blank.after, '');
    console.log('PASS moved crop is re-read; unreadable crop is flagged');

    // 5. Crossed corners are refused inside the editor.
    await p.evaluate(async () => {
      edit(0, 0);
      await new Promise((r) => setTimeout(r, 400));
      [pts[0], pts[1]] = [pts[1], pts[0]];
      await applyEdit();
    });
    assert.equal(await p.locator('#editorMsg').isVisible(), true);
    await p.evaluate(() => $('editor').close());

    // 6. Undo: every kind of change returns to the exact previous state.
    const undo = await p.evaluate(async () => {
      const snap = () =>
        JSON.stringify(rows.map((r) => [r.k, r.w, r.h, !!r.suggest, r.c.map((c) => c && [c.img.length, c.rot, c.ids, c.p])]));
      const bad = [];
      const steps = {
        clearFront: () => clearSlot(0, 0),
        clearBack: () => clearSlot(1, 1),
        removeRow: () => removeRow(0),
        swap: () => swap(0, 0, 1, 1),
        moveRow: () => moveRowTo(0, 1),
        copyRow: () => copyRow(0),
        copyCard: () => copyCard(0, 1),
        kind: () => setKind(0, 'food'),
        size: () => setSize(0, 'w', 70),
        addRow: () => addRow('food'),
        rotate: () => rotateOne(0, 0, 1),
      };
      for (const [name, step] of Object.entries(steps)) {
        const before = snap();
        await step();
        if (snap() === before) bad.push(name + ' changed nothing');
        undo_();
        if (snap() !== before) bad.push(name);
      }
      function undo_() {
        window.undo();
      }
      return bad;
    });
    assert.deepEqual(undo, []);
    await p.evaluate(() => scrollTo(0, 0));
    const count = await p.evaluate(() => rows.flatMap((r) => r.c).filter(Boolean).length);
    await p.locator('.slot[data-row="1"][data-face="1"]').getByRole('button', { name: 'حذف الظهر', exact: true }).click();
    await p.locator('#toastUndo').click();
    assert.equal(await p.evaluate(() => rows.flatMap((r) => r.c).filter(Boolean).length), count);
    console.log('PASS undo for 11 actions and from the toast');

    // 7. Refresh asks first; cancelling keeps the work.
    const asked = new Promise((resolve) =>
      p.once('dialog', async (d) => {
        const type = d.type();
        await d.dismiss();
        resolve(type);
      }),
    );
    p.evaluate(() => location.reload()).catch(() => {});
    assert.equal(await asked, 'beforeunload');
    assert.equal(await p.evaluate(() => rows.length > 0), true);
    console.log('PASS refresh warning');

    // 8. Ten photos of four cards (repeated, tilted): two complete pairs, no leftovers.
    await p.evaluate(() => resetAll(true));
    const batch = await p.evaluate(async () => {
      const im = await source('sample.jpg'),
        files = [];
      for (let i = 0; i < 10; i++) {
        const c = surface(3000, 2000),
          g = c.getContext('2d');
        g.fillStyle = '#252f3a';
        g.fillRect(0, 0, 3000, 2000);
        g.translate(1500, 1000);
        g.rotate((i - 5) * 0.03);
        g.drawImage(im, (i % 2) * 630 + 30, (Math.floor(i / 2) % 2) * 415 + 20, 590, 395, -1200, -800, 2400, 1600);
        files.push(new File([await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.95))], i + '.jpg', { type: 'image/jpeg' }));
      }
      const t = performance.now();
      await loadFiles(files);
      const sides = rows.map((r) => r.c.map((c) => (c ? c.ids.join() : null)));
      const out = { s: (performance.now() - t) / 1000, n: rows.length, pairs: rows.filter((r) => r.suggest).length, stash: duplicateStash.length, sides };
      restoreDuplicates();
      out.restored = rows.flatMap((r) => r.c).filter(Boolean).length;
      return out;
    });
    console.log('BATCH', JSON.stringify(batch));
    assert.deepEqual([batch.n, batch.pairs, batch.stash, batch.restored], [2, 2, 6, 10]);
    console.log('PASS repeated photos no longer block pairing');
    await p.evaluate(() => resetAll(true));

    // 9. Offline: a fresh tab opens, processes the example and exports.
    await p.waitForFunction(() => $('engineNote').classList.contains('ready'), null, { timeout: 120000 });
    await p.close();
    await context.setOffline(true);
    const off = await context.newPage();
    off.on('pageerror', (e) => errors.push('offline: ' + e.message));
    await off.goto(base + '/');
    await off.waitForFunction(() => window.cv?.Mat);
    await off.locator('#demo').click();
    await off.waitForFunction(() => rows.length === 2 && !busy, null, { timeout: 180000 });
    assert.equal(await off.evaluate(() => rows.filter((r) => r.suggest).length), 2);
    for (const name of ['نزّل PDF', 'نزّل Word']) {
      const saved = off.waitForEvent('download');
      await off.getByRole('button', { name, exact: true }).click();
      assert.equal(await (await saved).failure(), null);
      await idle(off);
    }
    const stored = await off.evaluate(async () => {
      const urls = [];
      for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) urls.push(r.url);
      return urls.filter((u) => /^(data|blob):/.test(u)).length;
    });
    assert.equal(stored, 0);
    console.log('PASS works offline, no user images cached');
    assert.deepEqual(errors, []);
    console.log('ALL PASS');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
