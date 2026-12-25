"use client";
import { useMemo, useState } from "react";
import { Plus, AlertCircle, Building2, CheckCircle2, Users, CalendarClock, ChevronRight, Layers } from "lucide-react";
import { BUTTON } from "@/components/ui/buttonStyles";
import { LoadProblem } from "@/components/views/tabs/shared";
import { PropertyAvatar } from "@/components/views/PropertiesList";
import {
  MONTH_NAMES, collectionSummary, formatPeso, isVacant, leaseDaysLeft, overdueBalance, parseLocalDate, rentRoll, sumPesos, unitStanding,
} from "@/lib/finance";

const CARD = "rounded-2xl bg-white shadow-[var(--shadow-card)] border border-zinc-200/70";
const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2270b8]";
const LEASE_NOTICE_DAYS = 30;
const VISIBLE_ITEMS = 6;

const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const shortDate = (value) =>
  parseLocalDate(value)?.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) || "";

/* ── Stat Card ─────────────────────────────────────────────────────────── */
function StatCard({ label, value, subLabel, icon: Icon, tone = "bg-[#e1ebf4] text-[#0F4C81]" }) {
  return (
    <div className={`${CARD} p-3.5 sm:p-5 min-w-0`}>
      <div className="flex items-start justify-between gap-1">
        <h2 className="text-[12px] sm:text-[13px] font-semibold text-zinc-600 leading-snug">{label}</h2>
        <div className={`hidden rounded-xl p-2 sm:block sm:p-2.5 ${tone} shrink-0`} aria-hidden="true">
          <Icon size={16} strokeWidth={2.5} />
        </div>
      </div>
      <div className="mt-1.5 sm:mt-2 text-[22px] sm:text-[28px] font-[800] leading-tight text-zinc-900 tracking-tight font-['Sora'] tabular-nums break-words">{value}</div>
      <div className="mt-1.5 text-[12px] sm:text-[13px] font-medium text-zinc-600 leading-snug">{subLabel}</div>
    </div>
  );
}

/* ── What needs the owner's attention ──────────────────────────────────── */
const PILLS = {
  overdue: "bg-[#fee2e2] text-[#991b1b]",
  expired: "bg-[#fee2e2] text-[#991b1b]",
  expiring: "bg-[#fef3c7] text-[#92400e]",
  vacant: "bg-zinc-100 text-zinc-700",
};

function attentionItems(units, buildingName) {
  const lists = { overdue: [], expired: [], expiring: [], vacant: [] };
  units.forEach((u) => {
    const where = buildingName(u.buildingId);
    const label = u.unit_label || u.label || "Unnamed unit";
    const add = (type, item) =>
      lists[type].push({ id: `${type}-${u.id}`, unitId: u.id, type, title: label, detail: [u.tenant?.name, where].filter(Boolean).join(", "), ...item });

    if (isVacant(u)) {
      add("vacant", { detail: where, pill: "Vacant", order: label });
      return;
    }
    if (unitStanding(u) === "overdue") {
      const amount = overdueBalance(u);
      // Marked overdue by hand and never billed: there is no amount to show
      add("overdue", { pill: amount > 0 ? `${formatPeso(amount)} overdue` : "Overdue, no bill yet", order: -amount });
    }
    const days = leaseDaysLeft(u);
    if (days === null) return;
    if (days < 0) add("expired", { pill: `Lease ended ${shortDate(u.tenant.lease_end)}`, order: days });
    else if (days <= LEASE_NOTICE_DAYS) {
      add("expiring", { pill: days === 0 ? "Lease ends today" : `Lease ends in ${count(days, "day")}`, order: days });
    }
  });
  const byOrder = (a, b) => (typeof a.order === "string" ? a.order.localeCompare(b.order, undefined, { numeric: true }) : a.order - b.order);
  return Object.values(lists).flatMap((list) => list.sort(byOrder));
}

function AttentionCard({ items, onOpenUnit }) {
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? items : items.slice(0, VISIBLE_ITEMS);
  return (
    <section aria-labelledby="attention-title" className={`${CARD} p-4 sm:p-6`}>
      <h2 id="attention-title" className="text-[16px] font-bold text-[#0b3860] font-['Sora']">
        Needs attention
        {items.length > 0 && <span className="ml-2 text-[13px] font-semibold text-zinc-600 tabular-nums">{items.length}</span>}
      </h2>
      {items.length === 0 ? (
        <p className="mt-3 flex items-center gap-2 text-[14px] text-zinc-700">
          <CheckCircle2 size={18} className="shrink-0 text-emerald-700" aria-hidden="true" />
          Nothing right now. No late rent, ending leases or empty units.
        </p>
      ) : (
        <>
          <ul className="mt-2 -mx-2 divide-y divide-zinc-100">
            {shown.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => onOpenUnit(item.unitId)}
                  className={`flex min-h-[52px] w-full flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl px-2 py-2 text-left transition hover:bg-zinc-50 cursor-pointer ${FOCUS}`}
                >
                  <span className="min-w-0 flex-1 basis-[160px]">
                    <span className="block text-[14px] font-semibold text-zinc-900 break-words">{item.title}</span>
                    <span className="block text-[13px] text-zinc-600 break-words">{item.detail}</span>
                  </span>
                  <span className={`shrink-0 rounded-full px-2.5 py-1 text-[12px] font-semibold tabular-nums ${PILLS[item.type]}`}>{item.pill}</span>
                </button>
              </li>
            ))}
          </ul>
          {items.length > VISIBLE_ITEMS && (
            <button type="button" onClick={() => setShowAll((v) => !v)} aria-expanded={showAll} className={`mt-1 min-h-[42px] rounded-xl px-2 text-[13px] font-semibold text-[#0b3860] hover:underline cursor-pointer ${FOCUS}`}>
              {showAll ? "Show less" : `Show all ${items.length}`}
            </button>
          )}
        </>
      )}
    </section>
  );
}

/* ── Rent and collection ───────────────────────────────────────────────── */
function RentCard({ units, rent }) {
  const now = new Date();
  const month = MONTH_NAMES[now.getMonth()];
  const bills = collectionSummary(units, now.getFullYear(), now.getMonth());
  return (
    <section aria-labelledby="rent-title" className={`${CARD} p-4 sm:p-6`}>
      <h2 id="rent-title" className="text-[16px] font-bold text-[#0b3860] font-['Sora']">Monthly rent</h2>
      <div className="mt-2 text-[28px] sm:text-[32px] font-[800] leading-tight text-zinc-900 tracking-tight font-['Sora'] tabular-nums break-words">{formatPeso(rent.total)}</div>
      <p className="mt-0.5 text-[13px] text-zinc-600">
        From {count(rent.occupiedCount, "occupied unit")}
        {rent.vacantRent > 0 && `. Vacant units could add ${formatPeso(rent.vacantRent)}`}
      </p>

      <div className="mt-5 border-t border-zinc-100 pt-4">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-[14px]">
          <h3 className="font-semibold text-zinc-900">Collected for {month}</h3>
          <span className="font-bold text-zinc-900 font-['Sora'] tabular-nums">{bills.rate === null ? "No bills yet" : `${bills.rate}%`}</span>
        </div>
        {bills.rate !== null && (
          <>
            <div className="my-2 h-2.5 overflow-hidden rounded-full bg-zinc-100" aria-hidden="true">
              <div className="h-full rounded-full bg-[#2270b8]" style={{ width: `${bills.rate}%` }} />
            </div>
            <p className="text-[13px] text-zinc-600 tabular-nums">{formatPeso(bills.collected)} of {formatPeso(bills.billed)} billed, utilities included</p>
          </>
        )}
        {bills.notBilledCount > 0 && (
          <p className="mt-1 text-[13px] text-zinc-600">{count(bills.notBilledCount, "tenant")} not billed for {month} yet</p>
        )}
      </div>
    </section>
  );
}

function Skeleton() {
  return (
    <div role="status" aria-label="Loading your properties" className="space-y-5 sm:space-y-6 animate-pulse motion-reduce:animate-none">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-5">
        {[0, 1, 2, 3].map((i) => <div key={i} className={`${CARD} h-[112px] sm:h-[138px]`} />)}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className={`${CARD} h-[260px]`} />
        <div className={`${CARD} h-[260px]`} />
      </div>
    </div>
  );
}

/* ── Main Dashboard ────────────────────────────────────────────────────── */
export default function DashboardOverview({
  buildings = [], units = [], loading, error, retry, emptyState,
  onAddBuilding, onSelectProperty, onOpen3D, onOpenUnit,
}) {
  const { rent, late, items, leases, perBuilding } = useMemo(() => {
    const names = new Map(buildings.map((b) => [b.id, b.name || "Untitled building"]));
    const all = attentionItems(units, (id) => names.get(id) || "");
    const overdueUnits = units.filter((u) => unitStanding(u) === "overdue");
    return {
      rent: rentRoll(units),
      late: { count: overdueUnits.length, amount: sumPesos(overdueUnits.map((u) => overdueBalance(u))) },
      items: all,
      leases: {
        expired: all.filter((i) => i.type === "expired").length,
        expiring: all.filter((i) => i.type === "expiring").length,
      },
      perBuilding: new Map(buildings.map((b) => [b.id, rentRoll(units.filter((u) => u.buildingId === b.id))])),
    };
  }, [buildings, units]);

  const content = () => {
    if (error) return <LoadProblem error={error} retry={retry} />;
    if (loading) return <Skeleton />;
    if (buildings.length === 0) return emptyState;
    return (
      <>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-5 animate-fade-up">
          <StatCard label="Properties" value={buildings.length} subLabel={count(rent.unitCount, "unit")} icon={Building2} />
          <StatCard
            label="Occupied units"
            value={`${rent.occupiedCount} of ${rent.unitCount}`}
            subLabel={rent.unitCount === 0 ? "No units yet" : `${rent.occupancyPct}% full`}
            icon={Users}
          />
          <StatCard
            label="Overdue"
            value={formatPeso(late.amount)}
            subLabel={
              late.count > 0
                ? <span className="font-semibold text-[#991b1b]">{count(late.count, "unit")} behind</span>
                : rent.occupiedCount === 0 ? "No tenants yet" : <span className="font-semibold text-emerald-800">Nobody is late</span>
            }
            icon={AlertCircle}
            tone={late.count > 0 ? "bg-[#fee2e2] text-[#991b1b]" : undefined}
          />
          <StatCard
            label="Leases to renew"
            value={leases.expired + leases.expiring}
            subLabel={
              leases.expired > 0
                ? <><span className="font-semibold text-[#991b1b]">{leases.expired} already ended</span>{leases.expiring > 0 && `, ${leases.expiring} within ${LEASE_NOTICE_DAYS} days`}</>
                : `Ending within ${LEASE_NOTICE_DAYS} days`
            }
            icon={CalendarClock}
            tone={leases.expired > 0 ? "bg-[#fee2e2] text-[#991b1b]" : undefined}
          />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start animate-fade-up delay-50">
          <AttentionCard items={items} onOpenUnit={onOpenUnit} />

          <div className="min-w-0 space-y-5">
            <RentCard units={units} rent={rent} />

            <section aria-labelledby="properties-title" className={`${CARD} p-4 sm:p-6`}>
              <h2 id="properties-title" className="text-[16px] font-bold text-[#0b3860] font-['Sora']">My properties</h2>
              <ul className="mt-2 -mx-2 divide-y divide-zinc-100">
                {buildings.map((b) => {
                  const roll = perBuilding.get(b.id);
                  const name = b.name || "Untitled building";
                  return (
                    <li key={b.id} className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onSelectProperty(b.id)}
                        className={`flex min-h-[64px] min-w-0 flex-1 items-center gap-3 rounded-xl px-2 py-2 text-left transition hover:bg-zinc-50 cursor-pointer ${FOCUS}`}
                      >
                        <PropertyAvatar building={b} />
                        <span className="min-w-0 flex-1">
                          <span className="block text-[14px] font-bold text-zinc-900 break-words">{name}</span>
                          <span className="block text-[13px] text-zinc-600 tabular-nums">
                            {roll.occupiedCount} of {roll.unitCount} occupied, {formatPeso(roll.total)}/month
                          </span>
                        </span>
                        <ChevronRight size={16} className="shrink-0 text-zinc-500" aria-hidden="true" />
                      </button>
                      <button type="button" onClick={() => onOpen3D(b.id)} aria-label={`Open ${name} in 3D`} className={`${BUTTON.secondary} shrink-0 px-3`}>
                        <Layers size={16} aria-hidden="true" /> 3D
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          </div>
        </div>
      </>
    );
  };

  return (
    <div className="h-full overflow-y-auto bg-[#f4f4f5] font-sans">
      <div className="mx-auto max-w-[1440px] px-4 sm:px-8 lg:px-12 pt-5 md:pt-8 pb-8 md:pb-12">
        <div className="mb-5 md:mb-6 flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-[26px] sm:text-[32px] font-[800] text-[#0b3860] tracking-[-0.03em] font-['Sora'] leading-tight">Overview</h1>
          {!loading && !error && buildings.length > 0 && (
            <button type="button" onClick={onAddBuilding} className={`${BUTTON.primary} shrink-0`}>
              <Plus size={16} strokeWidth={3} aria-hidden="true" /> New building
            </button>
          )}
        </div>
        <div className="space-y-5 sm:space-y-6">{content()}</div>
      </div>
    </div>
  );
}
