// What a staff member and the owner owe each other, worked out from the entries themselves.
// The petty_cash_balance on the staff record is only a copy: older versions let it drift.
import { sumPesos } from "../../../lib/finance.js";

export const isAdvance = (entry) => entry?.type === "cash_advance";

/** `net` above zero is cash the staff member still holds, below zero what you owe them. */
export function ledgerSummary(entries) {
  const open = (entries || []).filter((e) => e && !e.is_paid);
  const given = sumPesos(open.filter(isAdvance).map((e) => e.amount));
  // Everything that isn't an advance is money spent, including types from older records
  const spent = sumPesos(open.filter((e) => !isAdvance(e)).map((e) => e.amount));
  return { open, given, spent, net: sumPesos([given, -spent]) };
}
