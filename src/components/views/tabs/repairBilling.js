// Repairs charged to a tenant sit on one of the unit's bills as a line of their own:
//   statement.charges = [{ id, ticket_id, label, amount }]
// ticket_id ties the line to its ticket, so saving the same ticket again changes that line
// and can never charge the tenant twice. Pure functions: they run inside updateUnitTx.
//
// `cur` is the unit as stored right now, `seen` the unit the person had on screen.
import { isVacant, monthIndex, unitStanding, unpaidStatements, fromCentavos, toCentavos } from "../../../lib/finance.js";
import { billName, billableMonths, createBill, monthKey } from "../../unit/billing.js";

const refuse = (message) => Object.assign(new Error(message), { code: "conflict" });
const listOf = (value) => (Array.isArray(value) ? value.filter(Boolean) : []);
const isLineOf = (ticketId) => (charge) => charge?.ticket_id === ticketId;

/* ── Which tenant a ticket belongs to ──────────────────────────────────── */

export const hasTenant = (unit) => !isVacant(unit) && !!unit.tenant?.name;

// Every move-out adds one past tenancy, so the count tells one tenant's stay from the next
const stayOf = (unit) => (hasTenant(unit) ? listOf(unit.past_tenancies).length : -1);

/** Stored on a new ticket, so it still says who lived there after they move out. */
export const ticketPlace = (unit) => ({
  unit_label: unit ? unit.unit_label || "" : "Common Area",
  tenant_name: hasTenant(unit) ? unit.tenant.name : "",
  tenancy_no: stayOf(unit),
});

/** Whether the tenant this ticket was filed under still lives there, so billing them makes sense. */
export function canBillTenant(ticket, unit) {
  if (!hasTenant(unit)) return false;
  // Tickets from before tenancy_no existed: nothing says it was someone else
  return ticket?.tenancy_no === undefined || ticket.tenancy_no === stayOf(unit);
}

/* ── Reading ───────────────────────────────────────────────────────────── */

/** The bill this repair is on, or null. `movedOut` is set when that tenant has left since. */
export function findRepairCharge(unit, ticketId) {
  if (!ticketId) return null;
  const search = (statements, movedOut) => {
    for (const bill of listOf(statements)) {
      const charge = listOf(bill.charges).find(isLineOf(ticketId));
      if (charge) return { bill, charge, movedOut };
    }
    return null;
  };
  const past = listOf(unit?.past_tenancies);
  return search(unit?.payment_history, false)
    || past.reduce((found, t) => found || search(t.statements, true), null);
}

/** Bills a repair can go on: every unpaid one, and the next month that has no bill yet. */
export function billChoices(unit, today = new Date()) {
  if (!hasTenant(unit)) return { choices: [], suggested: "" };
  const unpaid = unpaidStatements(unit, today).reverse();
  const { suggested: free } = billableMonths(unit, today);
  const choices = unpaid.map((bill) => ({ id: bill.id, name: billName(bill), label: `${billName(bill)} bill` }));
  if (free) choices.push({ id: monthKey(free), name: billName(free), label: `${billName(free)}, new bill`, month: { year: free.year, month: free.month } });
  // An older bill is a poor default: the repair would count as overdue from the first day
  const current = unpaid.find((b) => Number(b.year) === today.getFullYear() && monthIndex(b.month) === today.getMonth());
  const suggested = current?.id || (free && monthKey(free)) || choices[0]?.id || "";
  return { choices, suggested };
}

/* ── Changing ──────────────────────────────────────────────────────────── */

// The stored label follows the bills, as in unit/billing.js
const patchFor = (cur, history, today) => ({
  payment_history: history,
  status: unitStanding({ ...cur, payment_history: history }, today) === "overdue" ? "overdue" : "occupied",
});

const withoutLine = (bill, ticketId) => ({ ...bill, charges: listOf(bill.charges).filter((c) => c.ticket_id !== ticketId) });

/**
 * Puts the repair on the chosen bill, or moves or changes it when it is on one already.
 * `target` is one of billChoices().choices.
 */
export function setRepairCharge(cur, seen, { ticketId, label, amount, target }, { today, now } = {}) {
  if (stayOf(cur) !== stayOf(seen) || !hasTenant(cur)) {
    throw refuse("This tenant was moved out on another device, so the repair wasn't billed.");
  }
  const centavos = toCentavos(amount);
  if (centavos <= 0) return removeRepairCharge(cur, ticketId, { today });

  const existing = findRepairCharge(cur, ticketId);
  if (existing?.bill.is_paid) {
    if (existing.bill.id === target.id && toCentavos(existing.charge.amount) === centavos) return null;
    throw refuse(`This repair is on the ${billName(existing.bill)} bill, which is already paid, so its cost can't change.`);
  }

  let history = listOf(cur.payment_history);
  if (!history.some((b) => b.id === target.id)) {
    if (!target.month) throw refuse("That bill was deleted on another device. Please choose another one.");
    history = createBill(cur, seen, { ...target.month, rent: cur.monthly_rent }, { today, now }).payment_history;
  }
  const bill = history.find((b) => b.id === target.id);
  if (bill.is_paid) throw refuse(`The ${billName(bill)} bill was already paid. Please choose another one.`);

  const line = { id: `repair-${ticketId}`, ticket_id: ticketId, label, amount: fromCentavos(centavos) };
  return patchFor(cur, history.map((b) => {
    if (b !== bill) return listOf(b.charges).some(isLineOf(ticketId)) ? withoutLine(b, ticketId) : b;
    const charges = listOf(b.charges);
    return {
      ...b,
      charges: charges.some(isLineOf(ticketId)) ? charges.map((c) => (c.ticket_id === ticketId ? line : c)) : [...charges, line],
    };
  }), today);
}

/** Takes the repair off an unpaid bill. A paid bill stays as it was paid. */
export function removeRepairCharge(cur, ticketId, { today } = {}) {
  const found = findRepairCharge(cur, ticketId);
  if (!found || found.movedOut || found.bill.is_paid) return null;
  return patchFor(cur, listOf(cur.payment_history).map((b) => (b.id === found.bill.id ? withoutLine(b, ticketId) : b)), today);
}
