# BitScanner — scan quality prototype benchmark

**Status:** experimental, for review and testing in a separate branch; not merged or deployed to production. Baseline is `Shubhamnpk/bitscanner` main `bbc3caa44cc8988ae2beea1217922d60db42890b`. A clean Chromium session loaded the actual deployed public assets of `https://bitscan.bitnepal.net/` (via a read-only asset relay), imported the synthetic shadowed image, selected Full Frame, Magic HD, borderless A4, High Resolution and exported the PDF. Its embedded JPEG was **byte-identical** to the current-source harness's dark PDF. No account or private documents were used. No requests containing document data were sent to the production host. The locally built app was also opened in Chromium, imported the same file using the same UI settings, and exported `dark-local-app.pdf`. Its embedded JPEG was byte-identical to the prototype harness. The same source functions and jsPDF exporter were exercised against all four fixtures.

## Results — Magic HD, High Resolution PDF

OCR error is character edit distance divided by the known typeset reference length (lower is better). Offline Tesseract CLI reads the same normalized text block from the actual embedded PDF JPEG; it is not an end-to-end measure of BitScanner's existing Tesseract.js OCR UI or CamScanner. The four fixtures use 5–12 point text, invented numbers, faint ink, red stamp, and blue lettering. Shadow and perspective are simulated with known geometry.

| Fixture | Current character error | Prototype error | Current pixels | Prototype pixels | Current PDF | Prototype PDF |
|---|---:|---:|---|---|---:|---:|
| Clean | 26.14% | 0.43% | 1025 × 1450 | 2480 × 3508 | 154 KB | 623 KB |
| Dark, uneven light | 56.99% | 0.43% | 1025 × 1450 | 2480 × 3508 | 191 KB | 965 KB |
| Camera-sized 1080px, dark | 59.16% | 39.83% | 764 × 1080 | 764 × 1080 | 121 KB | 163 KB |
| Skewed dark | 59.52% | 0.43% | 1032 × 1450 | 2452 × 3443 | 186 KB | 882 KB |

The high-resolution dark test improved from about 43% to 99.6% character accuracy. The blank paper region in the dark PDF went from mean brightness 238.6/255, standard deviation 16.1, to 254.0/255 and 0.1. The preview visibly shows the shadow disappearing, fine text remaining, and colored ink retained. A supplementary test with the default Magic Color preset yielded 69.23% → 0.51% character errors (211 KB → 2122 KB); Magic HD made a cleaner and smaller PDF in this severe-shadow example.

## What changed and what did not

- Retains the photo's actual pixels through perspective correction and export, with approximately 300 DPI for a full-resolution A4 source (3508 px long-side upper bound). No artificial enlargement of a low-resolution camera capture.
- Robust, local bright-percentile paper estimation and hue-preserving lighting correction replace the brittle floor-140 illumination rule *only in the prototype High PDF export path*. The original Magic Color/HD tonal controls still apply. One lossless Canvas path avoids an extra intermediate JPEG; final JPEG quality is 0.96.
- Exact legacy crop-reproduction proof before using the original, or an identical direct full-frame source. If original is missing, crop doesn't match, page is marked up, watermarked or transparent, or processing fails, route to the unchanged exporter. This is intentionally conservative: legacy split-book halves/composites must not be replaced by a whole spread. Balanced and Compact PDF exports, thumbnails, capture UI, and all persistent data remain as before.
- Browser harness verified all four unmarked ordinary inputs took the new export path, and changed crops and redacted pages stayed on the fallback. 81 utility tests passed (including three new lighting tests); TypeScript check and production build passed with locally resolved dependencies (not a frozen Bun lock reproducibility check). No production changes were made during the benchmark.

## Tradeoffs and acceptance criteria before merging

The prototype is research-quality, not the final release. High JPEG-heavy pages are ~4–5× larger; Magic Color shadow output can exceed 2 MB per page. In this shared headless run high-res render + PDF export was roughly 3.7–11.8 seconds vs 0.5–0.9 seconds; camera-sized pages stayed under ~1.1s. Timings reflect this cloud environment and contention, not phone measurements. Keep fast previews and process pages sequentially. Move high resolution rendering off the UI thread, add a progress message and file-size estimate, test large multi-page projects and memory on low-end Android, iOS Safari and desktop; improve capture with feature-detected native still photo rather than a preview frame. Validate real paper, receipts, gloss, ink/stamps, faint writing, Nepali text, low-light and uneven shadow, colored diagrams, and the actual app OCR path. Avoid aggressive hallucinating enhancement. Add explicit split-side metadata, annotation/redaction regression fixtures, and show storage failures before changing persistent master size. No additional dependency or network processing in this prototype.

## Separate document-creator workspace (proposed, not implemented)

Start with a simple offline editor for blank drafts: headings, emphasis, lists, alignment, tables/images, paper setup, local autosave, rename/folders/duplicate, real DOCX and PDF export. Keep draft documents and scan projects distinct in a shared local library; use existing export modules where suitable. Do not attempt full Word parity or couple the draft editor to this scan-quality work. No cloud document upload.

## Contents

- Preview boards and eight PDF outputs (the four matched Magic HD examples).
- Input fixtures, known ground truth and exact corner geometry.
- The actual live site's PDF export and the equivalent local app export.
- Supplementary Magic Color PDFs, metrics and timing files, review prototype patch. Apply the patch only after review to the known baseline; no repository is modified by opening these files.
