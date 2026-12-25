"use client";
import { useState } from "react";
import Dialog from "@/components/ui/Dialog";
import { BUTTON } from "@/components/ui/buttonStyles";
import { toast } from "@/components/ui/Toast";
import { endTenancy, updateUnitTx } from "@/hooks/useFirestore";
import { unpaidStatements, unitBalance, formatPeso, todayLocalISO } from "@/lib/finance";
import { FormField, FormError, useSave } from "@/components/unit/parts";
import { billName, billRows, moveOutError, markVacant } from "@/components/unit/billing";

export default function MoveOutDialog({ unit: liveUnit, onClose }) {
  // The live unit turns vacant a moment before the save reports back
  const [submitted, setSubmitted] = useState(null);
  const unit = submitted || liveUnit;
  const [date, setDate] = useState(() => todayLocalISO());
  const [notes, setNotes] = useState("");
  const [dateError, setDateError] = useState(null);
  const { saving, error, run } = useSave();

  const name = unit.tenant?.name || "This tenant";
  const label = unit.unit_label || "this unit";
  const unpaid = unpaidStatements(unit);
  const balance = unitBalance(unit);
  const billCount = (unit.payment_history || []).length;
  // Someone who bills every month most likely forgot the last one. Never billed means they don't use bills.
  const [newest] = billRows(unit);
  const unbilledMonth = billCount > 0 && newest?.missing ? billName(newest.missing) : null;
  const nothingToArchive = !unit.tenant && billCount === 0;

  const send = async (work, message) => {
    setSubmitted(unit);
    if (await run(work)) {
      toast(message, { duration: 7000 });
      onClose();
    } else {
      setSubmitted(null);
    }
  };

  const submit = async () => {
    if (nothingToArchive) {
      await send(() => updateUnitTx(unit.ref || unit, markVacant), `${label} is now vacant`);
      return;
    }
    const problem = moveOutError(date, unit);
    setDateError(problem);
    if (problem) {
      document.getElementById("move-out-date")?.focus();
      return;
    }
    await send(
      () => endTenancy(unit.ref || unit, { moveOutDate: date, notes }),
      balance > 0 ? `${name} moved out. ${formatPeso(balance)} is still owed, see Past tenants.` : `${name} moved out. ${label} is now vacant.`
    );
  };

  return (
    <Dialog
      open
      size="sm"
      title={nothingToArchive ? `Mark ${label} as vacant?` : `Move out ${name}`}
      description={nothingToArchive ? undefined : label}
      onClose={onClose}
      onSubmit={submit}
      busy={saving}
      footer={
        <>
          <button type="button" className={BUTTON.secondary} disabled={saving} onClick={onClose}>Cancel</button>
          <button type="submit" className={BUTTON.danger} disabled={saving}>{saving ? "Saving…" : nothingToArchive ? "Mark as vacant" : "Move out"}</button>
        </>
      }
    >
      <div className="space-y-4">
        {nothingToArchive ? (
          <p className="text-[14px] leading-relaxed text-zinc-700">It has no tenant details and no bills, so there is nothing to keep.</p>
        ) : (
          <>
            {balance > 0 ? (
              <div className="rounded-xl border border-[#e05c5c]/60 bg-[#fee2e2]/50 p-4">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-[14px] font-semibold text-[#991b1b]">Still owes</span>
                  <span className="text-[20px] font-bold text-[#991b1b] font-['Sora'] tabular-nums">{formatPeso(balance)}</span>
                </div>
                <ul className="mt-2 space-y-1 text-[13px] text-zinc-800">
                  {unpaid.map((s) => (
                    <li key={s.id} className="flex justify-between gap-3">
                      <span>{billName(s)}{s.is_overdue ? " (overdue)" : ""}</span>
                      <span className="font-semibold tabular-nums">{formatPeso(s.total)}</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-3 text-[13px] leading-snug text-zinc-700">Did they pay already? Cancel and mark the bill as paid first. After move-out these bills can only be viewed.</p>
              </div>
            ) : (
              <p className="rounded-xl bg-zinc-50 px-4 py-3 text-[14px] text-zinc-700">{billCount > 0 ? "All bills are paid." : "There are no bills on record for this tenant."}</p>
            )}
            {unbilledMonth && (
              <p className="rounded-xl bg-[#fef3c7]/60 px-4 py-3 text-[13px] leading-snug text-[#92400e]">{unbilledMonth} has no bill yet. If they still owe for it, cancel and make that bill first.</p>
            )}
            <FormField id="move-out-date" label="Move-out date" type="date" max={todayLocalISO()} value={date} error={dateError} disabled={saving} onChange={(e) => { setDate(e.target.value); setDateError(null); }} />
            <FormField as="textarea" id="move-out-notes" label="Notes (optional)" rows="2" value={notes} disabled={saving} onChange={(e) => setNotes(e.target.value)} placeholder="Deposit returned, keys, condition of the room" />
            <p className="text-[13px] leading-relaxed text-zinc-600">
              {label} becomes vacant. Tenant details, bills and receipts move to Past tenants, and the next tenant starts with no bills.
            </p>
          </>
        )}
        <FormError>{error}</FormError>
      </div>
    </Dialog>
  );
}
