# Basant website requests: where each one is managed in the CMS

Source: "Basant website: status of requested changes" (Dec 8, 2026). **Seeded** means the website ships the content as its
default, so the editor shows it before anyone edits. **Empty** means Basant has not sent it yet: the slot exists, the
website shows nothing (or its existing fallback) until it is filled.

| # | Request | Where in the CMS | Seeded with |
|---|---------|------------------|-------------|
| 1 | Energy replaces Defence / UAV; AI industry videos | Industries: copy, plant photo, reference photo, **Industry film** for each of the three | Copy, photos and a film each: real plant footage that matches (machining hall, CMM room, impeller inspection) until films of Basant's own parts arrive |
| 2 | Industries photo layout | Layout only (code) | n/a |
| 3a | Infrastructure hero plant film | Infrastructure: Plant film | Plant film (N2E) |
| 3b | Installed machines, job size | Installed machines (three machines, capacity text, photo) | Mazak, Haas, CMM. The list is fixed at three because the pages read the machines by position: a longer list needs a code change |
| 3c | Planned machines, status Ordered | Machines on order (add, edit, remove) | Empty: section stays hidden until a machine is added |
| 4 | Hexagon scanner photo and model | Quality: Scanner photo, make and model, caption | Illustrative scanner photo (credited). Model: empty |
| 5 | Careers hero image | Careers: Hero image and caption | Generated image |
| 6 | Intern posts, flyer, Google Form | Careers: internship flyer link and application form link. Job posts: website admin (`/admin`), not the CMS | Links empty: buttons appear when set |
| 7 | WhatsApp number | Site and contact details: WhatsApp business number | Empty: falls back to the first phone number |
| 8 | Photos from the Drive folder | Every page's photo slots (see below) | All current photos |
| 9 | Contact page image (MUVL) | **Contact**: component photo and caption, plant photo and caption, heading and text | MUVL photo, plant aerial |
| 10 | Landline, hours, e-mail | Site and contact details | Seeded |
| 11 | Notes inside the quotation form | Form wording is code, not CMS | n/a |
| 12 | CMM inspection video | Quality: CMM film | Impeller film |
| 13 | About: values, mission, vision, founders, milestones | About: all sections, founder photo and LinkedIn per person, milestones (add, date) | Values, mission, vision, founder cards seeded. Founder portraits, LinkedIn links, milestone dates: empty |
| 14 | Social links with thumbnails | Site and contact details: per platform link, **card thumbnail, thumbnail description, card text** | Current three thumbnails |
| 15 | Our Services page | **Our Services**: heading, and per service text, what to provide, what is delivered, picture | Current text and web reference pictures |
| 16, 18, 19 | Removed items | n/a | n/a |
| 17 | Film of Basant at work | Home: Film (desktop) and Film (phones) | The 26-second film |
| 20 | Careers: the two options | Careers: How to apply | Seeded |
| 21 | Plant wall photo repaired | Any photo slot (the repaired photo is the seeded one) | Repaired photo |
| 22 | News & Announcements | **Media Room**: Announcements (add, date, photo, link), lead photo, archive photo | Certificates, awards and exhibitions are built automatically from the verified facts |
| Notes | Premium facility; Home and Infrastructure on factory footage | Home hero film, Infrastructure plant film | Seeded |
| Needed | Client logos | Home: **Client logos** (add a client, logo, website) | Empty: section hidden |
| Needed | Concept films (engine, turbine) | Media Room: **Concept films** | Empty: section hidden |
| Also | Basant TV clips | Media Room: Basant TV (title and clip for each of the five) | Five plant clips |
| Also | Photo behind the quote band above the footer | Site and contact details: Quote invitation photo | Machine shop photo |
| Also | Hero films and the photos and clips that were still fixed in the page (audit of `public/`) | Quality: Hero film, Award plaque photo, Traceability photos. Media Room: Hero film. Infrastructure: Shop-floor clips (also shown in the Media Room). Home: Quality band photo. Industries page header: Header photo. Captions and screen-reader descriptions beside these on About, Infrastructure, Quality, Media Room and Home | The current films and photos, with the wording the pages had. See `public-assets-coverage.md` |

## Not in the CMS yet

- **Job posts** live in the website's own admin (they are stored with the enquiries). The CMS holds the internship flyer
  and form links only.
- **Capabilities and technical-guide pages** (their photos, films and captions too: see `public-assets-coverage.md`), the legal pages, the menu and the footer link lists, and the enquiry form
  wording are code, not CMS content.
- **Machine list longer than three**: see 3b.
- **Founder portraits** are never seeded with a stand-in photo; the founder card shows no portrait until a real one is added.
