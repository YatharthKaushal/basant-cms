// What the schema engine can not know from the default content alone. Everything not mentioned here is inferred:
//   a text field's limit  1.5 x the default's length (so a heading can not grow into a different layout)
//   a short list of text  (3 or fewer) is "lines": the count is locked, because pages index title[0], title[1]
//   a list of records     can be edited, reordered and hidden, but not added to or removed from, unless `add: true`
//   a photo given as a path (not an object with width and height) is NOT editable until it is declared below
//
//   title, group, description   how the entry appears in the CMS
//   exclude        paths editors can never change (`list[].field` addresses a field of every item)
//   fields         per-path overrides: { kind, max, hint, label, optional, aspect: [w, h], width }
//   collections    per-path list options: { add, max, fixed, itemLabel, shape (item example for an empty list) }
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
};
