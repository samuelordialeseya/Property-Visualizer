"use client";
import { useMaintenanceTickets } from "@/hooks/useFirestore";
import { formatPeso, isVacant } from "@/lib/finance";
import { CARD_BUTTON, EmptyNote, SectionTitle } from "@/components/unit/parts";

const STAGES = {
  reported: ["Reported", "bg-red-100 text-red-800"],
  approved: ["Approved", "bg-amber-100 text-amber-900"],
  work_finished: ["Work finished", "bg-blue-100 text-[#0b3860]"],
  settled: ["Settled", "bg-green-100 text-green-800"],
};

export default function UnitTickets({ unit, onNavigateToMaintenance }) {
  const { tickets, loading, error, retry } = useMaintenanceTickets(unit.buildingId, unit.user_id);
  const open = tickets.filter((t) => t.unit_id === unit.id && (t.status !== "settled" || !t.is_paid));
  const vacant = isVacant(unit);

  return (
    <section aria-label="Repairs" className="border-t border-zinc-100 pt-3">
      <SectionTitle>Open repairs</SectionTitle>
      <div className="mt-2 space-y-2.5">
        {error ? (
          <EmptyNote>
            {error.message}{" "}
            <button type="button" className={CARD_BUTTON.text} onClick={retry}>Try again</button>
          </EmptyNote>
        ) : loading ? (
          <EmptyNote>Loading repairs…</EmptyNote>
        ) : open.length === 0 ? (
          <EmptyNote>No open repairs.</EmptyNote>
        ) : open.map((t) => {
          const [stage, color] = STAGES[t.status] || [String(t.status || "Open"), "bg-zinc-100 text-zinc-700"];
          const cost = Number(t.total_cost) || 0;
          return (
            <div key={t.id} className="rounded-xl border border-zinc-200 bg-white p-3">
              <div className="flex items-start justify-between gap-2">
                <span className="min-w-0 break-words text-[14px] font-semibold text-zinc-900">{t.title}</span>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[12px] font-semibold ${color}`}>{stage}</span>
              </div>
              {t.description && <p className="mt-1 break-words text-[13px] text-zinc-600">{t.description}</p>}
              <div className="mt-2 flex items-center justify-between gap-2 text-[13px] text-zinc-600">
                <span className="min-w-0 break-words">
                  {cost > 0 && <strong className="font-semibold text-zinc-900 tabular-nums">{formatPeso(cost)}</strong>}
                  {cost > 0 && vacant && " · your expense"}
                  {cost > 0 && !vacant && !t.is_paid && t.billing_type === "separate_tenant_bill" && " · billed to tenant, unpaid"}
                  {t.assigned_to_name && <span className="block">Assigned to {t.assigned_to_name}</span>}
                </span>
                {onNavigateToMaintenance && !t.is_paid && cost > 0 && (
                  <button type="button" onClick={onNavigateToMaintenance} aria-label={`Open ${t.title} in Maintenance`} className={`${CARD_BUTTON.plain} shrink-0`}>
                    {vacant ? "Settle expense" : "Pay"}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
