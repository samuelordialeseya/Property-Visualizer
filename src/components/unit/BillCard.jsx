"use client";
import { useId, useState } from "react";
import { ChevronDown } from "lucide-react";
import StoredImage, { openStoredFile } from "@/components/ui/StoredImage";
import { statementTotal, formatPeso, toCentavos } from "@/lib/finance";
import { Fact } from "@/components/unit/parts";
import { billName, formatDay } from "@/components/unit/billing";

/** What a bill is made of. Repairs billed to the tenant are separate lines in `charges`. */
function BillLines({ bill }) {
  const lines = [
    ["Rent", bill.rent_amount],
    ["Electric", bill.electric_amount],
    ["Water", bill.water_amount],
    ["Other", bill.other_amount],
    ...(Array.isArray(bill.charges) ? bill.charges : []).map((c) => [c?.label || "Repair", c?.amount]),
  ].filter(([, amount]) => toCentavos(amount) !== 0);
  return (
    <dl className="space-y-1.5 rounded-xl bg-zinc-50 p-3 text-[13px]">
      {lines.map(([label, amount], i) => (
        <div key={i} className="flex justify-between gap-3">
          <dt className="min-w-0 break-words text-zinc-600">{label}</dt>
          <dd className="shrink-0 font-semibold text-zinc-800 tabular-nums">{formatPeso(amount)}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * One month's bill. `actions` show when it is open, `payButton` always; past tenancies pass
 * neither. `billId` lets the panel put focus back here after a form closes.
 */
export default function BillCard({ bill, isOverdue, payButton, actions, billId }) {
  const [open, setOpen] = useState(false);
  const detailsId = useId();
  const paid = !!bill.is_paid;

  return (
    <div className={`overflow-hidden rounded-xl border bg-white ${paid ? "border-zinc-200" : isOverdue ? "border-[#e05c5c]/60" : "border-[#d98a53]/60"}`}>
      <div className={`flex items-center gap-2 pr-3 ${paid ? "" : isOverdue ? "bg-[#fee2e2]/50" : "bg-[#fef3c7]/50"}`}>
        <button
          type="button"
          data-bill={billId}
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls={detailsId}
          className="flex min-w-0 flex-1 items-center gap-2 py-3 pl-3 text-left cursor-pointer rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#2270b8]"
        >
          <ChevronDown size={16} aria-hidden="true" className={`shrink-0 text-zinc-500 transition-transform duration-150 ${open ? "rotate-180" : ""}`} />
          <span className="min-w-0">
            <span className="block text-[14px] font-semibold text-zinc-900">{billName(bill)}</span>
            <span className="block text-[13px] text-zinc-700 tabular-nums">
              <span className="font-semibold">{formatPeso(statementTotal(bill))}</span>
              {paid ? ` · Paid${bill.date_paid ? ` ${formatDay(bill.date_paid)}` : ""}` : <span className={`font-semibold ${isOverdue ? "text-[#991b1b]" : "text-[#92400e]"}`}>{isOverdue ? " · Overdue" : " · Unpaid"}</span>}
            </span>
          </span>
        </button>
        {payButton}
      </div>

      <div id={detailsId} hidden={!open} className="space-y-3 border-t border-zinc-100 p-3">
        {open && (
          <>
            <BillLines bill={bill} />
            <dl className="space-y-3">
              {bill.notes && <Fact label="Notes">{bill.notes}</Fact>}
              {paid && bill.method && <Fact label="Paid with">{bill.method}</Fact>}
            </dl>
            {bill.screenshot_url && (
              <button
                type="button"
                onClick={() => openStoredFile(bill.screenshot_url)}
                aria-label={`Open the receipt for ${billName(bill)}`}
                className="block w-full cursor-pointer rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2270b8]"
              >
                <StoredImage src={bill.screenshot_url} alt={`Receipt for ${billName(bill)}`} className="h-28 w-full rounded-xl border border-zinc-200 object-cover" />
              </button>
            )}
            {actions && <div className="flex flex-wrap justify-end gap-1">{actions}</div>}
          </>
        )}
      </div>
    </div>
  );
}
