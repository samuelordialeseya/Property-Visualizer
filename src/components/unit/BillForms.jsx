"use client";
import { useEffect, useRef, useState } from "react";
import { updateUnitTx, uploadFile } from "@/hooks/useFirestore";
import { statementTotal, formatPeso, todayLocalISO, sumPesos } from "@/lib/finance";
import { BUTTON } from "@/components/ui/buttonStyles";
import { toast } from "@/components/ui/Toast";
import { FormField, MoneyField, PhotoInput, UploadProgress, FormError, useSave, LABEL } from "@/components/unit/parts";
import { PAYMENT_METHODS, billName, billableMonths, monthKey, createBill, editBill, payBill } from "@/components/unit/billing";

// Both forms open inside the card of their month. They mount fresh every time, so nothing typed
// or picked for one month or tenant can carry over to another.
function InlineForm({ title, tone, onSubmit, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const form = ref.current;
    form.scrollIntoView({ block: "nearest" });
    (form.querySelector("[data-first-field]") || form).focus({ preventScroll: true });
  }, []);

  return (
    <form
      ref={ref}
      tabIndex={-1}
      aria-label={title}
      onSubmit={(e) => { e.preventDefault(); onSubmit(); }}
      className={`space-y-3 rounded-2xl border p-4 outline-none ${tone === "pay" ? "border-green-300 bg-green-50" : "border-[#c3d7e9] bg-[#f0f5fa]"}`}
    >
      <h4 className="text-[14px] font-bold text-zinc-900 font-['Sora']">{title}</h4>
      {children}
    </form>
  );
}

/**
 * New bill or edit bill. `bill` is the bill being edited, `month` the { year, month } to bill;
 * with neither, the month can be chosen.
 */
export function BillForm({ unit, bill, month, setBusy, onClose }) {
  const { months, suggested } = billableMonths(unit);
  const [chosen, setChosen] = useState(suggested ? monthKey(suggested) : "");
  const amount = (value) => (value ? String(value) : "");
  const [electric, setElectric] = useState(amount(bill?.electric_amount));
  const [water, setWater] = useState(amount(bill?.water_amount));
  const [other, setOther] = useState(amount(bill?.other_amount));
  const [notes, setNotes] = useState(bill?.notes || "");
  const { saving, error, run, setError } = useSave(setBusy);

  const target = bill || month || months.find((m) => monthKey(m) === chosen) || suggested;
  const rent = bill ? bill.rent_amount : unit.monthly_rent;
  const repairs = sumPesos((Array.isArray(bill?.charges) ? bill.charges : []).map((c) => c?.amount));
  const total = sumPesos([rent, electric, water, other, repairs]);

  const save = async () => {
    if (total <= 0) {
      setError(bill ? "The bill would be ₱0. Delete it instead if it isn't needed." : "Add at least one amount. This unit has no rent set.");
      return;
    }
    const values = { electric, water, other, notes };
    const saved = await run(() =>
      updateUnitTx(unit.ref || unit, (cur) =>
        bill
          ? editBill(cur, unit, bill.id, values)
          : createBill(cur, unit, { year: target.year, month: target.month, rent, ...values })
      )
    );
    if (!saved) return;
    toast(`${billName(target)} bill saved for ${unit.unit_label || "this unit"}`);
    onClose();
  };

  return (
    <InlineForm title={bill ? `Edit bill: ${billName(bill)}` : month ? `New bill: ${billName(month)}` : "New bill"} onSubmit={save}>
      {!bill && !month && (
        <FormField as="select" id="bill-month-select" label="Month" value={chosen} onChange={(e) => setChosen(e.target.value)} disabled={saving} data-first-field="">
          {months.map((m) => <option key={monthKey(m)} value={monthKey(m)}>{billName(m)}</option>)}
        </FormField>
      )}
      <div className="grid grid-cols-2 gap-3">
        <div className="min-w-0">
          <div className={LABEL}>Rent</div>
          <div className="flex min-h-[42px] items-center rounded-xl bg-zinc-200/60 px-3 text-[14px] font-semibold text-zinc-800 tabular-nums">{formatPeso(rent)}</div>
        </div>
        <MoneyField id="bill-electric-input" label="Electric" value={electric} onChange={(e) => setElectric(e.target.value)} disabled={saving} data-first-field={bill || month ? "" : undefined} />
        <MoneyField id="bill-water-input" label="Water" value={water} onChange={(e) => setWater(e.target.value)} disabled={saving} />
        <MoneyField id="bill-other-input" label="Other" value={other} onChange={(e) => setOther(e.target.value)} disabled={saving} />
      </div>
      {repairs > 0 && <p className="text-[12px] text-zinc-700">Includes {formatPeso(repairs)} in repair charges.</p>}
      <FormField id="bill-notes-input" label="Notes (optional)" type="text" value={notes} onChange={(e) => setNotes(e.target.value)} disabled={saving} placeholder="What the other amount is for" />
      <FormError>{error}</FormError>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#c3d7e9] pt-3">
        <div className="text-[15px] font-bold text-[#0b3860] font-['Sora'] tabular-nums" aria-live="polite">Total {formatPeso(total)}</div>
        <div className="flex gap-2">
          <button type="button" onClick={onClose} disabled={saving} className={BUTTON.secondary}>Cancel</button>
          <button type="submit" disabled={saving} className={BUTTON.primary}>{saving ? "Saving…" : "Save bill"}</button>
        </div>
      </div>
    </InlineForm>
  );
}

export function PaymentForm({ unit, bill, setBusy, onClose }) {
  const usual = unit.tenant?.payment_method;
  const [method, setMethod] = useState(usual || "Cash");
  const [datePaid, setDatePaid] = useState(() => todayLocalISO());
  const [receipt, setReceipt] = useState(null);
  const { saving, progress, error, run, setError } = useSave(setBusy);
  // Kept for a second try, so a receipt that already went up is not sent again
  const uploaded = useRef(null);
  const total = statementTotal(bill);

  const save = async () => {
    if (!datePaid || datePaid > todayLocalISO()) {
      setError(datePaid ? "The payment date can't be in the future." : "Choose the date it was paid.");
      return;
    }
    const saved = await run(async (setProgress) => {
      if (receipt && uploaded.current?.file !== receipt.file) {
        setProgress(0);
        const ref = await uploadFile(
          `buildings/${unit.buildingId}/units/${unit.id}/payments/${bill.id}_${Date.now()}`,
          receipt.file,
          { buildingId: unit.buildingId, onProgress: setProgress }
        );
        uploaded.current = { file: receipt.file, ref };
      }
      await updateUnitTx(unit.ref || unit, (cur) =>
        payBill(cur, unit, bill.id, { datePaid, method, receipt: receipt ? uploaded.current.ref : "", expectedTotal: total })
      );
    });
    if (!saved) return;
    toast(`${formatPeso(total)} recorded for ${billName(bill)}, ${unit.unit_label || "this unit"}`);
    onClose();
  };

  return (
    <InlineForm title={`Record payment: ${billName(bill)}, ${formatPeso(total)}`} tone="pay" onSubmit={save}>
      <div className="grid grid-cols-2 gap-3">
        <FormField id="pay-date-input" label="Date paid" type="date" required max={todayLocalISO()} value={datePaid} onChange={(e) => setDatePaid(e.target.value)} disabled={saving} />
        <FormField as="select" id="pay-method-select" label="Paid with" value={method} onChange={(e) => setMethod(e.target.value)} disabled={saving}>
          {/* Keeps a method that was saved before this list existed */}
          {[...new Set([...PAYMENT_METHODS, method])].map((m) => <option key={m}>{m}</option>)}
        </FormField>
      </div>
      <PhotoInput id="pay-file-input" label="Receipt photo (optional)" value={receipt} onChange={setReceipt} disabled={saving} />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {receipt && <img src={receipt.url} alt="Chosen receipt" onLoad={(e) => e.currentTarget.closest("form")?.scrollIntoView({ block: "nearest" })} className="h-28 w-full rounded-xl border border-green-200 bg-white object-contain" />}
      <UploadProgress progress={progress} label="Uploading receipt…" />
      <FormError>{error}</FormError>
      <div className="flex justify-end gap-2 border-t border-green-200 pt-3">
        <button type="button" onClick={onClose} disabled={saving} className={BUTTON.secondary}>Cancel</button>
        <button type="submit" disabled={saving} className={`${BUTTON.primary} !bg-green-700 hover:!bg-green-800`}>{saving ? "Saving…" : "Confirm payment"}</button>
      </div>
    </InlineForm>
  );
}
