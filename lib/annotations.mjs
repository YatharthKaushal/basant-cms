// What the schema engine can not know from the default content alone. Everything not mentioned here is inferred:
//   a text field's limit  1.5 x the default's length (so a heading can not grow into a different layout)
//   a short list of text  (3 or fewer) is "lines": the count is locked, because pages index title[0], title[1]
//   a list of records     can be edited, reordered and hidden, but not added to or removed from, unless `add: true`
//   a photo given as a path (not an object with width and height) is NOT editable until it is declared below
//
//   title, group, description   how the entry appears in the CMS
//   exclude        paths editors can never change (`list[].field` addresses a field of every item)
//   fields         per-path overrides: { kind, max, hint, label, optional, aspect: [w, h], width }
//   collections    per-path list options: { add, max, fixed, itemLabel, headers, shape (item example for an empty list) }
//   (a field override may also set `lines: true` to lock a longer text list's count, `options` for kind 'select', `aspect` to state the frame a photo is cropped to)
//   sections       page sections an editor can switch on or off: { id: 'Label' }
//
// Paths are dotted keys: `address.lines`, `social[].href`. The root of a list entry is `''`.
// The pages the website has, by key, for the search and sharing entry (the keys come from the website's page registry).
const PAGE_NAMES = {
  home: 'Home', industries: 'Industries', capabilities: 'Capabilities', services: 'Services', fiveAxis: '5-axis machining', reverse: 'Reverse engineering',
  cmm: 'CMM and metrology', cadCam: 'CAD and CAM', prototyping: 'Prototyping', infrastructure: 'Infrastructure', quality: 'Quality', company: 'About',
  careers: 'Careers', contact: 'Contact', media: 'Media room', privacy: 'Privacy policy', terms: 'Terms',
};

export const ANNOTATIONS = {
  site: {
    title: 'Site and contact details',
    group: 'Global',
    description: 'Contact details, address and social links shown in the header, footer, Contact page, legal pages and search results.',
    exclude: ['name', 'legalName', 'brand', 'url', 'automotiveUrl', 'locale', 'phones', 'leadership', 'social[].name', 'social[].icon'],
    fields: {
      tagline: { hint: 'Shown under the logo in the footer.' },
      descriptor: { hint: 'The short certification line used in page descriptions.' },
      email: { hint: 'Shown on Contact, the footer and the legal pages.' },
      landline: { hint: 'Shown with the call hours. Include the country code.' },
      callHours: { hint: 'For example: Monday to Saturday, 9:30 am to 6:30 pm.' },
      whatsappNumber: { kind: 'digits', label: 'WhatsApp business number', hint: 'Digits with country code, for example 919876543210. Leave empty to keep the current WhatsApp number.' },
      'address.lines': { hint: 'Exactly three lines, shown in the footer and on Contact.' },
      'social[].href': { label: 'Profile link', hint: 'Where the footer card goes. LinkedIn, X and Facebook stay in this order.' },
      'social[].image': { kind: 'image', aspect: [16, 9], label: 'Card thumbnail', hint: 'The picture on the footer card. Shown small, so use a wide photo.' },
      'social[].imageAlt': { label: 'Thumbnail description (alt text)', hint: 'Describe the picture for screen readers.' },
      'social[].text': { label: 'Card text', hint: 'One short line under the platform name.' },
      enquiryImage: { kind: 'image', aspect: [16, 9], label: 'Quote invitation photo', hint: 'The dimmed photo behind the "Discuss your next component" band above the footer on most pages.' },
    },
    collections: { social: { itemLabel: 'social link' } },
  },
  certifications: {
    title: 'Certifications',
    group: 'Quality',
    description: 'The three certificates (AS9100:D, ISO 9001:2015, ZED Gold). Their numbers and dates feed the Quality page, About timeline, Media news and footer. The list itself is fixed.',
    fields: {
      'validLabel': { hint: 'Only used by certificates without a fixed end date.' },
    },
    collections: { '': { fixed: true, itemLabel: 'certificate' } },
  },

  // the title, description and share picture of every page (the page list is the website's own; paths, menus and order are not editable)
  seo: {
    title: 'Search and sharing',
    group: 'Site',
    description: 'What search engines and social links show for each page: the title, the description and the share picture. Keep titles to about 60 characters and descriptions to about 160; the page name and the Basant name are added after the title.',
    labels: Object.fromEntries(Object.entries(PAGE_NAMES).map(([k, v]) => [k, v])),
    fields: Object.fromEntries(Object.keys(PAGE_NAMES).flatMap((k) => [
      [`${k}.title`, { label: 'Page title', hint: 'Shown on the browser tab and as the headline in search results.' }],
      [`${k}.description`, { label: 'Description', kind: 'textarea', max: 220, hint: 'The grey text under the title in search results.' }],
      [`${k}.image`, { kind: 'image', aspect: [1200, 630], minWidth: 1200, label: 'Share picture', hint: 'Shown when the page is shared on LinkedIn, WhatsApp or X. Leave on the site default to use the Basant card. 1200 x 630 shows best.' }],
    ])),
  },
  machines: {
    title: 'Installed machines',
    group: 'Infrastructure',
    description: 'Installed machines. The Mazak VARIAXIS C-600, the Haas EC-400 and the CMM are built in: other pages quote them by name, so they can be edited and reordered but not removed or hidden. Any other machine can be added, reordered, hidden or removed; it appears on the Infrastructure page and in the capacity table.',
    exclude: ['[].id', '[].status'],
    fields: {
      '[].image': { kind: 'image', aspect: [16, 9], required: true, label: 'Machine photo', hint: 'Shown on the Infrastructure page. A new machine needs a photo; for a built-in one, replace it with a photo of the same machine.' },
      '[].alt': { label: 'Photo description (alt text)', hint: 'Describe what the photo shows, for screen readers.' },
      '[].caption': { label: 'Photo caption', hint: 'The line under the photo, for example "Haas EC-400 with pallet pool, Basant plant".' },
    },
    collections: { '': { add: true, keepDefaults: true, max: 12, itemLabel: 'machine' } },
  },
  'planned-machines': {
    title: 'Machines on order',
    group: 'Infrastructure',
    description: 'Equipment that is ordered or planned but not yet commissioned. While this list is empty, the "Capacity investment" section on the Infrastructure page is not shown.',
    fields: {
      '[].model': { label: 'Machine model' },
      '[].type': { label: 'Type' },
      '[].capacity': { label: 'Planned capacity' },
      '[].status': { kind: 'select', options: ['Ordered', 'Planned'], label: 'Status' },
      '[].expectedCommissioning': { label: 'Expected commissioning', hint: 'For example: March 2027. Leave empty until it is confirmed.' },
    },
    collections: { '': { add: true, max: 12, itemLabel: 'machine', shape: { model: '', type: '', capacity: '', status: 'Ordered', expectedCommissioning: '' } } },
  },
  home: {
    title: 'Home',
    group: 'Pages',
    description: 'The home page: hero film, "Basant at work" film, parts, destinations and the certification band.',
    exclude: ['quality.text', 'quality.certificate', 'parts.position', 'destinations[].href', 'film.sectors[].href'],
    sections: { film: 'Film: Basant at work', parts: 'Parts we make', clients: 'Client logos', explore: 'Where to go next', workflow: 'How the work runs', quality: 'Quality and certification band' },
    fields: {
      'hero.video': { label: 'Hero background film', hint: 'A short muted loop behind the headline.' },
      'hero.videoLabel': { label: 'Hero film description (screen readers)', hint: 'Say what the hero film shows, for people who cannot see it. Update it when you replace the film.' },
      'hero.facts': { lines: true, label: 'Facts under the headline', hint: 'Exactly four short facts.' },
      'film.video': { label: 'Film (desktop)', aspect: [16, 9] },
      'film.videoPortrait': { label: 'Film (phones, portrait)', aspect: [4, 5], width: 1080, hint: 'The same film cut for a narrow screen.' },
      'film.videoLabel': { label: 'Film description (screen readers)', hint: 'Say what the film shows, for people who cannot see it. Used for both cuts. Update it when you replace the film.' },
      'parts.image': { label: 'Parts photo' },
      'explore.title': { lines: true, label: 'Heading', hint: 'Two lines.' },
      'workflow.title': { lines: true, label: 'Heading', hint: 'Two lines.' },
      'workflow.footnote': { label: 'Line above the button' },
      'workflow.button': { label: 'Button text' },
      'quality.title': { lines: true, label: 'Heading', hint: 'Two lines.' },
      'quality.image': { kind: 'image', aspect: [16, 9], label: 'Photo', hint: 'The photo beside the certification band, with the caption below.' },
      'quality.caption': { label: 'Photo caption' },
      'destinations[].image': { kind: 'image', aspect: [16, 9], label: 'Card photo' },
      'clients.items[].logo': { kind: 'image', aspect: [3, 2], width: 600, label: 'Logo', hint: 'A logo on a plain or transparent background. Without a logo the client name is shown as text.' },
      'clients.items[].href': { kind: 'link', label: 'Client website', optional: true, hint: 'Optional.' },
    },
    collections: { 'clients.items': { add: true, max: 16, itemLabel: 'client', shape: { name: '', logo: null, href: '' } } },
  },
  about: {
    title: 'About',
    group: 'Pages',
    description: 'The About page: mission and vision, milestones, founders and leadership, values and the team.',
    exclude: ['timeline.items[].date', 'timeline.items[].label', 'timeline.awards', 'leadership.companyLinkedin', 'roots.href'],
    sections: { purpose: 'Mission and vision', development: 'Building the capability', timeline: 'Company timeline', leadership: 'Founders and leadership', values: 'Our values', team: 'People behind the process' },
    fields: {
      'hero.image': { kind: 'image', aspect: [2, 1], label: 'Hero photo' },
      'hero.caption': { label: 'Hero photo caption', hint: 'The line under the hero photo. Update it when you replace the photo.' },
      'purpose.items[].media': { aspect: [4, 3], label: 'Photo' },
      'development.items[].image': { kind: 'image', aspect: [8, 5], label: 'Photo' },
      'development.items[].imageAlt': { label: 'Photo description (alt text)' },
      'timeline.awardImage': { kind: 'image', aspect: [3, 4], label: 'Award plaque photo' },
      'timeline.awardCaption': { label: 'Award plaque caption', hint: 'The line under the plaque photo.' },
      'timeline.awardLinkLabel': { label: 'Award plaque link description (screen readers)', hint: 'Read out for the link that opens the plaque photo full size.' },
      'timeline.milestones[].date': { kind: 'date', label: 'Date', hint: 'Use yyyy-mm-dd. A milestone with no date is not shown on the site yet.' },
      'timeline.milestones[].title': { label: 'Milestone' },
      'leadership.photo': { kind: 'image', aspect: [1113, 500], label: 'Group photo' },
      'leadership.photoCaption': { label: 'Group photo caption', hint: 'The line under the group photo.' },
      'leadership.people[].photo': { kind: 'image', aspect: [1, 1], label: 'Portrait', hint: 'A square photo. Shown on the founder card. A. K. Jain has one from Basant; the others show a plain card until a photo is added.' },
      'leadership.people[].linkedin': { kind: 'link', label: 'LinkedIn profile', hint: 'Shown as a link on the card only when added.' },
      'values.items[].media': { aspect: [4, 3], label: 'Photo' },
      'team.image': { kind: 'image', aspect: [16, 9], label: 'Team photo' },
      'team.caption': { label: 'Team photo caption', hint: 'The line under the team photo.' },
      'roots.image': { kind: 'image', aspect: [16, 10], label: 'Automotive photo' },
    },
    collections: {
      'timeline.milestones': { add: true, max: 12, itemLabel: 'milestone', shape: { date: '', title: '', text: '' } },
      'leadership.people': { add: true, max: 6, itemLabel: 'person' },
    },
  },
  industries: {
    title: 'Industries',
    group: 'Pages',
    description: 'Aerospace, space and energy: copy, photos and an optional film for each. The three areas are fixed.',
    exclude: ['[].number'],
    fields: {
      '[].image': { aspect: [4, 3], label: 'Plant photo' },
      '[].referenceImage': { aspect: [4, 3], label: 'Reference photo', hint: 'Replacing the stock reference image with your own photo removes its stock credit.' },
      '[].video': { kind: 'video', aspect: [4, 3], width: 1280, label: 'Industry film', hint: 'Shown in place of the plant photo. For now it is real Basant plant footage that matches the work; replace it with a film of the parts Basant makes for this industry.' },
      '[].videoCaption': { label: 'Film caption', hint: 'Describe what the film shows.' },
    },
    collections: { '': { fixed: true, itemLabel: 'industry' } },
  },
  'industries-page': {
    title: 'Industries page header',
    group: 'Pages',
    description: 'The photograph at the top of the Industries page. The three industries (copy, photos and films) are under Industries.',
    fields: {
      'hero.image': { kind: 'image', aspect: [8, 5], label: 'Header photo', hint: 'The photo beside the page title. Replace it with a photo of the same kind of subject; the page keeps its layout.' },
    },
  },
  infrastructure: {
    title: 'Infrastructure',
    group: 'Pages',
    description: 'The Infrastructure page: plant film, installed equipment, shop-floor photos, inspection room and engineering software. Machine details are under Installed machines; ordered machines under Machines on order.',
    exclude: ['machines.items', 'equipment.columns', 'equipment.rows', 'investment.columns', 'investment.items'],
    sections: { machines: 'Installed equipment', 'shop-floor': 'On the shop floor', equipment: 'Machine capacity and status', 'inspection-room': 'Inspection room', software: 'Engineering software' },
    fields: {
      'hero.footage': { label: 'Plant film' },
      'hero.footageLabel': { label: 'Plant film description (screen readers)', hint: 'Say what the film shows, for people who cannot see it. Update it when you replace the film.' },
      'hero.caption': { label: 'Plant film caption', hint: 'The line under the film. Update it when you replace the film.' },
      'floor.clips[].video': { label: 'Clip', hint: 'A short square clip, played muted and looping. It also appears in the Media Room under "Shop-floor shorts".' },
      'floor.photos[].image': { label: 'Photo' },
      'metrology.image': { kind: 'image', aspect: [16, 9], label: 'Inspection room photo' },
      'metrology.caption': { label: 'Inspection room photo caption', hint: 'The line under the photo.' },
      'software.items[].media': { aspect: [4, 3], label: 'Photo' },
    },
    collections: { 'floor.clips': { fixed: true, itemLabel: 'clip' } },
  },
  quality: {
    title: 'Quality',
    group: 'Pages',
    description: 'The Quality page. The certificate table and the certificate wording come from Certifications, so a certificate number only needs changing there.',
    exclude: ['certifications.text', 'certifications.columns', 'certifications.rows', 'certifications.caption', 'certifications.awards', 'documents.columns', 'inspection.columns', 'fai.guides'],
    sections: { certifications: 'Certifications', documents: 'Quality documents', fai: 'First article inspection', traceability: 'Traceability', 'inspection-evidence': 'Dimensional verification (CMM)', 'hexagon-scanning': 'Hexagon 3D scanning', calibration: 'Inspection and calibration' },
    fields: {
      'hero.video': { label: 'Hero film', hint: 'The film beside the headline. For now it is plant footage of the CMM inspection room.' },
      'hero.videoLabel': { label: 'Hero film description (screen readers)', hint: 'Say what the film shows, for people who cannot see it. Update it when you replace the film.' },
      'hero.caption': { label: 'Hero film caption', hint: 'The line under the film. Update it when you replace the film.' },
      'certifications.awardImage': { kind: 'image', aspect: [3, 4], label: 'Award plaque photo', hint: 'The plaque photo beside the list of awards. The About page has its own copy of the plaque photo.' },
      'cmm.image': { kind: 'image', aspect: [16, 9], label: 'CMM photo' },
      'cmm.imageCaption': { label: 'CMM photo caption', hint: 'The line under the CMM photo.' },
      'traceability.photos[].image': { label: 'Photo' },
      'traceability.photos[].caption': { label: 'Photo caption' },
      'cmm.footage': { label: 'CMM film', aspect: [1, 1], width: 1080 },
      'scanner.image': { aspect: [4, 3], label: 'Scanner photo', hint: 'The current image is an illustrative stock picture. Replace it with a photo of the Hexagon scanner and update the caption.' },
      'scanner.model': { label: 'Scanner make and model', hint: 'Shown under the scanning text only when entered.' },
      'scanner.caption': { hint: 'Describe the photo actually shown.' },
    },
    collections: {
      'traceability.photos': { fixed: true, itemLabel: 'photo' },
      'documents.rows': { headers: ['Document', 'What it shows', 'Order / supply arrangement'] },
      'inspection.rows': { headers: ['Equipment', 'Inspection capability', 'Confirm for your order'] },
    },
  },
  careers: {
    title: 'Careers',
    group: 'Pages',
    description: 'The Careers page copy, photos and the internship links. Job posts are managed in the website admin.',
    exclude: ['internships.href'],
    sections: { 'application-paths': 'How to apply', culture: 'Our culture', learning: 'Learning through the work', disciplines: 'Who we look for', internships: 'Students and early careers', roles: 'Open roles', apply: 'Apply' },
    fields: {
      'hero.image': { aspect: [16, 9], label: 'Hero image' },
      'hero.caption': { hint: 'Update this if you replace the illustration with a real photo.' },
      'team.image': { kind: 'image', aspect: [4, 3], label: 'Culture photo' },
      'why.items[].image': { kind: 'image', aspect: [8, 5], label: 'Photo' },
      'paths.items[].media': { aspect: [4, 3], label: 'Photo' },
      'internships.flyerUrl': { label: 'Internship flyer link', hint: 'A link to the flyer (PDF or image). A "View the flyer" button appears only when this is set.' },
      'internships.applyUrl': { label: 'Internship application form link', hint: 'The Google Form link. An "Apply with the form" button appears only when this is set.' },
    },
  },
  services: {
    title: 'Our Services',
    group: 'Pages',
    description: 'The Our Services page: scanning, CAD, reverse engineering and 3D printing. The four services are fixed; their text and pictures can be changed.',
    fields: {
      'items[].image': { aspect: [4, 3], label: 'Service picture', hint: 'The current pictures are web references. Replacing one with your own photo removes its credit and the "illustrative" caption.' },
    },
    collections: { items: { fixed: true, itemLabel: 'service' } },
  },
  capabilities: {
    title: 'Capabilities photos and films',
    group: 'Pages',
    description: 'The photos and films on the Capabilities page and the five capability pages (5-axis machining, reverse engineering, CMM, CAD and CAM, prototyping). The wording of these pages is not edited here. Every picture and film keeps its frame, so the page never changes shape.',
    fields: {
      'hub.hero.video': { kind: 'video', aspect: [16, 9], label: 'Capabilities page film', hint: 'The film beside the headline on the Capabilities page (currently the machining hall).' },
      'hub.hero.videoLabel': { label: 'Film description (screen readers)', hint: 'Say what the film shows. Update it when you replace the film.' },
      'hub.films[].video': { kind: 'video', aspect: [16, 9], label: 'Film', hint: 'One of the two "Inside the plant" films.' },
      'hub.films[].title': { label: 'Film title', hint: 'Shown under the film, followed by "Basant plant, Jalandhar".' },
      ...Object.entries({ scan: [16, 9], cad: [31, 40], cam: [16, 9], machining: [9, 16], cmm: [16, 9], fai: [3, 4] }).map(([id, aspect]) => [`steps.${id}.image`, { kind: 'image', aspect, label: `Workflow step: ${id.toUpperCase()}`, hint: 'The picture on this step of the six-step workflow (Capabilities page). Where it is a web reference, replacing it with your own photo removes its credit.' }]),
      'cards[].image': { kind: 'image', aspect: [8, 5], label: 'Card photo', hint: 'The photo on this capability card (Capabilities page, and "The rest of the workflow" on each capability page).' },
      'pages[].hero': { kind: 'image', aspect: [8, 5], label: 'Header photo', hint: 'The photo beside the page title.' },
      ...Object.fromEntries(Object.entries({ fiveAxis: '5-axis machining', reverse: 'Reverse engineering', cmm: 'CMM and metrology', cadCam: 'CAD and CAM', prototyping: 'Prototyping' }).flatMap(([id, name]) => [
        [`overview.${id}.image`, { kind: 'image', aspect: id === 'fiveAxis' ? [16, 9] : [4, 3], label: `${name}: introduction photo`, hint: 'The photo beside the introduction. Where it is a web reference, replacing it with your own photo removes its credit and the "illustrative" caption.' }],
        [`overview.${id}.caption`, { label: `${name}: photo caption`, hint: 'Describe the photo actually shown.' }],
      ])),
    },
    collections: {
      'hub.films': { fixed: true, itemLabel: 'film' },
      cards: { fixed: true, itemLabel: 'capability' },
      pages: { fixed: true, itemLabel: 'capability page' },
    },
  },
  contact: {
    title: 'Contact',
    group: 'Pages',
    description: 'The Contact page heading and text, the component photo beside the form and the plant photo beside the map. Phone, e-mail and address are under Site and contact details.',
    fields: {
      'photo.image': { kind: 'image', aspect: [14, 9], label: 'Component photo', hint: 'Shown beside the enquiry form (currently the MUVL component).' },
      'photo.caption': { label: 'Component photo caption' },
      'location.image': { kind: 'image', aspect: [16, 9], label: 'Plant photo' },
      'location.caption': { label: 'Plant photo caption' },
    },
  },
  media: {
    title: 'Media Room',
    group: 'Pages',
    description: 'News and announcements, Basant TV clips and concept films. Certificates, awards and exhibitions are listed automatically from the verified facts; add anything else under Announcements.',
    fields: {
      'hero.video': { label: 'Hero film', hint: 'The film at the top of the page. For now it is plant footage of the front of the plant.' },
      'hero.videoLabel': { label: 'Hero film description (screen readers)', hint: 'Say what the film shows, for people who cannot see it. Update it when you replace the film.' },
      'hero.caption': { label: 'Hero film caption', hint: 'The line under the film. Update it when you replace the film.' },
      'press.leadImage': { kind: 'image', aspect: [16, 9], label: 'Lead news photo', hint: 'Shown beside the newest news item when it is a certificate, award or exhibition.' },
      'press.archiveImage': { kind: 'image', aspect: [16, 9], label: 'Archive photo' },
      'announcements[].date': { kind: 'date', label: 'Date', hint: 'yyyy-mm-dd. Without a date the item is listed last.' },
      'announcements[].image': { kind: 'image', aspect: [16, 9], label: 'Photo', hint: 'Optional. Shown beside the item when it is the newest.' },
      'announcements[].linkLabel': { label: 'Link text', optional: true, hint: 'For example: Read more. The link shows only when both link fields are filled.' },
      'announcements[].linkHref': { kind: 'link', label: 'Link address', optional: true },
      'tv.clips[].video': { kind: 'video', aspect: [16, 9], label: 'Clip' },
      'concept.items[].video': { kind: 'video', aspect: [16, 9], label: 'Concept film' },
    },
    collections: {
      announcements: { add: true, max: 30, itemLabel: 'announcement', shape: { title: '', date: '', text: '', image: null, linkLabel: '', linkHref: '' } },
      'tv.clips': { fixed: true, itemLabel: 'clip' },
      'concept.items': { add: true, max: 8, itemLabel: 'concept film', shape: { title: '', text: '', video: null } },
    },
  },
};
