# Mohammed V8 — verification
Base: V7 main commit a39ed2c85a582372d01a6d3da1724ea9294f5be1. The changed baseline files were verified against their GitHub blob SHA. Vendored libraries, OCR workers/models and batch concurrency are unchanged.

## Results
- Private supplied test set: 4 input files comprised two distinct photographs and two exact repeats. Each photograph contained two sides. The real local OCR pipeline produced 8 crops, excluded 4 duplicate sides and retained 4 unique sides in two rows: residence (provisional type-based pair) and national (matching number). No private files, extracted identifiers, screenshots containing private documents or reports of their content are included in the repository.
- A wide collage previously produced two overlapping boundaries. The revised gutter constraint makes the two horizontal crops disjoint without re-cropping internal portrait/stamp regions. The other supplied pair remained unchanged. Crops are marked for review if gutter correction was applied.
- Synthetic three-card tilted collage: 3 independent crops; rotated/compressed duplicate recognized; distinct test card retained.
- Chromium UI: drag to occupied slot swaps, drag to empty slot moves, row arrows and explicit row copy succeed, thumbnail enlargement, clockwise/counterclockwise rotation, crop editor, enhancement and reset exercised. Desktop and 390 px mobile viewport checked; no horizontal overflow, uncaught errors or non-local network requests in the exercised workflow.
- With 3 populated rows and 3 empty rows: exported PDF and Chromium print-to-PDF had 1 page in single-face mode and 2 in duplex mode. Each face had three images in the correct mirrored column. jsPDF A4: 210 × 297 mm; initial front/back x = 116.4 / 8 mm, y positions 8, 67 and 126 mm. Chromium print-to-PDF used A4 within 0.12 mm rounding. DOCX package contained 6 image anchors at the same offsets and one page break.
- Seven unit tests cover empty rows, long-edge mirroring, calibration, missing sides, multi-sheet layout, omission of unnecessary blank reverses and rotated physical dimensions.

## Limits
- The target reference site was unavailable in the shared browser; the owner-provided screenshots describe the required workflow. No production sign-in or side-by-side live comparison.
- Real printer drivers and desktop Word rendering were not available. Browser print CSS was exercised with Chromium print-to-PDF; OS print dialog invocation was intercepted for automation.
- The actual printed scale depends on printer settings. An intentional interstitial blank reverse is needed if a later duplex sheet must maintain its front/back pairing.
- Duplicate detection errs on the side of retaining ambiguous cases; excluded cards can be restored. Classification and arbitrary photographic geometry still require review, and only a limited set of images was tested.
