"use client";
import { useId, useState } from "react";
import { ChevronDown } from "lucide-react";
import { formatPeso, toCentavos, monthIndex } from "@/lib/finance";
import BillCard from "@/components/unit/BillCard";
import { Fact, SectionTitle } from "@/components/unit/parts";
import { pastTenancies, formatDay } from "@/components/unit/billing";

const byMonth = (a, b) => Number(b.year) * 12 + monthIndex(b.month) - (Number(a.year) * 12 + monthIndex(a.month));

function PastTenant({ tenancy }) {
  const [open, setOpen] = useState(false);
  const detailsId = useId();
  const { tenant, statements, balance_due, ended_at, monthly_rent, notes } = tenancy;
  const owed = toCentavos(balance_due) > 0;
  const bills = (Array.isArray(statements) ? statements : []).filter(Boolean).sort(byMonth);
  const started = formatDay(tenant?.lease_start);
  const ended = formatDay(ended_at);

  return (
    <li className="overflow-hidden rounded-xl border border-zinc-200 bg-white">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={detailsId}
        className="flex w-full items-center gap-2 px-3 py-3 text-left cursor-pointer rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#2270b8]"
      >
        <ChevronDown size={16} aria-hidden="true" className={`shrink-0 text-zinc-500 transition-transform duration-150 ${open ? "rotate-180" : ""}`} />
        <span className="min-w-0 flex-1">
          <span className="block break-words text-[14px] font-semibold text-zinc-900">{tenant?.name || "Unnamed tenant"}</span>
          <span className="block text-[13px] text-zinc-600">{started && ended ? `${started} to ${ended}` : ended ? `Moved out ${ended}` : started ? `From ${started}` : "Dates not recorded"}</span>
        </span>
        {(owed || bills.length > 0) && (
          <span className={`shrink-0 rounded-full border px-2.5 py-1 text-[12px] font-semibold tabular-nums ${owed ? "border-[#e05c5c]/40 bg-[#fee2e2] text-[#991b1b]" : "border-zinc-200 bg-zinc-100 text-zinc-700"}`}>
            {owed ? `Owes ${formatPeso(balance_due)}` : "All paid"}
          </span>
        )}
      </button>
      <div id={detailsId} hidden={!open} className="space-y-3 border-t border-zinc-100 bg-zinc-50/60 p-3">
        {open && (
          <>
            <dl className="grid grid-cols-2 gap-3">
              <Fact label="Contact">{tenant?.contact}</Fact>
              {toCentavos(monthly_rent) > 0 && <Fact label="Monthly rent">{formatPeso(monthly_rent)}</Fact>}
              <Fact label="Lease start">{started}</Fact>
              <Fact label="Lease end">{formatDay(tenant?.lease_end)}</Fact>
              {tenant?.notes && <Fact className="col-span-2" label="Tenant notes">{tenant.notes}</Fact>}
              {notes && <Fact className="col-span-2" label="Move-out notes">{notes}</Fact>}
            </dl>
            {bills.length > 0
              ? <div className="space-y-2">{bills.map((b, i) => <BillCard key={b.id || i} bill={b} />)}</div>
              : <p className="text-[13px] text-zinc-600">No bills were kept for this tenant.</p>}
          </>
        )}
      </div>
    </li>
  );
}

/** Read-only: what a former tenant paid and still owes. */
export default function PastTenants({ unit }) {
  const list = pastTenancies(unit);
  if (list.length === 0) return null;
  return (
    <section aria-label="Past tenants" className="border-t border-zinc-100 pt-3">
      <SectionTitle>Past tenants</SectionTitle>
      <ul className="mt-2 space-y-2.5">
        {list.map((t, i) => <PastTenant key={`${t.ended_at}-${t.tenant?.name}-${list.length - i}`} tenancy={t} />)}
      </ul>
    </section>
  );
}
