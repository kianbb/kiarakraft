# Phase 3D: simple photo fixes for makers

A maker takes photos with a phone. Let them turn, crop and brighten a photo in the product form, without another app and without AI. The product must still look as it does in reality.

## Today

`product-photos.tsx` uploads a chosen file at once. `preparePhoto` reduces it in the browser, and the server keeps the uploaded file as a private original and makes a public copy (`lib/product-image-publish.ts`). Rotation stored by the camera is already applied. A sideways, badly framed or dark photo can only be removed and taken again. Nothing warns about a photo that is too small or too dark.

## What a maker gets

1. **After choosing files,** photos without a remark upload as today. No extra step for a good photo.
2. **"Adjust photo"** on each photo that has not been uploaded yet or failed, and a way to choose "adjust before uploading" for a new photo. One dialog with a large preview:
   - turn left, turn right;
   - crop: whole photo, or a square that can be moved and sized by touch, mouse and keyboard;
   - brightness: one slider with a few steps, from a little darker to clearly brighter;
   - "Show original", "Start again", "Use this photo", "Cancel".
3. **Remarks, not barriers.** If a chosen photo is smaller than 800 px on its long side, or clearly too dark, say so beside the photo in plain words with "Adjust" and "Use anyway". Measured in the browser; no AI.

Choose the simplest flow that gives these three things and describe it in your report. Changing photos that are already saved is out of scope.

## What must always be true

- **The original is kept.** The server receives the reduced original and the adjustment as data, stores the original privately as today, and applies the adjustment when making the public copy. The browser only previews. What the maker saw in the preview and the public copy agree in framing, and closely in brightness.
- **Colours stay honest.** Brightness changes all colours in the same way. No automatic white balance, saturation, sharpening or filters, and nothing that removes or invents parts of a picture.
- The adjustment is checked on the server: known fields only, whole quarter turns, a crop inside the picture and at least 400 px on each side after turning, brightness within the allowed steps. Anything else is refused and nothing is stored.
- A retry after a lost answer sends the same adjustment and never saves the photo twice (`uploadId`, `savedUpload`). An adjustment is not lost when an upload fails.
- Order, limits (8 photos), account check, file checks, metadata removal, moderation after a gallery change and the clean-up after a failed upload stay as they are. Shop pictures (`profile/picture.tsx`) and `/api/upload/image` for other uses behave as before.
- Large phone photos do not freeze the page; the preview works on a reduced copy and releases its memory.

## Limits

No new dependency: canvas in the browser, `sharp` on the server. No schema change. About 9 files of product code; stop and report past 14. Everything else on the product form, AI tips, background removal and video are out of scope.

## Acceptance

- Persian and English at 360, 390 and 1280 px and with 32 px text: no overflow, the dialog scrolls and its buttons stay reachable. WCAG 2.2 AA: every function by keyboard, the crop square included, with spoken position and size; focus returns to the photo; no information by colour alone. Turning left means left in both languages.
- Unit tests: checking the adjustment, and the geometry of turn plus crop for all four turns.
- Server tests with `sharp` on small drawn pictures with four different corners: each turn, crop after turn, camera rotation plus turn, transparency, brightness in both directions; the private original is byte for byte what was uploaded.
- Browser tests in both languages: turn and crop a picture with four coloured corners and check the picture that is sent to the provider or its adjustment data; small and dark remarks with "Use anyway"; cancel; a failed upload that keeps the adjustment; keyboard only. Every button has a test.
- Keep the meaning of existing tests.

Run only typecheck, eslint, prettier and `npm test`, one at a time; no builds or servers. You may run `npx prisma generate`. Claude runs the rest. Leave changes uncommitted. End with: what changed, checks and results, what was not checked, open questions.
