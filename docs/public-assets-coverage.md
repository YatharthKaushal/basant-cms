# Public assets: coverage by the CMS

Audit of every file in the website's `public/` folder (88 files) against the CMS, and what was added to close the gaps.
Method: every file was looked for in `src/`, `scripts/`, `index.html`, `api/`, the manifest and the built pages; the CMS side was read from
the schema itself (`scripts/slot-snapshot.mjs` lists every picture and film slot with its default path); and the final test was to
build the website from a snapshot in which every slot holds a marker picture and list the local `/imgs/` and `/video/` paths still left in the
HTML. Whatever is left is a placement that no slot reaches. Template-built paths (the `-480` and `-800` renditions made by `asset()` in
`web-images.ts`) were followed to their parent.

Classes: **(a)** unused, **(b)** covered (reachable through a CMS slot), **(c)** content that was not covered,
**(d)** structural or not suitable for editing.

## Result

| | Before | After this change |
|---|---|---|
| (a) unused | 12 | 12 |
| (b) covered | 47 | 55 |
| (c) content, not covered | 10 | 2 |
| (d) structural | 19 | 19 |
| **Files** | **88** | **88** |

The two files still in (c) are left out on purpose (see "Left out" and "Needs a decision"). There are no PDFs or other documents in `public/`
(see decision 4), no font files (fonts come from the `@fontsource` packages and are bundled into the build), no robots.txt or sitemap in `public/` (the build writes them).
Nothing was deleted from `public/`.

## Placements that were hard-coded, now covered

A file can be covered in one place and still sit hard-coded in another. These placements of already covered files were not reachable
and are now slots (11 new picture and film slots, each with a frame measured from the built site, so an upload is cropped to the box the page gives it):

| Where on the site | CMS entry and field | Frame (measured) |
|---|---|---|
| Infrastructure, "On the Shop Floor": four square clips. The Media Room "Shop-floor shorts" row shows the same four | `infrastructure` : `floor.clips[].video` (4, fixed count) | 1:1 box, films up to 20 s |
| Quality, film beside the headline | `quality` : `hero.video` | 16:9 box, up to 20 s |
| Quality, award plaque photo beside the award list | `quality` : `certifications.awardImage` | 3:4 box |
| Quality, two shop-floor photos under the traceability steps (with captions) | `quality` : `traceability.photos[].image` and `.caption` (2, fixed count) | variable box, cropped to the default shape |
| Media Room, film at the top of the page | `media` : `hero.video` | 16:9 box, up to 20 s |
| Home, photo beside the Quality and certification band (its caption was already editable) | `home` : `quality.image` | natural box, cropped to the default shape |
| Industries, photograph at the top of the page | new entry `industries-page` ("Industries page header") : `hero.image` | 8:5 box |

Why a new entry for Industries: `industries` is a root list (its three items are read by position and by the `[]` paths in the frames), so it cannot
also hold a page-level field without changing its shape. A small separate entry keeps the old one untouched.

The Media Room and Infrastructure share one set of shop-floor clips on purpose: the two rows use the same `ClipRow` styles (a square, at most 368 px), so
the frame measured on Infrastructure holds on the Media Room too, and an editor changes a clip once.

## Captions and descriptions beside editable pictures

A picture that can be replaced while its caption or screen-reader text stays fixed would end up saying the wrong thing. These were hard-coded and are now text fields
(the default is the exact wording the page had, so nothing changes until someone edits it):

| Page | Fields |
|---|---|
| About | `hero.caption`, `timeline.awardCaption`, `timeline.awardLinkLabel` (what the plaque link says to screen readers), `leadership.photoCaption`, `team.caption` |
| Infrastructure | `hero.caption`, `hero.footageLabel` (film description for screen readers), `metrology.caption` |
| Quality | `hero.caption`, `hero.videoLabel`, `cmm.imageCaption`, and the two traceability photo captions |
| Media Room | `hero.caption`, `hero.videoLabel` |
| Home | `hero.videoLabel`, `film.videoLabel` (one description for both cuts of the film; it used to sit inside the film object where it could not be edited) |

Already editable and left as they were: footer thumbnails (alt and card text), machine photos (alt and caption), About development photos (alt),
Contact photo captions, Careers hero and culture captions, Industries film and photo captions, Basant TV clip titles, concept film titles, service titles.
Pictures that are purely decorative carry `alt=""` on purpose (the Home destination cards, the quote band above the footer, the guide cards); they need no text.

## Update, 19 December 2026: Capabilities pages are now editable (photos and films)

The largest gap above (the Capabilities hub and the five capability pages) is closed for pictures, films and photo captions. New entry **Capabilities photos and films** (`capabilities`, group Pages), 24 slots, each with a frame measured from the built site:

| What | Path | Frame |
|---|---|---|
| Capabilities page film beside the headline, and its screen-reader description | `hub.hero.video`, `hub.hero.videoLabel` | 16:9 box, films up to 20 s |
| The two "Inside the plant" films and their titles | `hub.films[].video`, `.title` | 16:9 box |
| The six workflow step pictures (Scan, CAD, CAM, Machining, CMM, FAI) | `steps.<id>.image` | each cropped to its own default shape (they differ), so each is its own slot, not a list |
| The five capability card photos | `cards[].image` | 8:5 box |
| The header photo of each capability page | `pages[].hero` | 8:5 box |
| The photo beside each page's introduction, and its caption | `overview.<page>.image`, `.caption` | 4:3 on four pages, 16:9 (natural) on 5-axis machining |

**Wording (same day, second change):** six more entries in the sidebar group **Capabilities**: `capabilities-hub` ("Capabilities page wording": every heading, text, the six workflow steps, the two tables, the four questions, and the headings the five pages share) and one entry per capability page (`cap-<slug>`: label, two-line title, subheading, summary line, introduction, the four scope cards, the five process steps and the questions). Counts are fixed (cards, steps, questions, headline lines), each text keeps about its current length, and the "at a glance" tables are not editable because they are built from the verified facts (machines, certificates). A text that quotes a machine model (for example the 5-axis introduction) becomes plain text once edited and no longer follows the Installed machines entry. With an empty snapshot the prerendered HTML of all 23 pages and the 404 is byte-identical to before; an edit to each kind of field (hub text, step name, table cell, question, shared heading, page subheading, scope card, question) was built and found on the right pages.
Checks: with an empty snapshot the prerendered HTML of all 23 pages and the 404 page is byte-identical to the build before this change (only bundle file names differ). With every slot holding a marker picture all 24 slots are found on their pages. All 24 new frames were added to `defaults/slot-frames.json` and no existing frame changed.
Restoring the stock pictures that Basant's own photos replaced on these pages (Hexagon scanner, CAD/CAM, height gauge) is now possible through this entry's history, once someone saves them there; see `drive-media-changelog.md`.

## Left out (with the reason)

- **Capabilities hub, the five capability pages and the Home "How the work runs" steps** (about 30 placements: photos of the machines, the CMM room and the operators; stock process references;
  the hero films `hero-01` and `hero-03`; the MUVL card). Their content lives in `src/data/capabilities.ts` and is code, not CMS content (see
  `website-requests-coverage.md`), and another change was fixing a hydration problem in exactly those pages while this audit ran, so they were not touched. One file is
  reachable only there: `imgs/web/cmm-inspection.webp` (and its two renditions).
- **Technical guide pictures** (the cards on the Media Room and the guide page headers). The picture is chosen by name in each guide's markdown front matter and the guides are generated
  by `scripts/articles.mjs`: they are code content.
- **The 404 page photo** (`factory-front.webp`). An error page decoration, not content an editor asks for. The same file is already editable elsewhere.
- **The logo**: inline vector artwork in `src/ui/Logo.tsx` and `logo-paths.json` (the brand book says never to retype it), not a file in `public/`.
- **Icons and manifest**: see class (d) below. A favicon set needs several sizes and a rebuilt manifest; swapping one file would leave the others stale.
- **The `-480` and `-800` renditions** of the web reference pictures: derived sizes of a covered picture. When an editor replaces the main picture the page drops the `srcSet`, so no stale rendition is ever shown.

## Needs a decision

1. **Capabilities pages as CMS content.** Making the hub and the five pages editable (photo and caption per section, hero films, the six process-step images that Home also uses) is the largest remaining gap.
   It should wait until the hydration fix there has landed. Say if Basant wants it.
2. **Default share picture** (`social/default.jpg`). Every page has its own share-picture slot (`seo:<page>.image`), which covers all 17 pages. The file is only the fallback for pages
   that have none, guides, 404 and admin, and the head code reads it as a plain path. Making the fallback itself editable would need a new slot that never appears on a page (so it cannot be measured by the page-box pipeline, and the frames test would have to exempt it, like the share pictures). Recommended: leave as is.
3. **Scanner video.** The PDF asks for "a photo or video" of Basant's own Hexagon scanner. The Quality scanner slot takes a picture only; a film would need a layout choice (the section is built around a picture). Pending Basant's material anyway.
4. **Downloadable documents.** There are none in `public/`: certificate PDFs were deliberately not published pending Basant's distribution approval (`docs/required-images.md` in the website). The internship flyer is a link field
   (`careers` : `internships.flyerUrl`) and so can point to a PDF hosted elsewhere. The asset library only accepts pictures and films (`lib/assets.mjs`), and was not extended. If Basant wants to upload brochures or certificates through the CMS, that is a change to the upload rules (a new resource type, size and type limits, a download link component).
5. **Unused files.** 12 files are not referenced anywhere (class (a)). They cost nothing at run time (the build copies them but no page loads them). Delete them, or keep them for later use? Nothing was deleted. Note that `WEB_IMAGES.engineers` and `WEB_IMAGES.machining` in `web-images.ts` are defined and never used.
6. **Favicons and logo**: structural today. If Basant wants an editor for them, it needs an image-resize step in the build.

## Reverse check

Every default picture and film path of the 109 slots, and every media path in `defaults/cms-defaults.json` (55 paths), exists in `public/`: no slot points at a missing file.

## Requested changes in the PDF, checked again for assets

All asset-related items in "Basant website: status of requested changes" are covered: industry films (point 1, slots exist, seeded with plant footage), Infrastructure hero film (3a), machine photos (3b), scanner photo (4, picture only: see decision 3),
Careers hero (5), flyer and Google Form links (6; the flyer is a link, not an upload: decision 4), Contact photo (9), social thumbnails (14), Services pictures (15), the Home film and its phone cut (17),
Quality CMM film (12), the plaque beside the timeline (a slot on About, and now also on Quality), founder photos (13), news photos (22), client logos, concept films. The "official BASANT logo" (23 November meeting) is inline artwork (see Left out).

## Checks run on this change

- `npx tsc --noEmit` in the website: clean. `npm test` in the CMS: all pass (the "every slot has a measured frame" test included), plus `test/public-assets.test.mjs` for the new slots and fields.
- Empty snapshot: the prerendered HTML of all 23 pages and the 404 page is identical to the build before this change (the website's own defaults are the exact previous literals).
- Awkward uploads (a very wide 5000 x 1500 or a very tall 2000 x 6000 picture, or a 90 s film, in every slot that shows a default, 90 slots including all 11 new ones), put through `validate`, `sparsify`, `toSnapshot` and the delivery URLs: 924 picture boxes on 22 pages at 1440, 1024, 768 and 390 px wide, page heights and horizontal overflow all unchanged. Reverting to the empty snapshot gave the baseline HTML again.
- Text edits of every new caption and description field render on the page, and a clip title edited on Infrastructure also shows in the Media Room.

## Re-measuring frames

The new slots were measured with the pipeline in the README ("Upload guard"): `scripts/slot-snapshot.mjs` (wide and tall), the website build, `scripts/measure-slots.mjs`, `scripts/frames-merge.mjs`.
Only new keys were added to `defaults/slot-frames.json`; every existing frame came out unchanged. The Infrastructure and Media Room clip boxes were also compared directly: identical (squares of 302, 214, 345 and 287 px at 1440, 1024, 768 and 390 px wide). Run it again after any change to the layout around these slots.

## All files

"Now" says what changed in this audit. Class codes: a unused, b covered, c content not covered, d structural.

| File | Class | Reason, or the CMS slot that reaches it | Now |
|---|---|---|---|
| `icon/apple-touch-icon.png` | (d) | home-screen icon, linked from index.html; part of the icon set | same |
| `icon/favicon-96x96.png` | (a) | not linked by index.html or the manifest (left over from the favicon generator) | same |
| `icon/favicon.ico` | (d) | browser icon, linked from index.html | same |
| `icon/favicon.svg` | (d) | browser icon (logo mark on a tile), linked from index.html | same |
| `icon/site.webmanifest` | (d) | web app manifest, linked from index.html | same |
| `icon/web-app-manifest-192x192.png` | (d) | manifest icon | same |
| `icon/web-app-manifest-512x512.png` | (d) | manifest icon, also the Organization logo in the structured data | same |
| `imgs/generated/career-learning.webp` | (b) | careers:hero.image | same |
| `imgs/photos/ams-machining-center.webp` | (b) | home:destinations[1].image; infrastructure:floor.photos[1].image; infrastructure:software.items[2].media; careers:why.items[0].image (also placed, not editable: Capabilities pages) | (b) after: quality:traceability.photos[1].image |
| `imgs/photos/cmm-room.webp` | (b) | machines:[2].image; home:destinations[4].image; about:development.items[2].image; industries:[1].image; infrastructure:metrology.image; quality:cmm.image; careers:why.items[2].image; media:press.leadImage (also placed, not editable: Capabilities pages, Home "How the work runs" steps, guide pages, guide cards) | (b) after: home:quality.image |
| `imgs/photos/cmm-training.webp` | (b) | about:values.items[3].media; infrastructure:software.items[0].media; careers:team.image (also placed, not editable: Capabilities pages, Home "How the work runs" steps) | same |
| `imgs/photos/cnc-line.webp` | (b) | seo:home.image; about:roots.image | (b) after: industries-page:hero.image |
| `imgs/photos/eepc-silver-award.webp` | (b) | about:timeline.awardImage | (b) after: quality:certifications.awardImage |
| `imgs/photos/exhibition-stall.webp` | (b) | about:leadership.photo; media:press.archiveImage | same |
| `imgs/photos/factory-aerial.webp` | (b) | contact:location.image | same |
| `imgs/photos/factory-front.webp` | (b) | site:social[0].image; home:destinations[0].image; about:hero.image; about:development.items[0].image (also placed, not editable: 404 page) | same |
| `imgs/photos/factory-wide.webp` | (a) | named in the photo table (media.ts) but no page or article shows it | same |
| `imgs/photos/haas-ec400-pallet-pool.webp` | (b) | about:values.items[1].media; infrastructure:floor.photos[0].image | same |
| `imgs/photos/haas-ec400.webp` | (b) | machines:[1].image; home:destinations[3].image | same |
| `imgs/photos/machine-shop.webp` | (b) | site:enquiryImage (also placed, not editable: guide cards, guide pages) | same |
| `imgs/photos/machining-center-fixture.webp` | (b) | home:parts.image; about:values.items[0].media; infrastructure:floor.photos[2].image; careers:why.items[1].image (also placed, not editable: Capabilities pages, Home "How the work runs" steps, guide pages, guide cards) | same |
| `imgs/photos/mazak-operator-panel.webp` | (b) | about:values.items[2].media; infrastructure:software.items[1].media (also placed, not editable: Capabilities pages, Home "How the work runs" steps) | same |
| `imgs/photos/mazak-operator.webp` | (b) | site:social[1].image; about:purpose.items[0].media; infrastructure:floor.photos[3].image (also placed, not editable: Capabilities pages) | (b) after: quality:traceability.photos[0].image |
| `imgs/photos/mazak-variaxis-c600.webp` | (b) | machines:[0].image; home:destinations[2].image; about:development.items[1].image; industries:[0].image (also placed, not editable: Capabilities pages, guide pages, guide cards) | same |
| `imgs/photos/mazak.webp` | (b) | seo:industries.image; about:values.items[5].media; careers:paths.items[1].media | same |
| `imgs/photos/muvl-component.webp` | (b) | about:purpose.items[1].media; contact:photo.image (also placed, not editable: Capabilities pages) | same |
| `imgs/photos/shop-floor.webp` | (b) | site:social[2].image (also placed, not editable: Capabilities pages, guide pages, guide cards) | same |
| `imgs/photos/turning-center-operator-2.webp` | (b) | about:team.image; careers:why.items[3].image | same |
| `imgs/photos/turning-center-operator.webp` | (b) | infrastructure:floor.photos[4].image; careers:paths.items[0].media | same |
| `imgs/photos/turning-center-turret.webp` | (b) | about:values.items[4].media; industries:[2].image; infrastructure:floor.photos[5].image | same |
| `imgs/web/cad-to-component-480.webp` | (d) | responsive rendition (srcSet) of imgs/web/cad-to-component.webp; the page picks it by screen width, and a CMS replacement of the main picture drops the srcSet | same |
| `imgs/web/cad-to-component-800.webp` | (d) | responsive rendition (srcSet) of imgs/web/cad-to-component.webp; the page picks it by screen width, and a CMS replacement of the main picture drops the srcSet | same |
| `imgs/web/cad-to-component.webp` | (b) | services:items[1].image (also placed, not editable: Capabilities pages, Home "How the work runs" steps) | same |
| `imgs/web/cmm-inspection-480.webp` | (d) | responsive rendition (srcSet) of imgs/web/cmm-inspection.webp; the page picks it by screen width, and a CMS replacement of the main picture drops the srcSet | same |
| `imgs/web/cmm-inspection-800.webp` | (d) | responsive rendition (srcSet) of imgs/web/cmm-inspection.webp; the page picks it by screen width, and a CMS replacement of the main picture drops the srcSet | same |
| `imgs/web/cmm-inspection.webp` | (c) | Only placed on the Capabilities CMM page (data/capabilities.ts, a code page) | (c) left out: Capabilities pages are code and being edited by another agent |
| `imgs/web/engineers-at-cnc-480.webp` | (a) | rendition of an unused picture | same |
| `imgs/web/engineers-at-cnc-800.webp` | (a) | rendition of an unused picture | same |
| `imgs/web/engineers-at-cnc.webp` | (a) | WEB_IMAGES.engineers is defined but no page uses it | same |
| `imgs/web/five-axis-cutting-480.webp` | (d) | responsive rendition (srcSet) of imgs/web/five-axis-cutting.webp; the page picks it by screen width, and a CMS replacement of the main picture drops the srcSet | same |
| `imgs/web/five-axis-cutting.webp` | (b) | industries:[0].referenceImage | same |
| `imgs/web/industrial-3d-scanning-480.webp` | (d) | responsive rendition (srcSet) of imgs/web/industrial-3d-scanning.webp; the page picks it by screen width, and a CMS replacement of the main picture drops the srcSet | same |
| `imgs/web/industrial-3d-scanning-800.webp` | (d) | responsive rendition (srcSet) of imgs/web/industrial-3d-scanning.webp; the page picks it by screen width, and a CMS replacement of the main picture drops the srcSet | same |
| `imgs/web/industrial-3d-scanning.jpg` | (a) | original JPEG of a picture the site serves as .webp; nothing references the JPEG | same |
| `imgs/web/industrial-3d-scanning.webp` | (b) | seo:services.image; quality:scanner.image; services:items[0].image (also placed, not editable: Capabilities pages, Home "How the work runs" steps) | same |
| `imgs/web/machined-brackets-480.webp` | (d) | responsive rendition (srcSet) of imgs/web/machined-brackets.webp; the page picks it by screen width, and a CMS replacement of the main picture drops the srcSet | same |
| `imgs/web/machined-brackets.webp` | (b) | industries:[1].referenceImage | same |
| `imgs/web/machined-housing-480.webp` | (d) | responsive rendition (srcSet) of imgs/web/machined-housing.webp; the page picks it by screen width, and a CMS replacement of the main picture drops the srcSet | same |
| `imgs/web/machined-housing-800.webp` | (d) | responsive rendition (srcSet) of imgs/web/machined-housing.webp; the page picks it by screen width, and a CMS replacement of the main picture drops the srcSet | same |
| `imgs/web/machined-housing.webp` | (b) | services:items[2].image | same |
| `imgs/web/precision-milling-480.webp` | (a) | rendition of an unused picture | same |
| `imgs/web/precision-milling-800.webp` | (a) | rendition of an unused picture | same |
| `imgs/web/precision-milling.webp` | (a) | WEB_IMAGES.machining is defined but no page uses it | same |
| `imgs/web/prototype-printing-480.webp` | (d) | responsive rendition (srcSet) of imgs/web/prototype-printing.webp; the page picks it by screen width, and a CMS replacement of the main picture drops the srcSet | same |
| `imgs/web/prototype-printing-800.webp` | (d) | responsive rendition (srcSet) of imgs/web/prototype-printing.webp; the page picks it by screen width, and a CMS replacement of the main picture drops the srcSet | same |
| `imgs/web/prototype-printing.webp` | (b) | services:items[3].image (also placed, not editable: Capabilities pages) | same |
| `imgs/web/sources.json` | (a) | licence and source record of the stock pictures; no code reads it (keep it as the attribution record) | same |
| `imgs/web/titanium-impeller-480.webp` | (d) | responsive rendition (srcSet) of imgs/web/titanium-impeller.webp; the page picks it by screen width, and a CMS replacement of the main picture drops the srcSet | same |
| `imgs/web/titanium-impeller.jpg` | (a) | original JPEG of a picture the site serves as .webp; nothing references the JPEG | same |
| `imgs/web/titanium-impeller.webp` | (b) | industries:[2].referenceImage | same |
| `social/default.jpg` | (c) | Fallback share picture (head.ts) for pages with no share picture of their own, guides, 404, admin. All 17 pages have a share-picture slot (seo:<page>.image) so a page can override it; the fallback itself is not a slot | (c) decision: see "Needs a decision" |
| `social/home.jpg` | (a) | no page or head uses it (the home share picture is cnc-line.webp) | same |
| `video/band-factory.mp4` | (b) | media:tv.clips[2].video | same |
| `video/band-factory.webp` | (b) | media:tv.clips[2].video | same |
| `video/basant-at-work-portrait.mp4` | (b) | home:film.videoPortrait | same |
| `video/basant-at-work-portrait.webp` | (b) | home:film.videoPortrait | same |
| `video/basant-at-work.mp4` | (b) | home:film.video | same |
| `video/basant-at-work.webp` | (b) | home:film.video | same |
| `video/clip-haas-ec400.mp4` | (c) | no slot before; placed at infrastructure:floor.clips[3].video | (b) now: infrastructure:floor.clips[3].video |
| `video/clip-haas-ec400.webp` | (c) | no slot before; placed at infrastructure:floor.clips[3].video | (b) now: infrastructure:floor.clips[3].video |
| `video/clip-machining-center.mp4` | (c) | no slot before; placed at infrastructure:floor.clips[0].video | (b) now: infrastructure:floor.clips[0].video |
| `video/clip-machining-center.webp` | (c) | no slot before; placed at infrastructure:floor.clips[0].video | (b) now: infrastructure:floor.clips[0].video |
| `video/clip-mazak.mp4` | (c) | no slot before; placed at infrastructure:floor.clips[1].video | (b) now: infrastructure:floor.clips[1].video |
| `video/clip-mazak.webp` | (c) | no slot before; placed at infrastructure:floor.clips[1].video | (b) now: infrastructure:floor.clips[1].video |
| `video/clip-turning-turret.mp4` | (c) | no slot before; placed at infrastructure:floor.clips[2].video | (b) now: infrastructure:floor.clips[2].video |
| `video/clip-turning-turret.webp` | (c) | no slot before; placed at infrastructure:floor.clips[2].video | (b) now: infrastructure:floor.clips[2].video |
| `video/cmm-impeller.mp4` | (b) | industries:[2].video; quality:cmm.footage | same |
| `video/cmm-impeller.webp` | (b) | industries:[2].video; quality:cmm.footage | same |
| `video/hero-01.mp4` | (b) | home:hero.video; industries:[0].video; media:tv.clips[0].video (also placed, not editable: Capabilities pages) | same |
| `video/hero-01.webp` | (b) | home:hero.video; industries:[0].video; media:tv.clips[0].video (also placed, not editable: Capabilities pages) | same |
| `video/hero-02.mp4` | (b) | media:tv.clips[3].video | same |
| `video/hero-02.webp` | (b) | media:tv.clips[3].video | same |
| `video/hero-03.mp4` | (b) | industries:[1].video; media:tv.clips[1].video (also placed, not editable: Capabilities pages) | (b) after: quality:hero.video |
| `video/hero-03.webp` | (b) | industries:[1].video; media:tv.clips[1].video (also placed, not editable: Capabilities pages) | (b) after: quality:hero.video |
| `video/hero-04.mp4` | (b) | media:tv.clips[4].video | (b) after: media:hero.video |
| `video/hero-04.webp` | (b) | media:tv.clips[4].video | (b) after: media:hero.video |
| `video/plant-n2e.mp4` | (b) | infrastructure:hero.footage | same |
| `video/plant-n2e.webp` | (b) | infrastructure:hero.footage | same |
