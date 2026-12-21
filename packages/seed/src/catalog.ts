import type { Category } from '@spend-lens/shared';

/** All names are fictional. */

export interface Item {
  description: string;
  /** List price in USD before the supplier's own price factor. */
  basePrice: number;
  minQty: number;
  maxQty: number;
}

export interface CategoryCatalog {
  category: Category;
  /** Large suppliers that take most of the spend. */
  major: string[];
  mid: string[];
  /** Small suppliers with a few small purchases each. */
  tail: string[];
  items: Item[];
}

const item = (description: string, basePrice: number, minQty: number, maxQty: number): Item => ({
  description,
  basePrice,
  minQty,
  maxQty,
});

export const CATALOG: CategoryCatalog[] = [
  {
    category: 'IT Hardware',
    major: ['Vertex Computing Inc.', 'Copperline Systems Ltd'],
    mid: ['Kestrel Devices', 'Ironbark Technologies', 'Pinnacle Peripherals LLC', 'Halcyon Networks'],
    tail: ['ByteBox Supply', 'Cable Corner', 'Quickfix PC Repair', 'Lumen Screens', 'Tidal Tech Parts', 'Gridline Electronics'],
    items: [
      item('Laptop 14-inch business', 1150, 1, 10),
      item('Monitor 27-inch', 280, 1, 12),
      item('USB-C docking station', 190, 1, 10),
      item('Wireless keyboard and mouse set', 65, 1, 20),
      item('Network switch 24-port', 420, 1, 4),
      item('Rack server 1U', 4800, 1, 2),
      item('HDMI cable 2m', 12, 2, 30),
      item('Laptop battery replacement', 95, 1, 6),
    ],
  },
  {
    category: 'Software & SaaS',
    major: ['BlueRiver Software LLC', 'Cloudnine Platforms Inc.'],
    mid: ['Stackwise Labs', 'Orbitdesk Inc.', 'Ledgerly Software', 'Signalpath Analytics'],
    tail: ['Pixelnote Apps', 'Formfox', 'Tinytask Software', 'Snapdocs Online', 'Clearcal Scheduling', 'Vaultkey Passwords'],
    items: [
      item('CRM seat (monthly)', 85, 5, 60),
      item('Office suite license (annual)', 240, 5, 80),
      item('Cloud hosting (monthly)', 3200, 1, 1),
      item('Design tool seat (annual)', 600, 1, 10),
      item('Project management seat (monthly)', 15, 10, 80),
      item('Antivirus license (annual)', 45, 10, 100),
      item('Survey tool plan (monthly)', 39, 1, 2),
      item('Password manager seat (annual)', 36, 5, 50),
    ],
  },
  {
    category: 'Office Supplies',
    major: ['ACME Corp', 'Papyrus Office Supply Ltd'],
    mid: ['Deskmate Wholesale', 'Inkwell & Co', 'Staplefield Supplies', 'Officeline Direct'],
    tail: ['Corner Stationers', 'Paperclip Express', 'Daily Desk Store', 'Marker Hub', 'Folder Factory', 'Sunrise Print Shop'],
    items: [
      item('Copy paper A4 (box of 5 reams)', 32, 2, 40),
      item('Toner cartridge black', 89, 1, 12),
      item('Ballpoint pens (box of 50)', 18, 1, 10),
      item('Ergonomic office chair', 340, 1, 15),
      item('Standing desk', 620, 1, 10),
      item('Sticky notes (pack of 12)', 14, 1, 20),
      item('Whiteboard 120x90cm', 145, 1, 4),
      item('Archive boxes (pack of 10)', 28, 1, 15),
    ],
  },
  {
    category: 'Facilities & Maintenance',
    major: ['Atlas Facility Services SARL'],
    mid: ['Greenleaf Cleaning', 'Northgate Maintenance Ltd', 'Safeguard Security Services', 'Climatech HVAC', 'Evergreen Landscaping'],
    tail: ['Handy Hal Repairs', 'Bright Bulb Electric', 'Keymaster Locksmiths', 'Pest Patrol', 'Window Wizards', 'Drainpro Plumbing'],
    items: [
      item('Office cleaning (monthly contract)', 4200, 1, 1),
      item('HVAC maintenance visit', 680, 1, 3),
      item('Security guard service (per day)', 310, 5, 22),
      item('Light bulbs (box of 20)', 70, 1, 6),
      item('Lock repair call-out', 150, 1, 2),
      item('Pest control visit', 180, 1, 2),
      item('Landscaping service (monthly)', 950, 1, 1),
      item('Plumbing repair call-out', 195, 1, 2),
    ],
  },
  {
    category: 'Professional Services',
    major: ['Meridian Consulting Group'],
    mid: ['Harrow & Finch LLP', 'Clearview Audit Partners', 'Talentbridge Recruiting', 'Lexmont Legal Advisors', 'Quantia Advisory'],
    tail: ['Kumo Translation Services', 'Fieldnote Research', 'Swift Notary', 'Brightpath Coaching', 'Penwise Editing', 'Openbook Tax Prep'],
    items: [
      item('Strategy consulting (per day)', 2400, 1, 10),
      item('Legal advice (per hour)', 380, 2, 30),
      item('Annual audit fee', 28000, 1, 1),
      item('Recruitment fee (per hire)', 9500, 1, 2),
      item('Translation (per page)', 35, 5, 60),
      item('Notary fee', 60, 1, 3),
      item('Tax preparation', 180, 1, 1),
      item('Bookkeeping (monthly)', 450, 1, 1),
    ],
  },
  {
    category: 'Marketing',
    major: ['Brightline Media LLC'],
    mid: ['Spark & Rally Agency', 'Printhouse Graphics', 'Eventide Productions', 'Searchlight Digital', 'Banner Bros Signage'],
    tail: ['Promo Pens Plus', 'Local Flyer Co', 'Shutter Studio Photo', 'Swag Stop', 'Ad Corner', 'Tagline Copywriting'],
    items: [
      item('Digital ad campaign (monthly)', 6500, 1, 1),
      item('Trade show booth', 12000, 1, 1),
      item('Printed brochures (per 1,000)', 420, 1, 10),
      item('Branded pens (per 100)', 85, 1, 10),
      item('Product photography (per day)', 1100, 1, 3),
      item('Copywriting (per article)', 250, 1, 8),
      item('Roll-up banner', 120, 1, 6),
      item('Branded T-shirts (per 50)', 390, 1, 4),
    ],
  },
  {
    category: 'Travel',
    major: ['Skyward Travel Management Inc.', 'Harbor Hotels Group'],
    mid: ['Jetstream Airways', 'Cityline Car Rental', 'Railpass Express', 'Roomfinder Corporate Stays'],
    tail: ['Yellow Cab Co-op', 'Airport Express Shuttle', 'Bistro Central', 'Parkright Garages', 'Metro Ride', 'Corner Cafe Catering'],
    items: [
      item('Economy airfare (domestic)', 380, 1, 4),
      item('Economy airfare (international)', 1250, 1, 3),
      item('Hotel night (standard room)', 165, 1, 6),
      item('Car rental (per day)', 70, 1, 7),
      item('Train ticket', 95, 1, 4),
      item('Taxi fare', 35, 1, 3),
      item('Business meal', 60, 1, 8),
      item('Airport parking (per day)', 25, 1, 5),
    ],
  },
  {
    category: 'Logistics & Freight',
    major: ['Transcontinental Freight Ltd', 'Swiftship Logistics Inc.'],
    mid: ['Portside Customs Brokers', 'Coldchain Carriers', 'Palletpro Warehousing', 'Expressline Couriers'],
    tail: ['Two Wheels Courier', 'Boxit Packaging', 'Local Movers', 'Nextday Parcel', 'Crate & Haul', 'Quick Drop Delivery'],
    items: [
      item('Full truckload shipment', 2100, 1, 3),
      item('Pallet storage (per month)', 18, 10, 200),
      item('Courier delivery (same day)', 45, 1, 10),
      item('Ocean container 40ft', 3800, 1, 2),
      item('Customs clearance fee', 160, 1, 4),
      item('Parcel shipment', 14, 5, 100),
      item('Cold storage (per pallet, monthly)', 32, 10, 120),
      item('Moving service (per hour)', 120, 2, 8),
    ],
  },
  {
    category: 'Utilities',
    major: ['Gridpower Energy Inc.'],
    mid: ['Clearwater Utilities', 'Fiberlink Telecom', 'Metrogas Supply', 'Wavecall Mobile', 'Greenbin Waste Services'],
    tail: ['Aqua Pure Water Delivery', 'Hotspot Wifi Rentals', 'Spark Generator Hire', 'Recycle Right', 'Coolwater Dispensers', 'Signal Boost Repeaters'],
    items: [
      item('Electricity (monthly)', 5400, 1, 1),
      item('Water and sewer (monthly)', 780, 1, 1),
      item('Fiber internet line (monthly)', 450, 1, 3),
      item('Mobile plan (per line, monthly)', 38, 5, 80),
      item('Natural gas (monthly)', 1900, 1, 1),
      item('Waste collection (monthly)', 520, 1, 1),
      item('Bottled water delivery (5 gal)', 12, 4, 30),
      item('Generator rental (per day)', 190, 1, 3),
    ],
  },
  {
    category: 'Raw Materials',
    major: ['Steelbridge Metals Ltd', 'Polymera Plastics Inc.'],
    mid: ['Timberline Wood Products', 'Corrugo Packaging', 'Chemcore Industrial', 'Boltworks Fasteners'],
    tail: ['Glove Box Safety', 'Tape & Twine', 'Mini Metals Shop', 'Resin Corner', 'Sandpaper Supply Co', 'Rivet Rack'],
    items: [
      item('Steel sheet 2mm (per ton)', 950, 1, 20),
      item('Aluminum bar stock (per 100kg)', 310, 1, 15),
      item('Plastic resin pellets (25kg bag)', 48, 10, 200),
      item('Plywood sheet 18mm', 42, 10, 150),
      item('Corrugated boxes (per 500)', 380, 1, 20),
      item('Industrial solvent (20L drum)', 120, 1, 15),
      item('Safety gloves (box of 100)', 25, 1, 10),
      item('Packaging tape (case of 36)', 45, 1, 10),
    ],
  },
];

/**
 * Deliberate duplicate spellings of real catalog suppliers: case, punctuation,
 * legal suffixes (Inc/Inc., Ltd/Limited, LLC/L.L.C., SARL/S.A.R.L.), typos.
 * A variant shares its base supplier's category, prices and items.
 * Two contain a comma, so CSV quoting gets exercised.
 */
export const DUPLICATE_VARIANTS: ReadonlyArray<{ name: string; of: string }> = [
  { name: 'Acme Corporation', of: 'ACME Corp' },
  { name: 'ACME corp.', of: 'ACME Corp' },
  { name: 'Vertex Computing Inc', of: 'Vertex Computing Inc.' },
  { name: 'VERTEX COMPUTING INC.', of: 'Vertex Computing Inc.' },
  { name: 'Copperline Systems Limited', of: 'Copperline Systems Ltd' },
  { name: 'Blueriver Software', of: 'BlueRiver Software LLC' },
  { name: 'BlueRiver Software L.L.C.', of: 'BlueRiver Software LLC' },
  { name: 'Cloud Nine Platforms Inc.', of: 'Cloudnine Platforms Inc.' },
  { name: 'Papyrus Office Supply', of: 'Papyrus Office Supply Ltd' },
  { name: 'Inkwell and Co', of: 'Inkwell & Co' },
  { name: 'Atlas Facility Services', of: 'Atlas Facility Services SARL' },
  { name: 'ATLAS FACILITY SERVICES S.A.R.L.', of: 'Atlas Facility Services SARL' },
  { name: 'Greenleaf Cleaning Services', of: 'Greenleaf Cleaning' },
  { name: 'Meridian Consluting Group', of: 'Meridian Consulting Group' },
  { name: 'Meridian Consulting Grp', of: 'Meridian Consulting Group' },
  { name: 'Harrow and Finch LLP', of: 'Harrow & Finch LLP' },
  { name: 'Brightline Media, LLC', of: 'Brightline Media LLC' },
  { name: 'Brightline Media', of: 'Brightline Media LLC' },
  { name: 'Spark and Rally Agency', of: 'Spark & Rally Agency' },
  { name: 'Skyward Travel Management', of: 'Skyward Travel Management Inc.' },
  { name: 'Harbour Hotels Group', of: 'Harbor Hotels Group' },
  { name: 'Jetstream Airways Ltd', of: 'Jetstream Airways' },
  { name: 'Transcontinental Freight Limited', of: 'Transcontinental Freight Ltd' },
  { name: 'Swiftship Logistics', of: 'Swiftship Logistics Inc.' },
  { name: 'SwiftShip Logistics Inc', of: 'Swiftship Logistics Inc.' },
  { name: 'Gridpower Energy, Inc.', of: 'Gridpower Energy Inc.' },
  { name: 'Fiberlink Telecom LLC', of: 'Fiberlink Telecom' },
  { name: 'Steelbridge Metals', of: 'Steelbridge Metals Ltd' },
  { name: 'Polymera Plastics Incorporated', of: 'Polymera Plastics Inc.' },
  { name: 'Cable Corner Inc.', of: 'Cable Corner' },
  { name: 'Pest Patrol LLC', of: 'Pest Patrol' },
];

export const BUSINESS_UNITS = ['Operations', 'Finance', 'Sales', 'Marketing', 'IT', 'HR', 'R&D', 'Manufacturing'] as const;

/** The unit that usually buys from each category; other units buy the rest of the time. */
export const USUAL_BUYER: Record<Category, (typeof BUSINESS_UNITS)[number]> = {
  'IT Hardware': 'IT',
  'Software & SaaS': 'IT',
  'Office Supplies': 'Operations',
  'Facilities & Maintenance': 'Operations',
  'Professional Services': 'Finance',
  Marketing: 'Marketing',
  Travel: 'Sales',
  'Logistics & Freight': 'Operations',
  Utilities: 'Operations',
  'Raw Materials': 'Manufacturing',
};
