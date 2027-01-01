# V8.2 — targeted edge recovery, enhancement choice and per-document printing

Base: V8.1 (f1b883a). Existing strong crop paths, V8.1 enhancement, duplicate handling, transaction reset, donation link and physical print modes are retained. Secondary edge recovery evaluates color/luminance/texture masks and straight-line support; partial-frame cuts are flagged for review. It does not invent missing pixels. Weak landscape proposals fall back to the prior multi-card detector. Method 2 restores the V7 `clarify` algorithm from a39ed2c; both methods always start from the unenhanced crop.

## Verification

- Local OpenCV + Tesseract: a private batch of 13 photographs (14 card faces) produced 7 exact-number front/back pairs, with 3 boundary-review flags; the prior build produced 10 rows with only 4 matching pairs. No input photos, identifiers, or PDFs are committed.
- Rotation challenge: 5 transformed photos at 90/180/270 degrees produced 6 faces and 3 matching pairs.
- Real-batch A4 PDF layout: 7 per-document pages, 2 standard one-sided pages, 2 duplex pages.
- All 11 Node layout tests passed.
- Headless Chromium UI smoke: synthetic multi-card crop, duplicate rotated image, drag/drop, deletion, crop editor, rotation, enhancement switching and original restoration, missing faces, mobile layout, PDF/DOCX export, browser print DOM, reset; no page errors or external requests. The new per-document synthetic PDF had 3 pages; DOCX had 2 explicit page breaks and 6 card images.

Limitations: Not a universal edge detector; cropped-away or ambiguous edges require review. National ID batch is not a representative validation of every document type. No physical printer or live production Cloudflare deployment was tested.
