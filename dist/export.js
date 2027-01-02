// PDF وWord. / api() is the single entry for scan, crop, read and export.

async function api(path, d) {
  if (path === 'read') return recognize(d.img, d.lane);
  if (path === 'pdf' || path === 'docx') return fileOutput(path, d);
  await waitCV();
  let c = await source(d.src);
  if (path === 'crop') return { img: warp(c, d.p, d.rot, d.enhance) };
  let ps = d.auto ? findCards(c) : [];
  return (ps.length ? ps : [frame]).map((p) => ({
    p,
    img: warp(c, p),
    review: !ps.length || !!p.review || Math.min(...lengths(p.map(([x, y]) => [x * c.width, y * c.height]))) < 180,
  }));
}

function fileOutput(fmt, d) {
  let pages = DocumentLayout.plan(d.rows, d).map((p) => p.items);
  if (!pages.length) throw Error('لا توجد مستمسكات للطباعة');
  if (fmt === 'pdf') {
    let pdf = new jspdf.jsPDF({ unit: 'mm', format: 'a4' });
    pages.forEach((items, i) => {
      if (i) pdf.addPage();
      for (let t of items) pdf.addImage(t.img, 'JPEG', t.x, t.y, t.w, t.h, undefined, 'FAST');
    });
    return pdf.output('blob');
  }
  let { Document, Paragraph, ImageRun, Packer } = docx;
  return Packer.toBlob(
    new Document({
      sections: [
        {
          properties: {
            page: { size: { width: 11906, height: 16838 }, margin: { top: 0, right: 0, left: 0, bottom: 0 } },
          },
          children: pages.map(
            (items, i) =>
              new Paragraph({
                pageBreakBefore: i > 0,
                children: items.map(
                  (t) =>
                    new ImageRun({
                      type: 'jpg',
                      data: Uint8Array.from(atob(t.img.split(',')[1]), (c) => c.charCodeAt(0)),
                      transformation: { width: (t.w * 96) / 25.4, height: (t.h * 96) / 25.4 },
                      floating: {
                        horizontalPosition: { relative: 'page', offset: Math.round(t.x * 36000) },
                        verticalPosition: { relative: 'page', offset: Math.round(t.y * 36000) },
                        allowOverlap: true,
                      },
                    }),
                ),
              }),
          ),
        },
      ],
    }),
  );
}
