// Sample records for the public demo: one made-up landlord, three made-up buildings.
// Everything here is invented. Dates are worked out from today, so the demo always shows a
// normal month: most tenants paid, a few still due, a few late, some rooms vacant.
import { MONTH_NAMES, statementTotal, sumPesos, todayLocalISO } from "../finance.js";

// The same uid as DEMO_USER in AppShell.jsx
const OWNER = "demo-owner";

const PAYMENT_METHODS = ["GCash", "Bank Transfer", "Cash"];
const SAMPLE_RECEIPT = "/landing/sample-receipt.webp";
const SAMPLE_DOCUMENT = "/landing/sample-document.webp";

// ─── Buildings ────────────────────────────────────────────────────────────────
// Rooms are [x1, z1, x2, z2] in metres, seen from above; the street is on the +z side.

const SAMPAGUITA = {
  id: "demo-sampaguita",
  name: "Sampaguita Residences",
  address: "18 Kalachuchi Street, Marikina City",
  property_type: "Apartment Building",
  floors: 4,
  units_per_floor: 6,
  boughtYearsAgo: 9,
  property_value: 38500000,
  lot_area: "420 sqm",
  description: "Four floors with a glazed lobby and balconies on both sides. Water is sub-metered per unit.",
  photo_url: "/landing/photo-sampaguita.webp",
  architecture: {
    floors: 4,
    floor_height: 2.6,
    wall_material: "stucco",
    exterior_color: "#dfe4e8",
    trim_color: "#1e293b",
    railing_style: "glass",
    roof_type: "flat_parapet",
    roofs: [{ type: "flat_parapet", floor: 4, bounds: [-7.0, -5.3, 7.0, 5.3], parapet_height: 0.7, overhang: 0.18, color: "#262f3a" }],
  },
  rooms: () => {
    const wall = { wall_color: "#dfe4e8", material_type: "stucco", roof_type: "parapet", height: 2.6 };
    const brick = { ...wall, wall_color: "#4a5560", material_type: "brick" };
    const balcony = (side) => ({ has_balcony: true, balcony_side: side, balcony_depth: 1.3 });
    return floors(4, (f) => [
      { label: `Hallway ${f}F`, type: "hallway", at: [-4.6, -0.9, 4.6, 0.9], ...wall },
      { label: `Stairs ${f}F`, type: "stairwell", at: [-7.0, -0.9, -4.6, 0.9], ...brick },
      { label: `East Stairs ${f}F`, type: "stairwell", at: [4.6, -0.9, 7.0, 0.9], ...brick },
      f === 1
        ? { label: "Lobby", type: "common_area", at: [-7.0, 0.9, -2.4, 5.3], ...wall, window_style: "storefront", door_wall: "S" }
        : { label: `Unit ${f}01`, at: [-7.0, 0.9, -2.4, 5.3], rent: 14500, ...wall, door_wall: "N", ...balcony("S") },
      { label: `Unit ${f}02`, at: [-2.4, 0.9, 1.6, 5.3], rent: 12800, ...brick, door_wall: "N" },
      { label: `Unit ${f}03`, at: [1.6, 0.9, 7.0, 5.3], rent: 15500, ...wall, door_wall: "N", ...balcony("S") },
      { label: `Unit ${f}04`, at: [-7.0, -5.3, -2.4, -0.9], rent: 13800, ...wall, door_wall: "S", ...balcony("N") },
      { label: `Unit ${f}05`, at: [-2.4, -5.3, 1.6, -0.9], rent: 12500, ...brick, door_wall: "S" },
      { label: `Unit ${f}06`, at: [1.6, -5.3, 7.0, -0.9], rent: 14800, ...wall, door_wall: "S", ...balcony("N") },
    ]);
  },
  // Units not listed are paid up
  standing: {
    vacant: ["Unit 104", "Unit 206", "Unit 404"],
    overdue: ["Unit 203", "Unit 305", "Unit 402"],
    due: ["Unit 102", "Unit 201", "Unit 302", "Unit 406"],
    notBilled: ["Unit 303"],
  },
};

const KAWAYAN = {
  id: "demo-kawayan",
  name: "Kawayan Student Dormitory",
  address: "7 Kawayan Lane, Los Baños, Laguna",
  property_type: "Residential",
  floors: 3,
  units_per_floor: 5,
  boughtYearsAgo: 5,
  property_value: 14200000,
  lot_area: "260 sqm",
  description: "Walk-up dormitory near the campus. Rooms are rented per semester, electricity is billed per room.",
  photo_url: "/landing/photo-kawayan.webp",
  architecture: {
    floor_height: 2.6,
    wall_material: "stucco",
    exterior_color: "#ead9b0",
    trim_color: "#1e293b",
    railing_style: "steel_grill",
    roof_type: "gable",
    roofs: [{ type: "gable", floor: 3, bounds: [-7.0, -2.5, 9.4, 2.3], ridge_axis: "X", pitch_height: 1.65, overhang: 0.5, color: "#7c3f32" }],
  },
  rooms: () => floors(3, (f) => [
    ...[0, 1, 2, 3, 4].map((i) => ({
      label: `Room ${f}0${i + 1}`, at: [-7.0 + i * 2.8, -2.5, -4.2 + i * 2.8, 0.9], rent: 5200 + (f - 1) * 300,
      door_wall: "S", wall_color: "#ead9b0", material_type: "stucco", roof_type: "gable", height: 2.6,
    })),
    { label: `Walkway ${f}F`, type: "balcony_walkway", at: [-7.0, 0.9, 7.0, 2.3], wall_color: "#334155", material_type: "concrete", height: 2.6 },
    { label: `Stairs ${f}F`, type: "stairwell", at: [7.0, -2.5, 9.4, 2.3], wall_color: "#d8c79c", material_type: "concrete", height: 2.6 },
  ]),
  standing: { vacant: ["Room 105", "Room 304"], overdue: ["Room 202"], due: ["Room 101", "Room 303"], notBilled: [] },
};

const TISA = {
  id: "demo-tisa",
  name: "Bahay Tisa Compound",
  address: "45 Tisa Road, San Fernando, Pampanga",
  property_type: "Mixed-Use",
  floors: 2,
  units_per_floor: 5,
  boughtYearsAgo: 14,
  property_value: 21000000,
  lot_area: "540 sqm",
  description: "L-shaped compound around a courtyard. Shops open onto the courtyard, with family units upstairs and in the side wing.",
  photo_url: "/landing/photo-tisa.webp",
  architecture: {
    floor_height: 2.7,
    wall_material: "brick",
    exterior_color: "#d2a98a",
    trim_color: "#1e293b",
    railing_style: "steel_grill",
    roof_type: "hip",
    roofs: [
      { type: "hip", floor: 2, bounds: [-6.6, -5.4, 5.4, -0.8], pitch_height: 1.55, overhang: 0.45, color: "#475569" },
      { type: "hip", floor: 2, bounds: [-6.6, -0.8, -2.0, 5.2], pitch_height: 1.45, overhang: 0.45, color: "#475569" },
    ],
  },
  rooms: () => floors(2, (f) => {
    const wall = { wall_color: "#d2a98a", material_type: "brick", height: 2.7 };
    const path = { type: "balcony_walkway", wall_color: "#334155", material_type: "concrete", height: 2.7 };
    return [
      { label: `Stairs ${f}F`, type: "stairwell", at: [-6.6, -5.4, -3.4, -0.8], ...wall, wall_color: "#cbd5e1", material_type: "concrete" },
      ...[0, 1, 2].map((i) => ({
        label: f === 1 ? `Shop ${i + 1}` : `2${String.fromCharCode(65 + i)}`,
        at: [-3.4 + i * 2.94, -5.4, -0.46 + i * 2.94, -2.1], rent: f === 1 ? 11500 : 8800, ...wall, door_wall: "S",
        window_style: f === 1 ? "storefront" : "standard",
      })),
      { label: `North Walkway ${f}F`, at: [-3.4, -2.1, 5.42, -0.8], ...path },
      ...[0, 1].map((j) => ({
        label: f === 1 ? `1${String.fromCharCode(68 + j)}` : `2${String.fromCharCode(68 + j)}`,
        at: [-6.6, -0.8 + j * 3, -3.3, 2.2 + j * 3], rent: 8200, ...wall, door_wall: "E",
      })),
      { label: `West Walkway ${f}F`, at: [-3.3, -0.8, -2.0, 5.2], ...path },
    ];
  }),
  standing: { vacant: ["2B"], overdue: ["1E"], due: ["Shop 2"], notBilled: [] },
};

const TENANTS = [
  "Marites Villanueva", "Jun Pascual", "Carla Mendoza", "Rodel Aquino", "Liza Santiago", "Paolo Ramirez", "Tess Navarro",
  "Dennis Ocampo", "Grace Magsaysay", "Noel Fajardo", "Joy Baltazar", "Arnel Cabrera", "Bea Lorenzo", "Mark Salonga",
  "Rowena Dizon", "Kiko Manalo", "Shiela Pineda", "Gilbert Tolentino", "Ella Marquez", "Ramil Cordero", "Jenny Yap",
  "Allan Gatdula", "Cherry Abad", "Vince Soriano", "Lorna Estrella", "Miko Alcantara", "Dang Robles", "Oscar Lim",
  "Pia Bernardo", "Jerome Tiongson", "Nica Valdez", "Edwin Matias", "Rhea Zamora", "Cocoy Sarmiento", "Aileen Buenaventura",
  "Totoy Macaraeg", "Mia Cuevas", "Renz Panganiban", "Glenda Arroyo", "Ivan Quiambao", "Sheryl Legaspi", "Boyet Hilario",
  "Tina Escueta", "Romy Valerio", "Kaye Montano", "Elmer Punzalan", "Donna Rosales", "Jepoy Sison", "Weng Alvarez", "Mando Cariaga",
];
const SHOPS = { "Shop 1": "Marites Sari-Sari Store", "Shop 2": "Ate Joy's Carinderia", "Shop 3": "Labada Express Laundry" };

// ─── Helpers ──────────────────────────────────────────────────────────────────

const floors = (count, roomsOn) =>
  Array.from({ length: count }, (_, i) => roomsOn(i + 1).map((room) => ({ ...room, floor: i + 1 }))).flat();

// Repeatable "random" numbers: Reset has to bring back exactly the same bills
const vary = (seed, range) => (seed * 7877 + 1013) % range;

const slug = (label) => label.toLowerCase().replace(/[^a-z0-9]+/g, "-");

const round2 = (n) => Math.round(n * 100) / 100;

function sampleClock(now) {
  const [year, month, day] = [now.getFullYear(), now.getMonth(), now.getDate()];
  const lastDay = new Date(year, month + 1, 0).getDate();
  return {
    // Months are counted back from this one; day 31 becomes the last day of shorter months
    monthsAgo: (count, onDay = 1) => {
      const last = new Date(year, month - count + 1, 0).getDate();
      return new Date(year, month - count, Math.min(onDay, last));
    },
    daysFromNow: (count) => new Date(year, month, day + count),
    dueSoon: Math.min(day + 3, lastDay),
    day,
  };
}

// ─── Units and bills ──────────────────────────────────────────────────────────

const standingOf = (building, label) =>
  Object.keys(building.standing).find((key) => building.standing[key].includes(label)) || "paid";

function sampleUnit(building, room, number, clock) {
  const [x1, z1, x2, z2] = room.at;
  const type = room.type || "unit";
  const base = {
    unit_label: room.label,
    floor: room.floor,
    element_type: type,
    bounds: room.at,
    x: round2((x1 + x2) / 2),
    z: round2((z1 + z2) / 2),
    width: round2(x2 - x1),
    depth: round2(z2 - z1),
    height: room.height,
    rotation: 0,
    roof_type: room.roof_type || "flat",
    material_type: room.material_type,
    wall_color: room.wall_color,
    texture_url: null,
    window_style: room.window_style || "standard",
    door_wall: room.door_wall || null,
    has_balcony: !!room.has_balcony,
    balcony_side: room.balcony_side || "S",
    balcony_depth: room.balcony_depth || 1,
    monthly_rent: room.rent || 0,
    status: "vacant",
    tenant: null,
    payment_history: [],
    buildingId: building.id,
    user_id: OWNER,
  };
  if (type !== "unit") return base;

  const standing = standingOf(building, room.label);
  if (standing === "vacant") return { ...base, ...(room.label === "Unit 206" ? movedOut(base, clock) : {}) };

  const monthsIn = 3 + vary(number, 9);
  const dueDay = standing === "due" ? clock.dueSoon : 5;
  const person = TENANTS[number % TENANTS.length];
  const name = SHOPS[room.label] || person;
  // One lease that is about to end and one that already did, so the reminders have something to show
  const leaseEnd = { "Unit 202": clock.daysFromNow(18), "2A": clock.daysFromNow(-12) }[room.label]
    || clock.daysFromNow(60 + vary(number, 240));

  return {
    ...base,
    status: standing === "overdue" ? "overdue" : "occupied",
    tenant: {
      name,
      contact: `0900 555 0${String(100 + number)}`,
      lease_start: todayLocalISO(clock.monthsAgo(monthsIn, 1)),
      lease_end: todayLocalISO(leaseEnd),
      rent_due_date: String(dueDay),
      payment_method: PAYMENT_METHODS[number % 3],
      notes: number % 6 === 0 ? "Prefers text messages. Two months deposit paid." : "",
      tenant_photo_url: "",
    },
    payment_history: bills({ unit: base, number, monthsIn, dueDay, standing, clock }),
  };
}

function bills({ unit, number, monthsIn, dueDay, standing, clock }) {
  // How many of the latest months are still open
  const open = standing === "overdue" ? 1 + (number % 2) : standing === "due" ? 1 : 0;
  const list = [];
  for (let ago = monthsIn; ago >= 0; ago--) {
    // Nobody issued this month's bill to this tenant yet
    if (ago === 0 && standing === "notBilled") continue;
    const issued = clock.monthsAgo(ago, 1);
    const month = MONTH_NAMES[issued.getMonth()];
    // A late tenant is behind since last month at least, so it is late on any day of the month
    const isPaid = standing === "overdue" ? ago > open : ago >= open;
    const paidOn = clock.monthsAgo(ago, ago === 0 ? Math.min(dueDay, clock.day) : dueDay);
    const method = PAYMENT_METHODS[number % 3];
    list.push({
      id: `${issued.getFullYear()}-${month}`,
      month,
      year: issued.getFullYear(),
      rent_amount: unit.monthly_rent,
      electric_amount: 780 + vary(number * 13 + ago, 1900),
      water_amount: 180 + vary(number * 5 + ago, 320),
      other_amount: number % 4 === 0 ? 300 : 0,
      notes: number % 4 === 0 ? "Parking slot" : "",
      is_paid: isPaid,
      date_paid: isPaid ? todayLocalISO(paidOn) : "",
      method: isPaid ? method : "",
      screenshot_url: isPaid && method === "GCash" && ago < 2 ? SAMPLE_RECEIPT : "",
      recorded_at: issued.toISOString(),
    });
  }
  return list;
}

// A former tenant who left with one bill open, to show what is kept after a move-out
function movedOut(unit, clock) {
  const statements = [3, 2, 1].map((ago) => {
    const issued = clock.monthsAgo(ago, 1);
    const month = MONTH_NAMES[issued.getMonth()];
    return {
      id: `${issued.getFullYear()}-${month}`, month, year: issued.getFullYear(),
      rent_amount: unit.monthly_rent, electric_amount: 1240, water_amount: 260, other_amount: 0, notes: "",
      is_paid: ago > 1, date_paid: ago > 1 ? todayLocalISO(clock.monthsAgo(ago, 5)) : "", method: ago > 1 ? "Cash" : "",
      screenshot_url: "", recorded_at: issued.toISOString(),
    };
  });
  return {
    past_tenancies: [{
      tenant: {
        name: "Hector Dimalanta", contact: "0900 555 0199", rent_due_date: "5", payment_method: "Cash", notes: "",
        lease_start: todayLocalISO(clock.monthsAgo(14)), lease_end: todayLocalISO(clock.monthsAgo(1, 28)),
      },
      monthly_rent: unit.monthly_rent,
      statements,
      balance_due: sumPesos(statements.filter((s) => !s.is_paid).map(statementTotal)),
      ended_at: todayLocalISO(clock.monthsAgo(1, 28)),
      notes: "Keys returned. Last month to be paid by bank transfer.",
    }],
  };
}

// ─── Everything around the units ──────────────────────────────────────────────

const ticket = (building, unitLabel, fields, clock) => ({
  building_id: building.id,
  user_id: OWNER,
  unit_id: unitLabel ? unitId(building, unitLabel) : "common_area",
  unit_label: unitLabel || "Common Area",
  description: "",
  priority: "medium",
  workforce: "vendor",
  vendor_name: null,
  assigned_staff_id: null,
  material_cost: 0,
  labor_cost: 0,
  total_cost: (fields.material_cost || 0) + (fields.labor_cost || 0),
  billing_type: "landlord_expense",
  receipt_urls: [],
  status: "reported",
  is_paid: false,
  ...fields,
  created_at: clock.daysFromNow(-fields.daysAgo).toISOString(),
});

const unitId = (building, label) => `${building.id}-${slug(label)}`;

const TICKETS = [
  [SAMPAGUITA, "Unit 203", { title: "Aircon is leaking water", description: "Drips onto the bed at night. Tenant put a pail under it.", priority: "urgent", vendor_name: "CoolBreeze Aircon Services", material_cost: 650, labor_cost: 1200, daysAgo: 1 }],
  [SAMPAGUITA, "Unit 401", { title: "Balcony door won't lock", priority: "high", workforce: "staff", assigned_staff_id: "demo-staff-mang-ben", material_cost: 380, labor_cost: 0, status: "approved", daysAgo: 4 }],
  [SAMPAGUITA, null, { title: "Repaint second floor hallway", priority: "low", workforce: "staff", assigned_staff_id: "demo-staff-mang-ben", material_cost: 4200, labor_cost: 2500, status: "work_finished", daysAgo: 16 }],
  [SAMPAGUITA, "Unit 304", { title: "Replace kitchen faucet", vendor_name: "Tubero ni Mang Lito", material_cost: 890, labor_cost: 500, status: "settled", is_paid: true, receipt_urls: [SAMPLE_RECEIPT], daysAgo: 38 }],
  [KAWAYAN, "Room 303", { title: "Ceiling fan is noisy", priority: "low", workforce: "diy", material_cost: 0, labor_cost: 0, daysAgo: 3 }],
  [KAWAYAN, null, { title: "Roof gutter is clogged", description: "Water spills over the walkway when it rains.", priority: "high", workforce: "staff", assigned_staff_id: "demo-staff-ate-luz", material_cost: 0, labor_cost: 800, status: "approved", daysAgo: 6 }],
  [TISA, "Shop 3", { title: "Extra outlet for the dryer", workforce: "vendor", vendor_name: "Ilaw Electrical", material_cost: 1450, labor_cost: 1800, status: "work_finished", daysAgo: 11 }],
];

const STAFF = {
  "demo-staff-mang-ben": { name: "Benjamin Tagle", role: "Caretaker", phone: "0900 555 0301", pay_type: "monthly_salary", monthly_salary: 14000, petty_cash_balance: 1500, assigned_properties: [SAMPAGUITA.id, TISA.id] },
  "demo-staff-ate-luz": { name: "Luz Catacutan", role: "Cleaner", phone: "0900 555 0302", pay_type: "monthly_salary", monthly_salary: 9500, petty_cash_balance: 0, assigned_properties: [KAWAYAN.id] },
  "demo-staff-dante": { name: "Dante Ilagan", role: "Maintenance Tech", phone: "0900 555 0303", pay_type: "per_errand", monthly_salary: 0, petty_cash_balance: 0, assigned_properties: [] },
};

const ERRANDS = [
  ["demo-staff-mang-ben", { type: "cash_advance", title: "Cash for hallway paint", amount: 1500, daysAgo: 9 }],
  ["demo-staff-mang-ben", { type: "errand", title: "Bought door lock for 401", amount: 380, daysAgo: 3, receipt_url: SAMPLE_RECEIPT }],
  ["demo-staff-mang-ben", { type: "errand", title: "Read the water meters", amount: 300, daysAgo: 20, is_paid: true }],
  ["demo-staff-ate-luz", { type: "errand", title: "Cleaning supplies", amount: 640, daysAgo: 5 }],
  ["demo-staff-dante", { type: "errand", title: "Fixed the lobby light", amount: 750, daysAgo: 8 }],
];

const DOCUMENTS = [
  [SAMPAGUITA, { title: "Land title (TCT)", category: "title", description: "Certified true copy", physical_location: "Safe", issuedYearsAgo: 9 }],
  [SAMPAGUITA, { title: "Fire insurance policy", category: "insurance", physical_location: "Blue Folder - Desk", issuedYearsAgo: 1, expiresInDays: 24 }],
  [SAMPAGUITA, { title: "Business permit", category: "government", physical_location: "Filing Cabinet", issuedYearsAgo: 1, expiresInDays: 120 }],
  [KAWAYAN, { title: "Land title (TCT)", category: "title", description: "Certified true copy", physical_location: "Safety Deposit Box", issuedYearsAgo: 5 }],
  [KAWAYAN, { title: "Electric service contract", category: "electricity", physical_location: "Filing Cabinet", issuedYearsAgo: 5 }],
  [TISA, { title: "Land title (TCT)", category: "title", description: "Certified true copy", physical_location: "Safe", issuedYearsAgo: 14 }],
  [TISA, { title: "Bank loan papers", category: "loan", physical_location: "Office Drawer", issuedYearsAgo: 3 }],
];

/** Every sample record as { "collection/id/...": data }. */
export function buildSampleData(now = new Date()) {
  const clock = sampleClock(now);
  const records = {
    [`users/${OWNER}`]: { manager_name: "Elena Bautista", email: "demo@example.com", default_currency: "PHP" },
  };

  let tenantNumber = 0;
  // The newest building is listed first in the app
  [SAMPAGUITA, KAWAYAN, TISA].forEach((building, index) => {
    const { id, rooms, standing, boughtYearsAgo, ...data } = building;
    records[`buildings/${id}`] = {
      ...data,
      architecture: data.architecture,
      purchase_date: todayLocalISO(clock.monthsAgo(boughtYearsAgo * 12, 15)),
      property_value_hidden: false,
      wall_finish: data.architecture.wall_material,
      created_at: clock.monthsAgo(12 + index, 10).toISOString(),
      user_id: OWNER,
    };
    rooms().forEach((room) => {
      records[`buildings/${id}/units/${unitId(building, room.label)}`] =
        sampleUnit(building, room, room.type ? 0 : tenantNumber++, clock);
    });
  });

  TICKETS.forEach(([building, label, fields], i) => {
    const { daysAgo, ...data } = ticket(building, label, fields, clock);
    records[`maintenance/demo-ticket-${i + 1}`] = data;
  });
  Object.entries(STAFF).forEach(([id, person]) => {
    records[`staff/${id}`] = { ...person, user_id: OWNER, created_at: clock.monthsAgo(11).toISOString() };
  });
  ERRANDS.forEach(([staffId, { daysAgo, ...errand }], i) => {
    const date = clock.daysFromNow(-daysAgo);
    records[`errands/demo-errand-${i + 1}`] = {
      is_paid: false, receipt_url: null, ...errand,
      staff_id: staffId, user_id: OWNER, date: todayLocalISO(date), created_at: date.toISOString(),
    };
  });
  DOCUMENTS.forEach(([building, { issuedYearsAgo, expiresInDays, ...document }], i) => {
    records[`buildings/${building.id}/documents/demo-document-${i + 1}`] = {
      description: "", ...document,
      file_url: SAMPLE_DOCUMENT,
      thumbnail_url: SAMPLE_DOCUMENT,
      issue_date: todayLocalISO(clock.monthsAgo(issuedYearsAgo * 12, 12)),
      expiry_date: expiresInDays ? todayLocalISO(clock.daysFromNow(expiresInDays)) : "",
      created_at: clock.monthsAgo(6, 1 + i).toISOString(),
      user_id: OWNER,
    };
  });
  return records;
}
