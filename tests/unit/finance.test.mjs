// Run with: node --test tests/unit/finance.test.mjs
process.env.TZ = "Asia/Manila"; // before any Date is used, whatever the machine is set to
import test from "node:test";
import assert from "node:assert/strict";
import {
  statementTotal, unpaidStatements, unitBalance, overdueBalance, unitStanding, rentRoll,
  collectionSummary, parseLocalDate, todayLocalISO, formatPeso, toCentavos, sumPesos,
  statementDueDate, leaseDaysLeft, monthIndex,
} from "../../src/lib/finance.js";

const bill = (year, month, over = {}) => ({
  id: `${year}-${month}`, year, month, rent_amount: 7000, electric_amount: 0, water_amount: 0, other_amount: 0, is_paid: false, ...over,
});
const unit = (over = {}) => ({
  id: "u1", status: "occupied", monthly_rent: 7000, element_type: "unit",
  tenant: { name: "Maria", rent_due_date: "5", lease_start: "2026-02-01", lease_end: "2027-01-31" },
  payment_history: [], ...over,
});

test("the tests really run on Manila time", () => {
  assert.equal(new Date("2026-12-28T00:00:00Z").getHours(), 8);
});

test("centavos add up exactly", () => {
  assert.equal(sumPesos([0.1, 0.2]), 0.3);
  assert.equal(sumPesos([1234.56, 220.1, 0.34]), 1455);
  assert.equal(sumPesos(Array(100).fill(0.01)), 1);
  assert.equal(toCentavos(1.005), 101);
  assert.equal(toCentavos(-12.5), -1250);
  assert.equal(statementTotal({ rent_amount: 7000, electric_amount: 1234.56, water_amount: "150.75", other_amount: "" }), 8385.31);
});

test("missing, blank and broken amounts count as zero", () => {
  assert.equal(statementTotal(null), 0);
  assert.equal(statementTotal({}), 0);
  assert.equal(statementTotal({ rent_amount: "abc", electric_amount: NaN, water_amount: null, other_amount: undefined }), 0);
  assert.equal(toCentavos("₱1,234.56"), 123456);
  assert.equal(toCentavos(Infinity), 0);
  assert.equal(sumPesos(undefined), 0);
});

test("linked charges are part of the bill", () => {
  assert.equal(statementTotal({ rent_amount: 7000, charges: [{ label: "Faucet", amount: 350.5 }, null, { amount: 49.5 }] }), 7400);
});

test("formatPeso", () => {
  assert.equal(formatPeso(15000), "₱15,000");
  assert.equal(formatPeso(1234.5), "₱1,234.50");
  assert.equal(formatPeso(-300), "-₱300");
  assert.equal(formatPeso(-0.001), "₱0");
  assert.equal(formatPeso(null), "₱0");
  assert.equal(formatPeso(1234567.89), "₱1,234,567.89");
});

test("today is the local date before 8 AM in Manila", () => {
  const earlyMorning = new Date("2026-12-28T07:15:00+08:00");
  assert.equal(earlyMorning.toISOString().slice(0, 10), "2026-12-27"); // the old bug
  assert.equal(todayLocalISO(earlyMorning), "2026-12-28");
  assert.equal(todayLocalISO(new Date("2027-01-01T06:30:00+08:00")), "2027-01-01");
  assert.match(todayLocalISO(), /^\d{4}-\d{2}-\d{2}$/);
});

test("parseLocalDate keeps the calendar day", () => {
  const d = parseLocalDate("2026-12-05");
  assert.deepEqual([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours()], [2026, 11, 5, 0]);
  assert.equal(todayLocalISO(parseLocalDate("2026-12-31T23:30:00.000Z")), "2027-01-01"); // already the 1st in Manila
  assert.equal(todayLocalISO(parseLocalDate({ toDate: () => new Date(2026, 4, 3, 15) })), "2026-05-03");
  for (const bad of ["", null, undefined, "soon", "2026-02-31", new Date(NaN), 5]) assert.equal(parseLocalDate(bad), null);
});

test("due date uses the tenant's due day, within the month", () => {
  const due = (day, y, m) => todayLocalISO(statementDueDate(bill(y, m), unit({ tenant: { rent_due_date: day } })));
  assert.equal(due("5", 2026, "December"), "2026-12-05");
  assert.equal(due("31", 2027, "February"), "2027-02-28");
  assert.equal(due("31", 2028, "February"), "2028-02-29");
  assert.equal(due(undefined, 2026, "June"), "2026-06-01");
  assert.equal(due("0", 2026, "June"), "2026-06-01");
  assert.equal(statementDueDate(bill(2026, "Smarch"), unit()), null);
  assert.equal(monthIndex("dec"), 11);
  assert.equal(monthIndex(12), -1);
});

test("a bill becomes overdue the day after its due day", () => {
  const u = unit({ payment_history: [bill(2026, "December")] });
  assert.equal(unitStanding(u, "2026-12-04"), "due");
  assert.equal(unitStanding(u, "2026-12-05"), "due");
  assert.equal(unitStanding(u, "2026-12-06"), "overdue");
  assert.equal(unitStanding(u, new Date("2026-12-06T00:30:00+08:00")), "overdue");
  assert.equal(overdueBalance(u, "2026-12-05"), 0);
  assert.equal(unitBalance(u, "2026-12-05"), 7000);
});

test("paying one of several unpaid months leaves the tenant overdue", () => {
  const history = [bill(2026, "December", { electric_amount: 850.25 }), bill(2026, "November"), bill(2026, "October", { is_paid: true })];
  const u = unit({ status: "overdue", payment_history: history });
  assert.deepEqual(unpaidStatements(u, "2026-12-25").map((s) => s.month), ["November", "December"]); // oldest first
  assert.equal(unitBalance(u, "2026-12-25"), 14850.25);

  const novemberPaid = unit({ payment_history: history.map((s) => (s.month === "November" ? { ...s, is_paid: true } : s)) });
  assert.equal(unitStanding(novemberPaid, "2026-12-25"), "overdue");
  assert.equal(unitBalance(novemberPaid, "2026-12-25"), 7850.25);

  const allPaid = unit({ status: "overdue", payment_history: history.map((s) => ({ ...s, is_paid: true })) });
  assert.equal(unitStanding(allPaid, "2026-12-25"), "paid"); // a stale manual label does not outrank the bills
  assert.equal(unitBalance(allPaid, "2026-12-25"), 0);
});

test("unpaidStatements does not change the stored bills", () => {
  const u = unit({ payment_history: [bill(2026, "December"), bill(2026, "November")] });
  const before = JSON.stringify(u);
  const [first] = unpaidStatements(u, "2026-12-25");
  assert.deepEqual([first.total, first.due_date, first.is_overdue], [7000, "2026-11-05", true]);
  assert.equal(JSON.stringify(u), before);
});

test("year rollover, with years stored as text or numbers", () => {
  const u = unit({ payment_history: [bill("2027", "January"), bill(2026, "December")] });
  assert.deepEqual(unpaidStatements(u, "2027-01-03").map((s) => s.is_overdue), [true, false]);
  assert.equal(overdueBalance(u, "2027-01-03"), 7000);
  assert.equal(overdueBalance(u, "2027-01-06"), 14000);
  assert.equal(collectionSummary([u], 2027, "January").billCount, 1);
  assert.equal(collectionSummary([u], 2026, 11).billCount, 1);
  assert.equal(collectionSummary([u], 2026, 0).billCount, 0);
});

test("months never billed are not owed and not overdue", () => {
  const u = unit({ payment_history: [bill(2026, "October", { is_paid: true })] });
  assert.equal(unitStanding(u, "2026-12-25"), "paid");
  assert.equal(unitBalance(u, "2026-12-25"), 0);
  assert.equal(unitStanding(unit({ payment_history: undefined }), "2026-12-25"), "paid");
  const placeholder = { id: "missing-2026-December", year: "2026", month: "December", is_missing: true, rent_amount: 7000 };
  assert.equal(unitBalance(unit({ payment_history: [placeholder] }), "2026-12-25"), 0);
});

test("an empty bill is not a debt", () => {
  assert.equal(unitStanding(unit({ payment_history: [bill(2026, "October", { rent_amount: 0 })] }), "2026-12-25"), "paid");
});

test("manual overdue counts when no bills exist", () => {
  const u = unit({ status: "overdue" });
  assert.equal(unitStanding(u, "2026-12-25"), "overdue");
  assert.equal(unitBalance(u, "2026-12-25"), 0); // no bill, so there is no amount to claim
});

test("vacant units owe nothing, whatever is left on the record", () => {
  const u = unit({ status: "vacant", tenant: null, payment_history: [bill(2026, "October")] });
  assert.equal(unitStanding(u, "2026-12-25"), "vacant");
  assert.equal(unitBalance(u, "2026-12-25"), 0);
  assert.equal(unitStanding({}, "2026-12-25"), "vacant");
  assert.equal(unitStanding(null), "vacant");
  assert.deepEqual(unpaidStatements(undefined), []);
});

test("lease end", () => {
  const ending = (lease_end, over) => unit({ tenant: { lease_end }, ...over });
  assert.equal(leaseDaysLeft(ending("2026-12-31"), "2026-12-25"), 6);
  assert.equal(leaseDaysLeft(ending("2026-12-25"), "2026-12-25"), 0); // the last day is not expired
  assert.equal(leaseDaysLeft(ending("2026-12-25"), new Date("2026-12-25T06:00:00+08:00")), 0);
  assert.equal(leaseDaysLeft(ending("2026-11-30"), "2026-12-25"), -25);
  assert.equal(leaseDaysLeft(ending("2027-01-31"), "2026-12-31"), 31);
  assert.equal(leaseDaysLeft(ending(""), "2026-12-25"), null);
  assert.equal(leaseDaysLeft(ending("2026-12-31", { status: "vacant" }), "2026-12-25"), null);
});

test("rent roll leaves vacant units and hallways out, and keeps overdue tenants in", () => {
  const roll = rentRoll([
    unit({ monthly_rent: 7000.5 }),
    unit({ status: "overdue", monthly_rent: "6500.25" }),
    unit({ status: "vacant", tenant: null, monthly_rent: 8000 }),
    unit({ element_type: "hallway", monthly_rent: 999 }),
  ]);
  assert.deepEqual(roll, { total: 13500.75, vacantRent: 8000, unitCount: 3, occupiedCount: 2, vacantCount: 1, occupancyPct: 67 });
  assert.equal(rentRoll([]).occupancyPct, 0);
  assert.equal(rentRoll(undefined).total, 0);
});

test("collection summary counts real payments, not statuses", () => {
  const units = [
    unit({ payment_history: [bill(2026, "December", { is_paid: true, electric_amount: 100.1 })] }),
    unit({ payment_history: [bill(2026, "December", { electric_amount: 899.9 }), bill(2026, "November")] }),
    unit(), // occupied but not billed
    unit({ status: "vacant", tenant: null, past_tenancies: [{ statements: [bill(2026, "December", { is_paid: true })] }] }),
    unit({ status: "vacant", tenant: null }),
  ];
  assert.deepEqual(collectionSummary(units, 2026, "December"), {
    billed: 22000, collected: 14100.1, outstanding: 7899.9, rate: 64, billCount: 3, paidCount: 2, notBilledCount: 1,
  });
});

test("nothing billed is not 0% collected", () => {
  assert.equal(collectionSummary([unit()], 2026, "December").rate, null);
  assert.equal(collectionSummary([], 2026, "December").rate, null);
  assert.equal(collectionSummary(undefined, 2026, 11).billed, 0);
});
