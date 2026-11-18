# Is on-device OCR viable? (2026-11-18)

**Question:** the private book is a scan whose OCR text layer garbles 8 and drops 6 of the 98 equation labels in chapter 2, so text-only detection tops out at ~94% recall (T1.2.5 asks for ≥95%). Can we run OCR ourselves, including on the Android tablet (Tab S6 Lite), without making the app lag?

**Short answer:** full-page OCR is **not** viable on the tablet, but **targeted label OCR** is cheap and very accurate. Find label-shaped blobs in the rendered page image (no OCR needed for that), then OCR only those tiny crops, and only where the text layer has no clean label.

## What was measured
Machine: Ryzen 5 5600G (Geekbench 6 single-core ≈ 2,050). Engine: tesseract.js 6 (WASM, LSTM, `eng`), one worker, single-threaded. Book: the private scan (`fixtures/private/`), chapter 2 (pages 27–61, 98 labels). Script kept out of the repo, since it was a one-off.

| Approach | PC (measured) | Tab S6 Lite (estimated, ×4–6) | Accuracy on the 98 labels |
|---|---|---|---|
| **Full-page OCR** at 2× | median **1.9 s/page** | **8–12 s/page**: ~1–1.5 h of CPU for the 408-page book | not measured: too slow to matter |
| **Pixel label detection** (`draft-ground-truth.ts` logic, render at 2× + ink scan) | ~70 ms/page, mostly the render | ~300–450 ms/page in a worker; ~3 min for the whole book, background | **98/98 found, 0 false positives** (positions only, no names) |
| **Label-crop OCR** (crop rendered at 4×, whitelist `()0123456789.`, single-line mode) | median **7 ms**, p95 8 ms per label | **~30–50 ms per label**, in a worker | **98/98 correct**, including all 8 garbled and all 6 missing |

The tablet estimate uses single-core ratios: Exynos 9611 (Tab S6 Lite 2020) GB6 ≈ 350, Snapdragon 720G (2022 model) ≈ 550, against ≈ 2,050 here. It must be confirmed on the device in T1.6.1.

## Why targeted OCR doesn't lag
- **Everything runs in a worker:** the main thread never sees OCR, so the 50 ms long-task rule holds.
- **Most labels never need OCR:** in chapter 2, 84 of 98 labels are clean in the text layer. OCR runs only for the ~14 label blobs without a clean match: < 1 s of worker time per chapter on the tablet.
- **The pixel scan rides on renders we already do**, at the viewer's resolution; the indexer works outward from the current page (§3.5), so the chapter being read is done first.

## Costs and caveats
- **Bundle size:** tesseract.js core WASM ≈ 2.9 MB, plus `eng.traineddata` (≈ 4 MB "fast", ≈ 11 MB "best"); both must be bundled, since there is no network at runtime. That is far above the ~50 KB threshold in CLAUDE.md, so **it needs the user's approval**. It can be lazy-loaded only for scanned books.
- **Validated on one chapter of one book.** The pixel detector was tuned on that chapter; other scans (two-column layouts, left labels, noisy margins) need more fixture chapters before trusting the numbers.
- **On Android (v2), ML Kit's on-device text recognizer** (native, via a Capacitor plugin) is an alternative to WASM, probably faster on the tablet. It would mean two OCR paths, so it's only worth it if T1.6.1 shows WASM is too slow.
- **Fallback without any OCR:** pixel detection alone finds all 98 label positions; names can be inferred from the numbering sequence between clean neighbours (as the ground-truth draft tool does). That recovers the missing labels with lower confidence, at zero bundle cost.

## Outcome (2026-11-18)
The user approved label-crop OCR. Built in T1.2.0 with tesseract.js 7 and the `best_int` English model: on the private chapter, 84 labels come from the text layer, the other 14 (8 garbled, 6 missing) are read by OCR, none need guessing, and nothing else is named. Only the SIMD + LSTM engine build ships (~6 MB with the model).

## Recommendation (as written before the decision)
1. In T1.2.2, add **pixel-based label detection** for scanned books (pure ink-scan logic in `core`, fed by a bitmap from the render worker) plus **sequence-based naming**. No new dependency.
2. Optionally (user's call): add **label-crop OCR** with tesseract.js, lazy-loaded for scans only, to confirm names instead of inferring them.
3. Never run full-page OCR.
