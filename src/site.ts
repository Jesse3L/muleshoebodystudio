// Single source of truth for business details (NAP). Update here and it flows site-wide.
export const site = {
  name: 'Muleshoe Body Studio',
  url: 'https://muleshoebodystudio.com',
  phone: '(806) 272-4000',
  phoneHref: 'tel:+18062724000',
  email: '', // optional — add a studio inbox when you have one
  street: '1106 W American Blvd',
  city: 'Muleshoe',
  region: 'TX',
  zip: '79347',
  county: 'Bailey County',
  geo: { lat: 34.2265, lng: -102.7343 },
  hours: 'Monday to Thursday, 8 AM to 5 PM',
  hoursSpec: [{ days: ['Monday', 'Tuesday', 'Wednesday', 'Thursday'], opens: '08:00', closes: '17:00' }],
  mapsUrl: 'https://www.google.com/maps/search/?api=1&query=1106+W+American+Blvd+Muleshoe+TX+79347',
  serviceArea: [
    'Muleshoe', 'Lubbock', 'Clovis', 'Littlefield', 'Friona', 'Farwell',
    'Sudan', 'Earth', 'Morton', 'Dimmitt', 'Portales', 'Bovina',
  ],
  // Prices shown on the site. Bookable services and their prices live in the database (Studio → Setup).
  prices: {
    assessment: 0,
    single: 60,
    plan12: 1899,
    plan24: 2500,
    maintenance: 250,
  },
};
