# Mohammed V7 — Verification
- Core `dist/local.js` and `dist/batch.js` are byte-for-byte identical to V6; no changes to geometry, language models, pairing, exports or image enhancement.
- On 10 user-provided phone photographs in the local test environment: 5/5 expected pairs, identical crop geometry, rotation, category, OCR keys, runs, and image hashes to baseline; 5/5 in shuffled order; 2 mismatched sides kept separate; one side preserved.
- Synthetic example processed in the browser: two extracted sides and one correct proposed pair, loading bar displayed, review shown, New Transaction cleared all rows and previews. Local test exported valid PDF and DOCX.
- New Transaction clears images, dialogs, original image and canvas, temporary export URLs, inputs, references and primary OCR workers. Original files and copies already downloaded remain on the user's device.
- Service worker allowlist caches engine assets only; no HTML, navigation, photos, OCR results or exports. IndexedDB retains OCR model data only. Browser can evict caches.
- Donation button opens the supplied payment URL; no transfer is initiated by the site. Payment itself was not tested.
