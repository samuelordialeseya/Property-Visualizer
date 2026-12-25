// Run with: node --test src/components/unit/billing.test.mjs
process.env.TZ = "Asia/Manila";
import test from "node:test";
import assert from "node:assert/strict";
import {
  billRows, billableMonths, pastTenancies, createBill, editBill, payBill, undoPayment, deleteBill,
  draftOf, detailErrors, saveDetails, moveOutError,
} from "./billing.js";
import { unitBalance, todayLocalISO } from "../../lib/finance.js";

const today = "2026-12-25";
const opts = { today };
const bill = (month, over = {}) => ({
  id: `2026-${month}`, year: 2026, month, rent_amount: 7000, electric_amount: 0, water_amount: 0, other_amount: 0, is_paid: false, ...over,
});
const unit = (over = {}) => ({
  id: "u1", unit_label: "101", status: "overdue", monthly_rent: 7000,
  tenant: { name: "Maria", contact: "0917", lease_start: "2026-10-01", lease_end: "2027-01-31", rent_due_date: "5", payment_method: "GCash", notes: "" },
  payment_history: [bill("December"), bill("November"), bill("October", { is_paid: true })], ...over,
});
const pay = (u, month, over = {}) => payBill(u, u, `2026-${month}`, { datePaid: today, method: "GCash", expectedTotal: 7000, ...over }, opts);

test("paying one of two overdue bills keeps the tenant overdue, paying both clears it", () => {
  const u = unit();
  const first = pay(u, "November");
  assert.equal(first.status, "overdue");
  assert.equal(pay({ ...u, ...first }, "December").status, "occupied");
});

test("a payment keeps what another device stored in between", () => {
  const seen = unit({ payment_history: [bill("November")] });
  const cur = unit({ payment_history: [bill("November"), bill("August", { is_paid: true })] });
  assert.equal(payBill(cur, seen, "2026-November", { datePaid: today, method: "Cash", expectedTotal: 7000 }, opts).payment_history.length, 2);
});

test("a payment is refused when the bill changed, was paid, was deleted or the tenant left", () => {
  const u = unit();
  assert.throws(() => pay(u, "November", { expectedTotal: 6000 }), /₱7,000/);
  assert.throws(() => pay(u, "October"), /already marked as paid/);
  assert.throws(() => pay(u, "June"), /deleted/);
  assert.throws(() => payBill(unit({ status: "vacant", tenant: null }), u, "2026-November", { expectedTotal: 7000 }, opts), /moved out/);
  assert.throws(() => payBill(unit({ past_tenancies: [{}] }), u, "2026-November", { expectedTotal: 7000 }, opts), /moved out/);
});

test("undoing a payment makes the bill owed again", () => {
  const u = unit({ status: "occupied", payment_history: [bill("November", { is_paid: true, date_paid: today, screenshot_url: "x" })] });
  const next = undoPayment(u, u, "2026-November", opts);
  assert.equal(next.status, "overdue");
  assert.deepEqual([next.payment_history[0].date_paid, next.payment_history[0].screenshot_url], ["", ""]);
});

test("bills take centavos, and a month can only be billed once", () => {
  const u = unit({ payment_history: [bill("November", { year: "2026" })], status: "occupied" });
  const values = { rent: 7000.1, electric: "1234.56", water: "0.2", other: "", notes: " x " };
  const next = createBill(u, u, { year: "2026", month: "December", ...values }, opts);
  assert.equal(unitBalance({ ...u, payment_history: [next.payment_history[0]] }, today), 8234.86);
  assert.equal(next.payment_history[0].notes, "x");
  assert.throws(() => createBill(u, u, { year: "2026", month: "November", ...values }, opts), /already has a bill/);
});

test("editing a bill keeps its rent, repair charges and payment", () => {
  const u = unit({ payment_history: [bill("November", { charges: [{ amount: 500 }], is_paid: true })] });
  const [b] = editBill(u, u, "2026-November", { electric: "10.5", water: "", other: "", notes: "" }, opts).payment_history;
  assert.deepEqual([b.rent_amount, b.charges.length, b.is_paid, b.electric_amount], [7000, 1, true, 10.5]);
});

test("deleting the last overdue bill clears the label", () => {
  const u = unit({ payment_history: [bill("November")] });
  assert.equal(deleteBill(u, u, "2026-November", opts).status, "occupied");
  assert.equal(deleteBill(u, u, "2026-June", opts), null);
});

test("rows run from the lease start, newest first, and a typo in the year stays small", () => {
  const now = new Date(2026, 11, 25);
  const u = unit({ payment_history: [bill("November")] });
  assert.deepEqual(billRows(u, now).map((r) => (r.bill ? "bill" : r.missing.month)), ["December", "bill", "October"]);
  assert.ok(billRows(unit({ tenant: { lease_start: "0206-10-01" }, payment_history: [] }), now).length <= 121);
  assert.equal(billableMonths(u, now).suggested.month, "December");
  assert.deepEqual(billableMonths(unit(), now).suggested.year, "2027");
});

test("saving details writes only what was edited", () => {
  const seen = unit();
  const initial = draftOf(seen);
  const cur = { ...unit(), monthly_rent: 9000, tenant: { ...seen.tenant, contact: "0999", emergency: "Ana" } };
  const patch = saveDetails(cur, seen, initial, { ...initial, notes: "Pays by Friday" }, { withTenant: true, today });
  assert.deepEqual(Object.keys(patch), ["tenant"]);
  assert.deepEqual([patch.tenant.contact, patch.tenant.emergency, patch.tenant.notes], ["0999", "Ana", "Pays by Friday"]);
});

test("the manual overdue label only counts while there are no bills", () => {
  const none = unit({ status: "occupied", payment_history: [] });
  const initial = draftOf(none);
  assert.equal(saveDetails(none, none, initial, { ...initial, overdue: true }, { withTenant: true, today }).status, "overdue");
  const u = unit();
  assert.equal(saveDetails(u, u, draftOf(u), { ...draftOf(u), overdue: false }, { withTenant: true, today }).status, undefined);
  // Due on the 31st: December is not late yet, November is
  assert.equal(saveDetails(u, u, draftOf(u), { ...draftOf(u), rent_due_date: "31" }, { withTenant: true, today }).status, "overdue");
});

test("a new tenant starts clean and an old-style move-out is archived with its debt", () => {
  const old = unit({ status: "vacant", tenant: null, last_tenant: { name: "Nena", ended_at: "2026-11-30T03:00:00.000Z" } });
  assert.equal(pastTenancies(old)[0].balance_due, 14000);
  const initial = draftOf(old);
  const patch = saveDetails(old, old, initial, { ...initial, name: "New" }, { withTenant: true, today });
  assert.deepEqual(patch.payment_history, []);
  assert.equal(patch.status, "occupied");
  assert.equal(patch.last_tenant, null);
  assert.deepEqual([patch.past_tenancies[0].tenant.name, patch.past_tenancies[0].balance_due, patch.past_tenancies[0].statements.length], ["Nena", 14000, 3]);
  assert.equal(pastTenancies({ ...old, ...patch }).length, 1);
  assert.throws(() => saveDetails(unit(), old, initial, { ...initial, name: "New" }, { withTenant: true }), /already added a tenant/);
});

test("validation", () => {
  const d = draftOf(unit());
  assert.deepEqual(detailErrors(d, true), {});
  assert.deepEqual(Object.keys(detailErrors({ ...d, lease_end: "2026-01-01", rent_due_date: "40", name: " " }, true)).sort(), ["lease_end", "name", "rent_due_date"]);
  assert.deepEqual(detailErrors({ ...d, name: "" }, false), {});
  assert.equal(moveOutError(todayLocalISO(), {}), null);
  assert.ok(moveOutError("", {}));
  assert.ok(moveOutError("2999-01-01", {}));
  assert.ok(moveOutError("2026-01-01", unit()));
});
