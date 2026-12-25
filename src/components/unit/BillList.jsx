"use client";
import { useEffect, useRef, useState } from "react";
import { Pencil, Plus, Trash2, Undo2 } from "lucide-react";
import { updateUnitTx, deleteStoredFile } from "@/hooks/useFirestore";
import { formatPeso, statementTotal, unpaidStatements } from "@/lib/finance";
import { confirmDialog } from "@/components/ui/ConfirmDialog";
import { toast } from "@/components/ui/Toast";
import BillCard from "@/components/unit/BillCard";
import { BillForm, PaymentForm } from "@/components/unit/BillForms";
import { CARD_BUTTON, EmptyNote, SectionTitle, useSave } from "@/components/unit/parts";
import { billRows, billName, monthKey, deleteBill, undoPayment } from "@/components/unit/billing";

const FIRST_ROWS = 6;

// The record no longer points at the file. If removing it fails, only some space is wasted.
const dropReceipt = (ref) => { if (ref) deleteStoredFile(ref).catch((err) => console.warn("Old receipt not removed:", err)); };

/**
 * The current tenant's bills. `form` is the one open form, or null:
 * { type: "new" } | { type: "month" | "edit" | "pay", id }.
 */
export default function BillList({ unit, form, setForm, busy, setBusy }) {
  const [showAll, setShowAll] = useState(false);
  const listRef = useRef(null);
  const { run } = useSave(setBusy, { errorToast: true }); // no form to show an error in
  const overdueIds = new Set(unpaidStatements(unit).filter((s) => s.is_overdue).map((s) => s.id));

  const rows = billRows(unit);
  // An unpaid bill must never hide behind "show more", nor a month with its form open
  const visible = showAll ? rows : rows.filter((r, i) =>
    i < FIRST_ROWS || (r.bill && !r.bill.is_paid) || (form && form.id === (r.bill?.id || monthKey(r.missing))));
  const hiddenCount = rows.length - visible.length;

  // The button that had focus is gone while its form shows
  const lastForm = useRef(null);
  useEffect(() => {
    const closed = lastForm.current;
    lastForm.current = form;
    if (!closed || form) return;
    const target = [...(listRef.current?.querySelectorAll("[data-bill]") || [])].find((el) => el.dataset.bill === (closed.id || "new"));
    target?.focus({ preventScroll: true });
  }, [form]);

  const close = () => setForm(null);

  const remove = async (bill) => {
    const ok = await confirmDialog({
      title: `Delete the ${billName(bill)} bill?`,
      message: `${formatPeso(statementTotal(bill))}${bill.is_paid ? ", already paid. The payment record and its receipt will be deleted too." : ", not paid yet."}${bill.charges?.length ? " The repair charges on it will no longer be billed." : ""} This can't be undone.`,
      confirmLabel: "Delete bill",
      tone: "danger",
    });
    if (!ok) return;
    if (!(await run(() => updateUnitTx(unit.ref || unit, (cur) => deleteBill(cur, unit, bill.id))))) return;
    dropReceipt(bill.screenshot_url);
    toast(`${billName(bill)} bill deleted`);
  };

  const undo = async (bill) => {
    const ok = await confirmDialog({
      title: `Mark ${billName(bill)} as unpaid?`,
      message: `Use this if the payment was recorded by mistake. The payment date${bill.screenshot_url ? " and receipt" : ""} will be removed, and the tenant owes ${formatPeso(statementTotal(bill))} again.`,
      confirmLabel: "Mark as unpaid",
      tone: "danger",
    });
    if (!ok) return;
    if (!(await run(() => updateUnitTx(unit.ref || unit, (cur) => undoPayment(cur, unit, bill.id))))) return;
    dropReceipt(bill.screenshot_url);
    toast(`${billName(bill)} is unpaid again`);
  };

  return (
    <section ref={listRef} aria-label="Monthly bills" className="border-t border-zinc-100 pt-3">
      <SectionTitle
        action={form?.type !== "new" && (
          <button type="button" data-bill="new" className={CARD_BUTTON.text} disabled={busy} onClick={() => setForm({ type: "new" })}>
            <Plus size={16} aria-hidden="true" /> New bill
          </button>
        )}
      >
        Monthly bills
      </SectionTitle>

      <div className="mt-2 space-y-2.5">
        {form?.type === "new" && <BillForm unit={unit} setBusy={setBusy} onClose={close} />}
        {rows.length === 0 && form?.type !== "new" && (
          <EmptyNote>No bills yet. Tap <strong>New bill</strong> to make the first one.</EmptyNote>
        )}

        {visible.map(({ bill, missing }) => {
          if (missing) {
            const id = monthKey(missing);
            if (form?.type === "month" && form.id === id) {
              return <BillForm key={id} unit={unit} month={missing} setBusy={setBusy} onClose={close} />;
            }
            return (
              <div key={id} className="flex items-center justify-between gap-3 rounded-xl border border-dashed border-zinc-300 bg-zinc-50 py-2 pl-4 pr-3">
                <div className="min-w-0">
                  <div className="text-[14px] font-semibold text-zinc-800">{billName(missing)}</div>
                  <div className="text-[13px] text-zinc-600">Not billed yet</div>
                </div>
                <button type="button" data-bill={id} className={CARD_BUTTON.plain} disabled={busy} aria-label={`Create bill for ${billName(missing)}`} onClick={() => setForm({ type: "month", id })}>
                  Create bill
                </button>
              </div>
            );
          }
          if (form?.id === bill.id && form.type === "edit") return <BillForm key={bill.id} unit={unit} bill={bill} setBusy={setBusy} onClose={close} />;
          const paying = form?.id === bill.id && form.type === "pay" && !bill.is_paid;
          return (
            <div key={bill.id} className="space-y-2">
              <BillCard
                bill={bill}
                billId={bill.id}
                isOverdue={overdueIds.has(bill.id)}
                payButton={!bill.is_paid && !paying && (
                  <button type="button" className={CARD_BUTTON.pay} disabled={busy} aria-label={`Mark ${billName(bill)} as paid`} onClick={() => setForm({ type: "pay", id: bill.id })}>
                    Mark paid
                  </button>
                )}
                actions={!paying && (
                  <>
                    <button type="button" className={CARD_BUTTON.text} disabled={busy} onClick={() => setForm({ type: "edit", id: bill.id })}>
                      <Pencil size={14} aria-hidden="true" /> Edit bill
                    </button>
                    {bill.is_paid && (
                      <button type="button" className={CARD_BUTTON.text} disabled={busy} onClick={() => undo(bill)}>
                        <Undo2 size={14} aria-hidden="true" /> Mark unpaid
                      </button>
                    )}
                    <button type="button" className={CARD_BUTTON.danger} disabled={busy} onClick={() => remove(bill)}>
                      <Trash2 size={14} aria-hidden="true" /> Delete bill
                    </button>
                  </>
                )}
              />
              {paying && <PaymentForm unit={unit} bill={bill} setBusy={setBusy} onClose={close} />}
            </div>
          );
        })}

        {(hiddenCount > 0 || showAll) && (
          <button type="button" className={`${CARD_BUTTON.text} w-full`} onClick={() => setShowAll((v) => !v)}>
            {showAll ? "Show recent months only" : `Show ${hiddenCount} earlier ${hiddenCount === 1 ? "month" : "months"}`}
          </button>
        )}
      </div>
    </section>
  );
}
