// One place for every money and rent-status rule, so all screens show the same figures.
// Pure functions only (no React, no Firebase): see tests/unit/finance.test.mjs.
//
// A unit carries `payment_history`: the bills issued to the current tenant. Closed
// tenancies are archived in `past_tenancies[].statements` and never count for the
// current tenant. A month without a bill is "not billed", never overdue.
//
// `today` is optional everywhere and may be a Date or a "YYYY-MM-DD" string.

export const MONTH_NAMES = ["January","February","March","April","May","June","July","August","September","October","November","December"];

/* ── Pesos and centavos ────────────────────────────────────────────────── */

// Sums run on whole centavos: 0.1 + 0.2 style leftovers would otherwise show up in totals
export function toCentavos(value) {
  const n = typeof value === "string" ? Number(value.replace(/[₱,\s]/g, "")) : Number(value);
  if (!Number.isFinite(n)) return 0;
  // toPrecision first, because 1.005 * 100 is 100.49999999999999 in floating point
  return Math.round(Number((n * 100).toPrecision(15))) || 0;
}

export const fromCentavos = (centavos) => (Math.round(centavos) || 0) / 100;

export const sumPesos = (values) => fromCentavos((values || []).reduce((sum, v) => sum + toCentavos(v), 0));

// "₱15,000" for whole pesos, "₱1,234.50" as soon as there are centavos
export function formatPeso(value) {
  const c = toCentavos(value);
  const digits = c % 100 === 0 ? 0 : 2;
  const text = (Math.abs(c) / 100).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return `${c < 0 ? "-" : ""}₱${text}`;
}

/* ── Dates ─────────────────────────────────────────────────────────────── */

const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

// "2026-12-05" means that calendar day here, not midnight UTC (which new Date() assumes).
// Also takes full ISO timestamps, Dates and Firestore timestamps. Returns null when unusable.
export function parseLocalDate(value) {
  if (!value) return null;
  if (typeof value.toDate === "function") return parseLocalDate(value.toDate());
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : startOfDay(value);
  if (typeof value !== "string") return null;
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value.trim());
  if (m) {
    const [y, mo, day] = [Number(m[1]), Number(m[2]) - 1, Number(m[3])];
    const d = new Date(y, mo, day);
    return d.getFullYear() === y && d.getMonth() === mo && d.getDate() === day ? d : null;
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : startOfDay(parsed);
}

// Local "YYYY-MM-DD". toISOString() is UTC, so it gives yesterday before 8 AM in Manila.
export function todayLocalISO(now = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

const resolveToday = (today) => parseLocalDate(today) || startOfDay(new Date());

/* ── Bills ─────────────────────────────────────────────────────────────── */

// `charges` are extra linked lines such as a repair billed to the tenant: [{ label, amount }]
export function statementTotal(statement) {
  if (!statement) return 0;
  const charges = Array.isArray(statement.charges) ? statement.charges : [];
  return sumPesos([
    statement.rent_amount,
    statement.electric_amount,
    statement.water_amount,
    statement.other_amount,
    ...charges.map((c) => c?.amount),
  ]);
}

// Accepts "December", "Dec" or 0-11 (like Date#getMonth). Returns -1 when unknown.
export function monthIndex(month) {
  if (typeof month === "number") return Number.isInteger(month) && month >= 0 && month <= 11 ? month : -1;
  const key = String(month || "").trim().slice(0, 3).toLowerCase();
  return key.length === 3 ? MONTH_NAMES.findIndex((m) => m.slice(0, 3).toLowerCase() === key) : -1;
}

const sameMonth = (statement, year, index) =>
  index >= 0 &&
  Number(statement?.year) === Number(year) && monthIndex(statement?.month) === index;

const billsOf = (unit) => (Array.isArray(unit?.payment_history) ? unit.payment_history.filter(Boolean) : []);

// The tenant's due day within the billed month. Day 31 falls on the last day of shorter months.
export function statementDueDate(statement, unit) {
  const year = Number(statement?.year);
  const index = monthIndex(statement?.month);
  if (!year || index < 0) return null;
  const lastDay = new Date(year, index + 1, 0).getDate();
  const day = parseInt(unit?.tenant?.rent_due_date, 10);
  return new Date(year, index, Math.min(Math.max(day || 1, 1), lastDay));
}

// A unit with no status is shown as vacant everywhere in the app
export const isVacant = (unit) => !unit || !unit.status || unit.status === "vacant";

// Rooms such as hallways and stairs live in the same list but are never rented out
export const isRentable = (unit) => !!unit && (!unit.element_type || unit.element_type === "unit");

/**
 * Bills the current tenant still owes, oldest first. Each item is a copy with
 * { total, due_date: "YYYY-MM-DD" | null, is_overdue } added for display: look the bill
 * up by id when saving, so these extras are not written back.
 */
export function unpaidStatements(unit, today) {
  if (isVacant(unit)) return [];
  const now = resolveToday(today);
  return billsOf(unit)
    .filter((s) => !s.is_paid && !s.is_missing)
    .map((s) => {
      const due = statementDueDate(s, unit);
      return { ...s, total: statementTotal(s), due_date: due ? todayLocalISO(due) : null, is_overdue: !!due && now > due };
    })
    .filter((s) => s.total > 0)
    .sort((a, b) => (a.due_date || "9999").localeCompare(b.due_date || "9999"));
}

export const unitBalance = (unit, today) => sumPesos(unpaidStatements(unit, today).map((s) => s.total));

// The part of the balance whose due date has passed
export const overdueBalance = (unit, today) =>
  sumPesos(unpaidStatements(unit, today).filter((s) => s.is_overdue).map((s) => s.total));

/**
 * 'vacant' | 'paid' | 'due' | 'overdue'. Bills decide as soon as there are any. Owners who
 * never issue bills rely on the status they set by hand, so that still counts for them.
 */
export function unitStanding(unit, today) {
  if (isVacant(unit)) return "vacant";
  const unpaid = unpaidStatements(unit, today);
  if (unpaid.some((s) => s.is_overdue)) return "overdue";
  if (unpaid.length > 0) return "due";
  return unit.status === "overdue" && billsOf(unit).length === 0 ? "overdue" : "paid";
}

/* ── Leases ────────────────────────────────────────────────────────────── */

// Days until the lease ends: 0 on the last day, negative once expired, null without an end date
export function leaseDaysLeft(unit, today) {
  if (isVacant(unit)) return null;
  const end = parseLocalDate(unit.tenant?.lease_end);
  return end ? Math.round((end - resolveToday(today)) / 86400000) : null;
}

/* ── Totals across units ───────────────────────────────────────────────── */

/**
 * Monthly rent of units that have a tenant. A tenant who is behind still lives there, so
 * overdue units count as occupied; vacant units only appear in `vacantRent`.
 */
export function rentRoll(units) {
  const rentable = (units || []).filter(isRentable);
  const occupied = rentable.filter((u) => !isVacant(u));
  const vacant = rentable.filter(isVacant);
  return {
    total: sumPesos(occupied.map((u) => u.monthly_rent)),
    vacantRent: sumPesos(vacant.map((u) => u.monthly_rent)),
    unitCount: rentable.length,
    occupiedCount: occupied.length,
    vacantCount: vacant.length,
    occupancyPct: rentable.length ? Math.round((occupied.length / rentable.length) * 100) : 0,
  };
}

/**
 * What was billed for one month and how much of it has been paid. `month` is "December" or
 * 0-11. Bills of tenants who have since moved out are included. `rate` is null when nothing
 * was billed: that is "no bills yet", not 0% collected.
 */
export function collectionSummary(units, year, month) {
  const index = monthIndex(month);
  let billed = 0, collected = 0, billCount = 0, paidCount = 0, notBilledCount = 0;
  (units || []).filter(isRentable).forEach((u) => {
    const current = billsOf(u).filter((s) => sameMonth(s, year, index));
    const past = (Array.isArray(u.past_tenancies) ? u.past_tenancies : [])
      .flatMap((t) => (Array.isArray(t?.statements) ? t.statements : []))
      .filter((s) => sameMonth(s, year, index));
    if (!isVacant(u) && current.length === 0) notBilledCount++;
    [...current, ...past].forEach((s) => {
      const total = toCentavos(statementTotal(s));
      billed += total;
      billCount++;
      if (s.is_paid) { collected += total; paidCount++; }
    });
  });
  return {
    billed: fromCentavos(billed),
    collected: fromCentavos(collected),
    outstanding: fromCentavos(billed - collected),
    rate: billed > 0 ? Math.round((collected / billed) * 100) : null,
    billCount, paidCount, notBilledCount,
  };
}
