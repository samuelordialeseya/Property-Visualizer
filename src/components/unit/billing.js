// What each change in the unit panel does to a stored unit. Pure functions only, so the same
// code runs inside updateUnitTx and in billing.test.mjs.
//
// `cur` is always the unit as stored right now, `seen` the unit the person had on screen.
// A function throws a refusal when another device changed something that makes the action wrong.
import {
  MONTH_NAMES, monthIndex, statementTotal, unitBalance, unitStanding, isVacant,
  parseLocalDate, todayLocalISO, toCentavos, fromCentavos, formatPeso,
} from "../../lib/finance.js";

export const PAYMENT_METHODS = ["Cash", "GCash", "Bank Transfer", "Check"];

const MAX_MONTHS_BACK = 120; // a mistyped lease year must not produce thousands of rows
const refuse = (message) => Object.assign(new Error(message), { code: "conflict" });
const listOf = (value) => (Array.isArray(value) ? value.filter(Boolean) : []);
const pesos = (value) => fromCentavos(toCentavos(value));

/* ── Reading ───────────────────────────────────────────────────────────── */

export const billName = (bill) => {
  const index = monthIndex(bill?.month);
  return `${index < 0 ? bill?.month || "Bill" : MONTH_NAMES[index]} ${bill?.year ?? ""}`.trim();
};

export const formatDay = (value) => {
  const d = parseLocalDate(value);
  return d ? d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "";
};

// Months as one running number, which makes "the month after" and sorting trivial
const serialOf = (year, index) => Number(year) * 12 + index;
const billSerial = (bill) => {
  const index = monthIndex(bill?.month);
  return Number(bill?.year) && index >= 0 ? serialOf(bill.year, index) : 0;
};
const monthOf = (serial) => ({ year: String(Math.floor(serial / 12)), month: MONTH_NAMES[serial % 12] });
export const monthKey = ({ year, month }) => `${year}-${month}`;

/** Bills and not-yet-billed months since the lease started, newest first. */
export function billRows(unit, today = new Date()) {
  const bills = listOf(unit?.payment_history);
  const taken = new Set(bills.map(billSerial));
  const rows = bills.map((bill) => ({ serial: billSerial(bill), bill }));
  const start = parseLocalDate(unit?.tenant?.lease_start);
  if (start) {
    const now = serialOf(today.getFullYear(), today.getMonth());
    const first = Math.max(serialOf(start.getFullYear(), start.getMonth()), now - MAX_MONTHS_BACK);
    for (let serial = first; serial <= now; serial++) {
      if (!taken.has(serial)) rows.push({ serial, missing: monthOf(serial) });
    }
  }
  return rows.sort((a, b) => b.serial - a.serial);
}

/** Months a new bill can be made for, newest first, and the one to suggest. */
export function billableMonths(unit, today = new Date()) {
  const taken = new Set(listOf(unit?.payment_history).map(billSerial));
  const now = serialOf(today.getFullYear(), today.getMonth());
  const months = [];
  for (let serial = now + 3; serial >= now - 12; serial--) {
    if (!taken.has(serial)) months.push({ ...monthOf(serial), serial });
  }
  // This month if it has no bill yet, otherwise the next one that is free
  const suggested = [...months].reverse().find((m) => m.serial >= now) || months[0] || null;
  return { months, suggested };
}

// Before past_tenancies existed, a move-out kept one `last_tenant` and left the bills on the
// unit. Shown (and later archived) as a past tenancy, so an old debt does not go missing.
function legacyTenancy(unit) {
  const vacant = isVacant(unit);
  const tenant = unit?.last_tenant || (vacant ? unit?.tenant : null);
  const statements = vacant ? listOf(unit?.payment_history) : [];
  if (!tenant && statements.length === 0) return null;
  return {
    tenant: tenant || null,
    monthly_rent: 0,
    statements,
    balance_due: statements.length ? unitBalance({ ...unit, status: "occupied" }) : 0,
    ended_at: tenant?.ended_at || "",
    notes: "",
  };
}

/** Everyone who rented this unit before, latest first. */
export function pastTenancies(unit) {
  const legacy = legacyTenancy(unit);
  const time = (t) => parseLocalDate(t.ended_at)?.getTime() || 0;
  return [...(legacy ? [legacy] : []), ...listOf(unit?.past_tenancies).reverse()].sort((a, b) => time(b) - time(a));
}

/* ── Changing bills ────────────────────────────────────────────────────── */

function assertSameTenant(cur, seen) {
  if (isVacant(cur) || listOf(cur.past_tenancies).length !== listOf(seen?.past_tenancies).length) {
    throw refuse("This tenant was moved out on another device, so nothing was changed.");
  }
}

// The stored label follows the bills, so a tenant is only "up to date" once nothing is overdue
const labelFor = (unit, today) => (unitStanding(unit, today) === "overdue" ? "overdue" : "occupied");

function withBills(cur, history, today) {
  const status = history.length === 0 ? "occupied" : labelFor({ ...cur, payment_history: history }, today);
  return { payment_history: history, status };
}

function changeBill(cur, seen, id, change, today) {
  assertSameTenant(cur, seen);
  const history = listOf(cur.payment_history);
  const bill = history.find((b) => b.id === id);
  if (!bill) throw refuse("This bill was deleted on another device.");
  const next = change(bill);
  return withBills(cur, history.map((b) => (b === bill ? next : b)), today);
}

const amounts = (v) => ({
  electric_amount: pesos(v.electric),
  water_amount: pesos(v.water),
  other_amount: pesos(v.other),
  notes: String(v.notes || "").trim(),
});

export function createBill(cur, seen, { year, month, rent, ...values }, { today, now = new Date() } = {}) {
  assertSameTenant(cur, seen);
  const history = listOf(cur.payment_history);
  const bill = {
    id: monthKey({ year, month }),
    month, year,
    rent_amount: pesos(rent),
    ...amounts(values),
    recorded_at: now.toISOString(),
    is_paid: false,
    date_paid: "",
    method: "",
    screenshot_url: "",
  };
  if (history.some((b) => b.id === bill.id || billSerial(b) === billSerial(bill))) {
    throw refuse(`${billName(bill)} already has a bill. Close this form and open that bill to change it.`);
  }
  return withBills(cur, [bill, ...history], today);
}

export const editBill = (cur, seen, id, values, { today } = {}) =>
  changeBill(cur, seen, id, (bill) => ({ ...bill, ...amounts(values) }), today);

/** `expectedTotal` is the amount on screen: money must not be recorded against another figure. */
export const payBill = (cur, seen, id, { datePaid, method, receipt, expectedTotal }, { today } = {}) =>
  changeBill(cur, seen, id, (bill) => {
    if (bill.is_paid) throw refuse(`${billName(bill)} was already marked as paid on another device.`);
    if (toCentavos(statementTotal(bill)) !== toCentavos(expectedTotal)) {
      throw refuse(`This bill was changed on another device. It is now ${formatPeso(statementTotal(bill))}. Check the amount, then confirm again.`);
    }
    return { ...bill, is_paid: true, date_paid: datePaid, method, screenshot_url: receipt || bill.screenshot_url || "" };
  }, today);

export const undoPayment = (cur, seen, id, { today } = {}) =>
  changeBill(cur, seen, id, (bill) => ({ ...bill, is_paid: false, date_paid: "", method: "", screenshot_url: "" }), today);

export function deleteBill(cur, seen, id, { today } = {}) {
  assertSameTenant(cur, seen);
  const history = listOf(cur.payment_history);
  if (!history.some((b) => b.id === id)) return null;
  return withBills(cur, history.filter((b) => b.id !== id), today);
}

/* ── Unit and tenant details ───────────────────────────────────────────── */

const TENANT_FIELDS = ["name", "contact", "lease_start", "lease_end", "payment_method", "rent_due_date", "notes"];

export function draftOf(unit) {
  const tenant = isVacant(unit) ? null : unit.tenant;
  const text = (value, fallback = "") => String(value ?? fallback);
  return {
    unit_label: text(unit.unit_label),
    monthly_rent: text(unit.monthly_rent || ""),
    // Only used while the tenant has no bills yet
    overdue: unit.status === "overdue",
    name: text(tenant?.name),
    contact: text(tenant?.contact),
    lease_start: text(tenant?.lease_start),
    lease_end: text(tenant?.lease_end),
    payment_method: text(tenant?.payment_method || "Cash"),
    rent_due_date: text(tenant?.rent_due_date || "1"),
    notes: text(tenant?.notes),
  };
}

/** Problems that stop a save, by field name. */
export function detailErrors(draft, withTenant) {
  const errors = {};
  if (!draft.unit_label.trim()) errors.unit_label = "Give the unit a name or number.";
  if (Number(draft.monthly_rent) < 0) errors.monthly_rent = "Rent can't be less than ₱0.";
  if (!withTenant) return errors;

  if (!draft.name.trim()) errors.name = "Enter the tenant's name.";
  const day = Number(draft.rent_due_date);
  if (!Number.isInteger(day) || day < 1 || day > 31) errors.rent_due_date = "Use a day from 1 to 31.";
  const start = parseLocalDate(draft.lease_start);
  const end = parseLocalDate(draft.lease_end);
  const oddYear = (d) => d && (d.getFullYear() < 1950 || d.getFullYear() > 2150);
  if (oddYear(start)) errors.lease_start = "Check the year.";
  if (oddYear(end)) errors.lease_end = "Check the year.";
  else if (start && end && end <= start) errors.lease_end = "The lease has to end after it starts.";
  return errors;
}

/**
 * Only the fields that were really edited are written, so a form left open does not undo what
 * another device saved in the meantime.
 */
export function saveDetails(cur, seen, initial, draft, { withTenant, photoUrl, today } = {}) {
  const patch = {};
  const changed = (key) => draft[key] !== initial[key];
  if (changed("unit_label")) patch.unit_label = draft.unit_label.trim();
  if (changed("monthly_rent")) patch.monthly_rent = pesos(draft.monthly_rent);
  if (!withTenant) return patch;

  const value = (key) => draft[key].trim();
  if (isVacant(seen)) {
    if (!isVacant(cur)) throw refuse("Another device already added a tenant to this unit. Close this form to see them.");
    const legacy = legacyTenancy(cur);
    patch.tenant = Object.fromEntries(TENANT_FIELDS.map((key) => [key, value(key)]));
    patch.tenant.tenant_photo_url = photoUrl || "";
    patch.status = "occupied";
    // The new tenant starts with a clean ledger, whatever the old move-out left behind
    patch.payment_history = [];
    if (legacy) {
      patch.past_tenancies = [...listOf(cur.past_tenancies), legacy];
      patch.last_tenant = null;
    }
    return patch;
  }

  assertSameTenant(cur, seen);
  const edits = Object.fromEntries(TENANT_FIELDS.filter((key) => !cur.tenant || changed(key)).map((key) => [key, value(key)]));
  if (photoUrl) edits.tenant_photo_url = photoUrl;
  const tenant = { ...cur.tenant, ...edits };
  if (Object.keys(edits).length > 0) patch.tenant = tenant;

  const hasBills = listOf(cur.payment_history).length > 0;
  // Another due day can make a bill overdue, or no longer overdue
  if (hasBills && changed("rent_due_date")) patch.status = labelFor({ ...cur, tenant }, today);
  if (!hasBills && changed("overdue")) patch.status = draft.overdue ? "overdue" : "occupied";
  return patch;
}

/** For a unit marked occupied without any tenant details or bills: there is nothing to archive. */
export function markVacant(cur) {
  if (cur.tenant || listOf(cur.payment_history).length > 0) throw refuse("This unit has a tenant now. Use Move out instead.");
  return { status: "vacant" };
}

export function moveOutError(date, unit) {
  const day = parseLocalDate(date);
  if (!day) return "Choose the move-out date.";
  if (todayLocalISO(day) > todayLocalISO()) return "Choose today or an earlier date. The unit becomes vacant right away.";
  const start = parseLocalDate(unit?.tenant?.lease_start);
  if (start && day < start) return `The lease only started on ${formatDay(start)}.`;
  return null;
}
