// Run with: node --test src/components/views/tabs/tabs.test.mjs
process.env.TZ = "Asia/Manila";
import test from "node:test";
import assert from "node:assert/strict";
import { billChoices, canBillTenant, findRepairCharge, removeRepairCharge, setRepairCharge, ticketPlace } from "./repairBilling.js";
import { ledgerSummary } from "./staffLedger.js";
import { editBill } from "../../unit/billing.js";
import { statementTotal, unitBalance } from "../../../lib/finance.js";

const today = new Date(2026, 11, 25);
const opts = { today };
const bill = (month, over = {}) => ({
  id: `2026-${month}`, year: 2026, month, rent_amount: 7000, electric_amount: 100.25, water_amount: 0, other_amount: 0, is_paid: true, ...over,
});
const unit = (over = {}) => ({
  id: "u1", unit_label: "101", status: "occupied", monthly_rent: 7000,
  tenant: { name: "Maria", rent_due_date: "31" },
  payment_history: [bill("December", { is_paid: false }), bill("November")], ...over,
});
const repair = (over = {}) => ({ ticketId: "t1", label: "Sink", amount: 1300.5, target: { id: "2026-December" }, ...over });
const apply = (u, patch) => ({ ...u, ...patch });

test("a repair becomes its own line and counts in the balance", () => {
  const u = unit();
  const after = apply(u, setRepairCharge(u, u, repair(), opts));
  assert.deepEqual(after.payment_history[0].charges, [{ id: "repair-t1", ticket_id: "t1", label: "Sink", amount: 1300.5 }]);
  assert.equal(unitBalance(after, today), 8400.75);
  assert.equal(after.payment_history[0].other_amount, 0);
  assert.equal(after.payment_history[1], u.payment_history[1]);
});

test("saving again changes the line instead of adding a second one", () => {
  let u = unit();
  for (const amount of [1300, 1300, 1500]) u = apply(u, setRepairCharge(u, u, repair({ amount }), opts));
  assert.equal(u.payment_history[0].charges.length, 1);
  assert.equal(statementTotal(u.payment_history[0]), 8600.25);
});

test("two repairs on one bill stay apart, and editing the bill keeps them", () => {
  let u = unit();
  u = apply(u, setRepairCharge(u, u, repair(), opts));
  u = apply(u, setRepairCharge(u, u, repair({ ticketId: "t2", amount: 200 }), opts));
  u = apply(u, editBill(u, u, "2026-December", { electric: 0, water: 0, other: 0 }, opts));
  assert.equal(statementTotal(u.payment_history[0]), 8500.5);
  u = apply(u, removeRepairCharge(u, "t1", opts));
  assert.deepEqual(u.payment_history[0].charges.map((c) => c.ticket_id), ["t2"]);
});

test("moving to a month without a bill makes that bill with the rent", () => {
  let u = unit();
  u = apply(u, setRepairCharge(u, u, repair(), opts));
  const target = billChoices(u, today).choices.find((c) => c.month);
  assert.equal(target.id, "2027-January");
  u = apply(u, setRepairCharge(u, u, repair({ target }), opts));
  assert.deepEqual(u.payment_history.find((b) => b.id === "2026-December").charges, []);
  const january = u.payment_history.find((b) => b.id === "2027-January");
  assert.equal(statementTotal(january), 8300.5);
  assert.equal(january.is_paid, false);
  // Saved a second time with the same choice: the bill exists now and is reused
  u = apply(u, setRepairCharge(u, u, repair({ target }), opts));
  assert.equal(u.payment_history.length, 3);
});

test("a paid bill is never changed", () => {
  let u = unit();
  u = apply(u, setRepairCharge(u, u, repair(), opts));
  u.payment_history[0].is_paid = true;
  assert.throws(() => setRepairCharge(u, u, repair({ amount: 9 }), opts), /already paid/);
  assert.equal(setRepairCharge(u, u, repair(), opts), null);
  assert.equal(removeRepairCharge(u, "t1", opts), null);
  assert.throws(() => setRepairCharge(u, u, repair({ ticketId: "t9" }), opts), /already paid/);
});

test("the next tenant can't be billed for an earlier tenant's repair", () => {
  const before = unit();
  const ticket = ticketPlace(before);
  assert.equal(ticket.tenant_name, "Maria");
  assert.equal(canBillTenant(ticket, before), true);
  const withRepair = apply(before, setRepairCharge(before, before, repair(), opts));
  const next = unit({ tenant: { name: "Juan" }, payment_history: [], past_tenancies: [{ tenant: before.tenant, statements: withRepair.payment_history }] });
  assert.equal(canBillTenant(ticket, next), false);
  assert.throws(() => setRepairCharge(next, before, repair(), opts), /moved out/);
  assert.equal(findRepairCharge(next, "t1").movedOut, true);
  assert.equal(removeRepairCharge(next, "t1", opts), null);
  // Filed while empty, or for a shared area
  assert.equal(canBillTenant(ticketPlace(unit({ status: "vacant", tenant: null })), unit()), false);
  assert.equal(canBillTenant(ticketPlace(null), null), false);
});

test("the suggested bill is this month's, or the next one without a bill", () => {
  assert.equal(billChoices(unit(), today).suggested, "2026-December");
  assert.equal(billChoices(unit({ payment_history: [bill("December"), bill("October", { is_paid: false })] }), today).suggested, "2027-January");
  assert.equal(billChoices(unit({ payment_history: [] }), today).suggested, "2026-December");
  assert.equal(billChoices(unit({ status: "vacant" }), today).suggested, "");
});

test("the staff balance comes from open entries, whatever their type", () => {
  const s = ledgerSummary([
    { type: "cash_advance", amount: 1000 }, { type: "material_expense", amount: 150.75 },
    { type: "errand", amount: 0.1 }, { type: "errand_fee", amount: 0.2 }, { type: "cash_advance", amount: 99, is_paid: true },
  ]);
  assert.deepEqual([s.given, s.spent, s.net, s.open.length], [1000, 151.05, 848.95, 4]);
  assert.equal(ledgerSummary([{ type: "errand", amount: 300 }]).net, -300);
});
