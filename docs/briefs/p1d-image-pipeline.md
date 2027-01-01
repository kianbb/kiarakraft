# Phase 1D: one product image upload pipeline

## Problem

Product photos are validated well (`lib/product-image-input.ts`) but then uploaded and published byte for byte. Phone photos can carry GPS position, device and owner data in their metadata, and the public Cloudinary URL serves it. There are also three separate upload paths: `app/api/upload/image/route.ts`, `app/api/seller/products/[id]/images/route.ts` and `lib/actions/upload.ts`.

## Goal

One function in one module publishes a seller's product photo, and every path that remains uses it.

1. Validate with the existing `readProductImage`. Do not weaken it.
2. Make the public copy with `sharp`: apply the EXIF orientation, convert to sRGB, remove all metadata (EXIF, GPS, XMP, IPTC, comments), limit the longest side to 2400 px without enlarging, and encode at high quality. No other change to how the photo looks. Keep transparency where the source has it.
3. Keep the seller's original bytes unchanged but private: upload them to Cloudinary with `type: 'authenticated'` under the same `public_id` as the public copy, so no database change is needed. Nothing may return, log or link to the original's URL.
4. Upload the original first, then the public copy. If any step fails, remove what was uploaded and return the existing error shape. If cleanup also fails, log it with `lib/log.ts`, without URLs or personal data.
5. Deleting a product photo keeps today's rules about shared and order-history images. When the public asset is really deleted, delete its private original too. A missing original (every photo uploaded before this change) is not an error.
6. Remove upload code that nothing uses. First prove it is unused: check whether `components/seller/ImageUploadManager.tsx` and `lib/actions/upload.ts` are reachable from any page. Update tests that import removed code so the same behaviour is still tested on the path that remains.

Next.js image optimisation already serves WebP and AVIF at several sizes, so do not generate or store extra sizes. Put WebP and AVIF in the better order in `next.config` only if the version-matched Next.js documentation supports it.

## Out of bounds

Seller identity documents (`lib/seller-document*.ts`), category artwork, existing hosted images, database schema, visual design, historical scripts under `scripts/` except imports broken by a removal. Never call the real Cloudinary; use fakes. Never write a key-shaped literal in a test.

## Acceptance

Tests that show:

- a JPEG with GPS and orientation metadata comes out upright, the right size and with no metadata, while the private original is byte-identical;
- PNG transparency and WebP work; a small image is not enlarged;
- a failure at each step leaves nothing behind, and errors expose no provider detail;
- deletion removes both copies, tolerates a missing original, and keeps images that order history still needs;
- staging still refuses uploads.

`npm run verify` and `npm run test:integration` pass (PostgreSQL is running; say so if you cannot reach it). About 15 files; if it grows past 25, stop and say how to split it.

Leave changes uncommitted. End with: what changed, checks and results, what was not checked, open questions.
