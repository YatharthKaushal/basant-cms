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
