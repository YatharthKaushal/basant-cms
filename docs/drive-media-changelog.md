# Drive folder "Pics and videos for Synquic": what was reviewed, used, and replaced

Date: 19 December 2026. Source: the Drive folder the project manager shared (56 files, about 4.8 GB, most of it raw video).
Request: "check everything that lines up with the website, find what is in the pending checklist, and put it on the website".
The pending checklist is the "What we need from Basant" list in `docs/Basant website - status of requested changes.pdf`.

## 1. How the files were judged

1. Listed and downloaded every file. Converted HEIC photos to JPEG, probed every video (length, size, audio) and pulled four frames from each, so every file was actually looked at.
2. Compared each photo with the photos already in `public/imgs/photos` (a perceptual hash plus a side-by-side look at contact sheets). Photos the site already has were not added again. Videos were judged by eye against the existing clips (they are the same footage, not byte-checked).
3. Matched what was left against the pending checklist and against the stock ("Illustrative image") pictures the site still shows, because the checklist and the earlier design notes ask for Basant's own pictures instead of stock.
4. Only used a file when what it shows is plain from the picture itself and it fills a place that already exists. No new page, no new section, no layout change. Every swapped picture sits in a frame that is fixed at 4:3 with the picture cropped to fill it, so nothing on the page can move.

## 2. What was added to the website

| New file in `public/imgs/photos/` | Source in the Drive folder | Why this file |
|---|---|---|
| `founder-ak-jain.webp` (800x800) | `AKjain profile pic.jpg` | Checklist item "Founder photos for A. K. Jain and Tushar Jain". It is the only portrait in the folder. The About page already had a portrait slot on each founder card, empty. Cropped square from the top of the original so the head and shoulders sit centred. Tushar Jain's card stays without a photo until one arrives. |
| `hexagon-scanner.webp` (564x478) | frame at 2.2 s of `Hexagon Scanner.mp4` | Checklist item "Photo or video of Basant's own Hexagon scanner". The clip shows an engineer guiding an arm that reads "Absolute Arm" with a red laser line over an impeller on a granite table. Picked the frame where the arm, the laser line and the part are all visible. Used as a still because the Quality scanner slot takes a picture. The make and model are not stated anywhere on the site, because Basant has not confirmed them (the model field is still empty). |
| `cad-cam-user.webp` (900x675) | `Capability - User on CAM.jpg` | Real photo of the CAD/CAM work, replacing a stock CAD illustration. Cropped to 4:3 so the monitor, the 3D model on screen and the engineer are all in frame. |
| `height-gauge-inspection.webp` (1184x888) | `IMG-20261127-WA8388.jpg` | Real photo of a Basant inspector measuring a machined housing with a height gauge on a granite plate, replacing a stock picture of a CMM. It is measurement, not a CMM, so the caption says exactly that. Cropped to 4:3 from the top half of a tall photo. |
| `impeller-5axis.webp` (1200x900) | frame at 9 s of `Part vid on 5axis.mp4` | Real Basant impeller on its fixture in the five-axis machine, replacing a stock picture of a "STEP-NC impeller" on the Energy industry of the Industries page. |

Pictures are the website's own defaults, so they appear with no CMS edit. Editors can still replace each of them in the CMS.

## 3. Where each new picture is used, and what it replaced

Old files were not deleted. They stay in `public/imgs/web/` and in the git history, and the stock entries still exist in `src/data/web-images.ts`.

| Where on the site | Before (stock, credited) | Now (Basant's own) | CMS editable |
|---|---|---|---|
| About, founders, A. K. Jain card | empty (no portrait) | `founder-ak-jain` | yes, `about` Portrait |
| Quality, "Hexagon 3D Scanning" section | `industrial-3d-scanning` ("Dell Precision laptop and Steinbichler 3D scanner", Jakub Rychecky, CC BY 2.0). Caption said it did not show Basant's scanner | `hexagon-scanner`, caption "A Basant engineer scans an impeller with the Hexagon arm scanner." | yes, `quality` Scanner photo |
| Services, "3D scanning" card | same `industrial-3d-scanning` | `hexagon-scanner` | yes, `services` item picture |
| Services, "CAD modelling" card | `cad-to-component` ("CAD model and CNC machined part", Mike1024, public domain) | `cad-cam-user` | yes, `services` item picture |
| Industries, Energy reference photo | `titanium-impeller` ("STEP-NC impeller", Loffredo, CC BY-SA 4.0) | `impeller-5axis`, caption unchanged ("Bladed rotating component held in a machining fixture") | yes, `industries` Reference photo |
| Capabilities, Reverse engineering page, overview picture and cards | `industrial-3d-scanning` | `hexagon-scanner` | no, the Capabilities pages are not in the CMS yet |
| Capabilities, CMM and metrology page, overview picture | `cmm-inspection` ("5 Axis Scanning CMM", AB Technology, CC BY-SA 4.0) | `height-gauge-inspection` | no |
| Capabilities, CAD/CAM page, overview picture | `cad-to-component` | `cad-cam-user` | no |

Captions and alt texts describe only what the picture shows. Stock pictures carried an "Illustrative image" credit; the real ones show "Basant plant, Jalandhar".

## 4. How to get the old pictures back

- **Restore to default** in the CMS returns a page to what the website ships, which is now the new Basant photos.
- **The old stock pictures** were uploaded to the CMS file library (named "Previous default: ...") and saved into the page history of the pages that can hold them (Quality, Industries, Services). To bring one back: open the page, History, find the entry that starts "Previous default (stock): ..." and Restore it. That makes a draft to review before publishing.
- **Licence and a known limit:** the Quality and Industries pictures were stock images that must show their credit. The CMS treats every picture an editor sets as Basant's own, so under a restored stock picture the site prints "Basant plant, Jalandhar", which would be wrong. To keep it honest, the restorable entries put the full credit and the words "Illustrative stock image, not Basant's own" into the caption text above it. If a stock picture is restored, check that caption before publishing. The Services "3D scanning" stock picture (CC BY 2.0) cannot carry its credit through the CMS, so it was put in the library only and is not offered as a restorable history entry. The Services page cannot restore it safely without code.
- **Capabilities pages** are not in the CMS. To restore the stock pictures there, change the three lines in `src/data/capabilities.ts` back to `WEB_IMAGES.scanner`, `WEB_IMAGES.inspection` and `WEB_IMAGES.cad` (the files and credits are still in the repo).

## 5. Reviewed and deliberately not used

| File(s) | What it is | Why not used |
|---|---|---|
| 9 HEIC photos and 6 JPEG photos matching existing site photos (award plaque, Mazak, Haas, AMS, turning center, CMM training, MUVL component, exhibition stall, shop floor) | Same subjects as photos already on the site | Already there. Not added twice. |
| `0255722-00 BASANT AUTOTECH LLP.pdf`, `ISO 9001-2015-BASANT.pdf`, `Gold.pdf` | AS9100D/ISO 9001 certificate (Intertek), ISO 9001 (QRO), MSME ZED Gold | The site already shows all three with matching numbers (0255722-00, 305025110560Q, 16052025_017336). The CMS file library accepts pictures and films only, so there is nowhere to host the PDFs. |
| `Transparent logo Basant Autotech LLP.png` | Logo on black | The site uses the official logo as inline SVG, agreed on 23 November. Not replaced. |
| `meeting conf.jpeg` | Boardroom meeting, people not identified | No place for it on the site, not on the checklist, and identifiable people in a meeting need their consent. |
| `IMG-20261127-WA0497.jpg` | A technician with a casting on a granite plate | Same subject as the height gauge photo that was used. One was enough. |
| `20261123_135741.heic` | A cutting tool or part, unlabeled | The checklist needs "photos of parts made for each industry", which must be named, approved parts. This is not identified, so it was not guessed. |
| `haas ec400 pallet pool machine.heic` | Operator at the Haas EC-400 | The site already has three Haas photos. |
| `Hexagon Scanner.mp4` (6.6 s, 564x478) | The Hexagon clip | Only a still was used (the slot takes a picture). A short looping clip beside the still is possible if wanted; the video is small and low resolution. |
| `Cam user video.mp4`, `WhatsApp Video 2026-08-25` (handheld scanner), `2026-08-27 13.13.58` (cutting with coolant), `2026-08-27 18.21.42` (compilation), `2026-04-08` (exhibition), `CMM measuring Impellor.mp4`, `Part vid on 5axis.mp4`, `CMM Room Vid.MP4`, `Factory outside N2E.mp4`, the numbered `20261107_*` and `20261027_*` clips | Phone clips of the shop, scanning and inspection | The footage already in the site's films and clips, or small (368 to 480 px) clips with no film slot that would hold them. Nothing in the checklist asks for them. |
| `1.MP4`, `1AA`, `1B`, `1C`, `1E` | Raw drone footage of the plant exterior | Same footage the site already uses (hero films and the plant film). |
| `2.MP4`, `3.MP4` | Overhead shop floor | Same footage as the existing machining hall film. |
| `4B.MP4`, `5.MP4`, `5A.MP4`, `5B.MP4`, `8.MP4` | Stores, racking, crated stock, packing | New subject (stores and dispatch) but there is no page or section for it, and it is not on the checklist. Available if a "stores and dispatch" section is wanted. |

Still missing from the checklist (nothing in the folder covers it): installed machines list with dates and job sizes, ordered machine models, Tushar Jain's photo and both bios and LinkedIn links, milestone dates, internship flyer and form link, WhatsApp business number, part photos per industry, client names.

## 6. Checks

- `tsc --noEmit` clean. Website build passes (23 pages plus the 404, no em dashes).
- Compared every picture box and page height on all pages at 1440, 1024, 768 and 390 px, before and after: see the result recorded at the end of this file.
- CMS tests: 40 pass, 0 fail (27 skipped without MongoDB).

### Result of the layout comparison

928 picture boxes on 22 pages at 1440, 1024, 768 and 390 px, before and after: no picture moved and no page height changed, with one intended exception. The About page gets taller (by the height of one founder portrait) because A. K. Jain's card now shows his photo. Two first-draft captions were wrapping onto an extra line (Industries and Reverse engineering at phone width) and were shortened, which removed those differences. A console and broken-image check of 10 pages at 1440 and 390 px was clean.

## 7. What was actually seeded on the live CMS (19 December 2026)

- Uploaded to the file library (original stock files, unchanged): `previous-default-stock-3d-scanner` (used on Quality, Services and the Reverse engineering page), `previous-default-stock-cad-model` (Services and the CAD/CAM page), `previous-default-stock-impeller` (Industries, Energy). The alt text of each names the photographer, licence and source.
- History entries (version 1 on each page, with a note that says what it was, why it was replaced and how to restore it), each followed by a reset to the website default (version 2), so the pages carry no draft:
  - `quality`: Hexagon scanning section, stock scanner picture with a credit caption.
  - `services`: CAD modelling card, stock CAD picture (public domain, no credit needed).
  - `industries`: Energy reference photo, stock impeller with a credit caption.
- Tested: restored `quality` version 1 (the stock scanner and credit caption came back as a draft), then reset it. No release was published at any point.
- Caption fields have length limits that protect the layout (98 characters on the Quality scanner caption), so the credit captions are short: "Stock image, not Basant's own. Photo: <author>, <licence>, via Wikimedia Commons." The full title and source link are in the library asset's alt text and here.
- Not seeded as a restorable entry: the Services "3D scanning" card (its stock picture is CC BY 2.0 and a card has no caption field to carry the credit). The picture is in the library only.

## 8. The five new photos in the CMS library (added later, 19 December 2026)

The five new photos are the website's own defaults, so at first only the three old stock pictures were in the file library and the new ones were not. They were then uploaded as `basant-photo-founder-ak-jain`, `basant-photo-hexagon-scanner`, `basant-photo-cad-cam-workstation`, `basant-photo-height-gauge-inspection` and `basant-photo-impeller-5axis`, each with its alt text, so an editor can choose them again after changing a slot. Nothing uses them as a CMS edit; the site still shows them as defaults. The library holds 8 files: 3 old stock, 5 new.

## 9. Every website picture and film is in the library (19 December 2026)

The library now holds a copy of each picture and film the website's CMS defaults point at: 46 files (33 pictures, 13 films), named `site-<file>`, each tagged with the website file it copies. The five untagged `basant-photo-*` copies from section 8 were replaced by tagged ones. The file cards show "Website default, N places" and the "Where it is used" dialog lists the pages and fields. Nothing is chosen on any page and nothing was published. The three `previous-default-stock-*` files stay as they are: page history depends on them.
