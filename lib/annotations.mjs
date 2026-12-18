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
      'social[].href': { label: 'Profile link' },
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

  machines: {
    title: 'Installed machines',
    group: 'Infrastructure',
    description: 'The three installed machines (Mazak VARIAXIS C-600, Haas EC-400 and the CMM). Their details feed the Infrastructure, Capabilities and Services pages. The list is fixed: pages read the machines by position.',
    exclude: ['[].id', '[].status'],
    fields: {
      '[].image': { kind: 'image', aspect: [16, 9], label: 'Machine photo', hint: 'Shown on the Infrastructure page. Replace it with a photo of the same machine.' },
      '[].alt': { label: 'Photo description (alt text)', hint: 'Describe what the photo shows, for screen readers.' },
    },
    collections: { '': { fixed: true, itemLabel: 'machine' } },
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
    exclude: ['quality', 'parts.position', 'destinations[].href', 'film.sectors[].href'],
    sections: { film: 'Film: Basant at work', parts: 'Parts we make', explore: 'Where to go next', workflow: 'How the work runs', quality: 'Quality and certification band' },
    fields: {
      'hero.video': { label: 'Hero background film', hint: 'A short muted loop behind the headline.' },
      'hero.facts': { lines: true, label: 'Facts under the headline', hint: 'Exactly four short facts.' },
      'film.video': { label: 'Film (desktop)', aspect: [16, 9] },
      'film.videoPortrait': { label: 'Film (phones, portrait)', aspect: [4, 5], width: 1080, hint: 'The same film cut for a narrow screen.' },
      'parts.image': { label: 'Parts photo' },
      'destinations[].image': { kind: 'image', aspect: [16, 9], label: 'Card photo' },
    },
  },
  about: {
    title: 'About',
    group: 'Pages',
    description: 'The About page: mission and vision, milestones, founders and leadership, values and the team.',
    exclude: ['timeline.items[].date', 'timeline.items[].label', 'timeline.awards', 'leadership.companyLinkedin', 'roots.href'],
    sections: { purpose: 'Mission and vision', development: 'Building the capability', timeline: 'Company timeline', leadership: 'Founders and leadership', values: 'Our values', team: 'People behind the process' },
    fields: {
      'hero.image': { kind: 'image', aspect: [2, 1], label: 'Hero photo' },
      'purpose.items[].media': { aspect: [4, 3], label: 'Photo' },
      'development.items[].image': { kind: 'image', aspect: [4, 3], label: 'Photo' },
      'development.items[].imageAlt': { label: 'Photo description (alt text)' },
      'timeline.awardImage': { kind: 'image', aspect: [3, 4], label: 'Award plaque photo' },
      'timeline.milestones[].date': { kind: 'date', label: 'Date', hint: 'Use yyyy-mm-dd. A milestone with no date is not shown on the site yet.' },
      'timeline.milestones[].title': { label: 'Milestone' },
      'leadership.photo': { kind: 'image', aspect: [16, 10], label: 'Group photo' },
      'leadership.people[].photo': { kind: 'image', aspect: [1, 1], label: 'Portrait', hint: 'A square photo. Shown on the founder card only when added.' },
      'leadership.people[].linkedin': { kind: 'link', label: 'LinkedIn profile', hint: 'Shown as a link on the card only when added.' },
      'values.items[].media': { aspect: [4, 3], label: 'Photo' },
      'team.image': { kind: 'image', aspect: [16, 9], label: 'Team photo' },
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
      '[].video': { kind: 'video', aspect: [4, 3], width: 1280, label: 'Industry film', hint: 'Optional. When added it is shown in place of the plant photo.' },
    },
    collections: { '': { fixed: true, itemLabel: 'industry' } },
  },
  infrastructure: {
    title: 'Infrastructure',
    group: 'Pages',
    description: 'The Infrastructure page: plant film, installed equipment, shop-floor photos, inspection room and engineering software. Machine details are under Installed machines; ordered machines under Machines on order.',
    exclude: ['machines.items', 'equipment.columns', 'equipment.rows', 'investment.columns', 'investment.items'],
    sections: { machines: 'Installed equipment', 'shop-floor': 'On the shop floor', equipment: 'Machine capacity and status', 'inspection-room': 'Inspection room', software: 'Engineering software' },
    fields: {
      'hero.footage': { label: 'Plant film' },
      'floor.photos[].image': { label: 'Photo' },
      'metrology.image': { kind: 'image', aspect: [16, 9], label: 'Inspection room photo' },
      'software.items[].media': { aspect: [4, 3], label: 'Photo' },
    },
  },
  quality: {
    title: 'Quality',
    group: 'Pages',
    description: 'The Quality page. The certificate table and the certificate wording come from Certifications, so a certificate number only needs changing there.',
    exclude: ['certifications.text', 'certifications.columns', 'certifications.rows', 'certifications.caption', 'certifications.awards', 'documents.columns', 'inspection.columns', 'fai.guides'],
    sections: { certifications: 'Certifications', documents: 'Quality documents', fai: 'First article inspection', traceability: 'Traceability', 'inspection-evidence': 'Dimensional verification (CMM)', 'hexagon-scanning': 'Hexagon 3D scanning', calibration: 'Inspection and calibration' },
    fields: {
      'cmm.image': { kind: 'image', aspect: [16, 9], label: 'CMM photo' },
      'cmm.footage': { label: 'CMM film', aspect: [1, 1], width: 1080 },
      'scanner.image': { aspect: [4, 3], label: 'Scanner photo', hint: 'The current image is an illustrative stock picture. Replace it with a photo of the Hexagon scanner and update the caption.' },
      'scanner.model': { label: 'Scanner make and model', hint: 'Shown under the scanning text only when entered.' },
      'scanner.caption': { hint: 'Describe the photo actually shown.' },
    },
    collections: {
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
      'why.items[].image': { kind: 'image', aspect: [4, 3], label: 'Photo' },
      'paths.items[].media': { aspect: [4, 3], label: 'Photo' },
      'internships.flyerUrl': { label: 'Internship flyer link', hint: 'A link to the flyer (PDF or image). A "View the flyer" button appears only when this is set.' },
      'internships.applyUrl': { label: 'Internship application form link', hint: 'The Google Form link. An "Apply with the form" button appears only when this is set.' },
    },
  },
};
