# Basant CMS

Edit the content of the Basant Autotech LLP website, publish it, and rebuild the site.

- **Editing:** every page's text, contact details, certificate numbers, links and (once filled) photos and videos. The
  editor shows the website's current content and stores only what you change, so anything you leave alone keeps following
  the website's own defaults.
- **Publishing:** *Publish* turns all edits into a numbered release and calls the synq webhook that rebuilds the website.
  The website build pulls the latest release from `GET /api/v1/public/snapshot` (Bearer `CMS_READ_TOKEN`).
- **Never a shift:** the website merges a release over its built-in defaults field by field, and falls back to the default
  for anything missing or malformed. With no release at all the site builds exactly as it does without the CMS.

One Node service (no build step): `server.mjs` (API and screens), `lib/` (schema engine, entries, releases, assets,
auth), `web/` (admin screens), `defaults/cms-defaults.json` (the website's built-in content, from the website's
`npm run cms:defaults`; refresh with `npm run defaults:sync` when the website's copy changes).

## Run locally

```
cp .env.example .env      # fill MONGODB_URI, ADMIN_USER, ADMIN_PASSWORD, CMS_READ_TOKEN
npm install
npm start                 # http://localhost:3000
npm test                  # schema tests, plus API tests when a MongoDB is reachable (TEST_MONGODB_URI)
```

MongoDB 5 and later needs a CPU with AVX; on older machines use `mongo:4.4`.

## Response format

Every API answer is one of `{ ok: true, data, meta?, requestId }` or
`{ ok: false, error: { code, message, fields?, details? }, requestId }`. Codes: `VALIDATION_FAILED` 400, `UNAUTHENTICATED`
401, `FORBIDDEN` 403, `NOT_FOUND` 404, `METHOD_NOT_ALLOWED` 405, `CONFLICT` 409, `ASSET_IN_USE` 409,
`PAYLOAD_TOO_LARGE` 413, `UNSUPPORTED_MEDIA` 415, `RATE_LIMITED` 429, `INTERNAL` 500, `UPSTREAM_FAILED` 502,
`SERVICE_UNAVAILABLE` 503.

## Adding a page to the CMS

1. In the website, wrap its data module: `const DEFAULT_X = {…}`, `export const X = fromCms('x', DEFAULT_X)`, and add it to
   `src/cms/defaults.ts`.
2. `npm run defaults:sync`. The editor for `x` appears, inferred from the defaults.
3. Add anything the defaults cannot say (photo slots, list limits, section toggles) in `lib/annotations.mjs`.

## History and rollback

- **Page history.** Every save, reset and restore of a page keeps a copy of the page (newest 50 per page). The editor's **History** button lists them with who and when, and **Restore** puts one back. A restore is itself a new entry, so it can be undone. A picture deleted from the library since is dropped to the site default instead of blocking the restore.
- **Release rollback.** Each release keeps the editor data it was published from. On the **Publishing history** screen, **Restore** on an older release either restores the pages as drafts (review, then publish) or rolls the live site back at once (restores and publishes a new release, then rebuilds the website). All pages are checked first; if any cannot be restored, nothing changes. Releases published before this existed cannot be restored.
- API: `GET /api/v1/entries/:key/history`, `POST /api/v1/entries/:key/history/:version/restore`, `POST /api/v1/releases/:id/restore` with `{ dryRun?, publish?, note? }`.

## Downloads

- **A file:** *Download* on any card in **Files** gives the original file (the format it was uploaded in). `GET /api/v1/assets/:id/download` redirects to it.
- **A page or section:** *Export* in the editor offers `content.json` with every picture and film in its original format (a ZIP), or the JSON alone.
- **Everything:** *Export* on the Overview does the same for all pages; **Files** has *Download all files (.zip)*.
- API: `GET /api/v1/export?entries=home,about&media=1` (omit `entries` for all pages, `media=0` for JSON only) and `GET /api/v1/export/files`.

`content.json` has an `index` (the pages, and every file with the page and field that uses it) and `entries` (each page's text and
settings as the editor shows them: edits over the website defaults, saved or not yet published). Each picture or film slot becomes
`{ source, file, alt }` with `file` the path inside the ZIP: `library` (uploaded in the CMS), `website` (the website's own file that
the page still shows) or `external` (address only). See `docs/website-requests-coverage.md` for where each client request is managed.

## Upload guard (pictures and films)

Every picture and film slot has the frame the website really gives it, measured from the built site and stored in `defaults/slot-frames.json`. The editor crops, sizes and checks each upload against it, so a replacement can not change the page layout.

- **Editor:** "Upload new" and "Choose from library" open a crop dialog that shows the exact frame (and, where the page crops differently per screen, the part every screen shows). Files too small for the spot are refused; films get a start and end and are capped to the length the page was built for. A crop is stored with the slot (`{ assetId, crop, trim }`); the original file in the library is never changed.
- **Server:** `validate` makes any crop exactly the slot's shape and refuses too-small files; `deliveryUrl` serves the crop at the slot's ratio and never upscales.
- **Shared rules:** `web/lib/media-spec.js` (used by the editor and the server alike).
- **Re-measure after the website's layout changes:** build the website from `node scripts/slot-snapshot.mjs <snapshot.gen.json> <slots.json> wide` and again with `tall`, run `scripts/measure-slots.mjs` (in the website) on each, then `node scripts/frames-merge.mjs <slots.json> <raw-wide.json> <raw-tall.json> <website>/public`.
- **Modes:** `frame` (fixed box on the page), `variable` (box changes with the screen; cropped to the default picture's shape), `natural` (the page sizes itself to the picture; cropped to the default's exact shape).
