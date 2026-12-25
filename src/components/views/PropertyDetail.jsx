"use client";
import { useState } from "react";
import { ArrowLeft, Box, Wrench, Users, Building2, FileText, Search, X } from "lucide-react";
import UnitPanel from "@/components/UnitPanel";
import StaffTab from "@/components/views/tabs/StaffTab";
import MaintenanceTab from "@/components/views/tabs/MaintenanceTab";
import PropertyOverviewTab from "@/components/views/tabs/PropertyOverviewTab";
import DocumentsTab from "@/components/views/tabs/DocumentsTab";
import { SELECT, TabBar } from "@/components/views/tabs/shared";
import { CARD_BUTTON } from "@/components/unit/parts";
import { BUTTON } from "@/components/ui/buttonStyles";
import { formatPeso, isVacant, leaseDaysLeft, parseLocalDate, unitBalance, unitStanding } from "@/lib/finance";
import { useMaintenanceTickets, useStaff, usePropertyDocuments } from "@/hooks/useFirestore";

const OCCUPIED = { key: "occupied", pill: "bg-[#fef3c7] text-[#92400e] border border-[#f59e0b]/30", dot: "bg-[#d98a53]", label: "OCCUPIED" };
// A bill that is not due yet is normal, so "due" looks the same as "paid"
const STANDING_STYLES = {
  vacant:  { key: "vacant", pill: "bg-[#f4f4f5] text-[#52525b] border border-zinc-200", dot: "bg-[#6e8592]", label: "VACANT" },
  paid:    OCCUPIED,
  due:     OCCUPIED,
  overdue: { key: "overdue", pill: "bg-[#fee2e2] text-[#991b1b] border border-[#ef4444]/30", dot: "bg-[#e05c5c]", label: "OVERDUE" },
};

const formatDate = (value) =>
  parseLocalDate(value)?.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) || "";

const byPosition = (a, b) => {
  if (a.position_index !== undefined && b.position_index !== undefined) return a.position_index - b.position_index;
  if (a.floor !== b.floor) return (a.floor || 0) - (b.floor || 0);
  return String(a.unit_label || "").localeCompare(String(b.unit_label || ""), undefined, { numeric: true });
};

export default function PropertyDetail({
  building,
  units = [],
  buildings = [],
  updateBuilding,
  onLaunch3D,
  onDeleteProperty,
  onBack,
  userId
}) {
  const [activeTab, setActiveTab] = useState("overview");
  // { id, action }: what UnitPanel should open with. The unit itself always comes from the live list.
  const [opened, setOpened] = useState(null);

  const { tickets } = useMaintenanceTickets(building?.id, userId);
  const { staff } = useStaff(userId, building?.id);
  const { documents } = usePropertyDocuments(building?.id);
  const openTicketCount = tickets.filter((t) => t.status !== "settled").length;
  const openedUnit = opened && units.find((u) => u.id === opened.id);

  const tabs = [
    { key: "overview",    label: "Overview",           icon: <Building2 size={14} /> },
    { key: "units",       label: "Units Directory",    icon: <Box size={14} />, badge: units.length },
    { key: "documents",   label: "Property Documents", icon: <FileText size={14} />, badge: documents.length },
    { key: "maintenance", label: "Maintenance",        icon: <Wrench size={14} />, badge: openTicketCount },
    { key: "staff",       label: "Staff & Payroll",    icon: <Users size={14} />, badge: staff.length },
  ];

  return (
    <div className="flex h-full w-full relative overflow-hidden bg-[#f4f4f5]">
      <div className="flex-1 flex flex-col w-full h-full overflow-hidden">
        <div className="border-b border-zinc-200/80 bg-white px-4 sm:px-6 md:px-8 pt-2.5 pb-2.5 shadow-[0_1px_3px_0_rgba(0,0,0,0.06)] shrink-0 relative">
          <div className="flex items-center justify-between gap-2.5 mb-2">
            <div className="flex items-center gap-2 min-w-0">
              <button type="button" onClick={onBack} aria-label="Back to properties list" className={`${CARD_BUTTON.text} -ml-3 shrink-0`}>
                <ArrowLeft size={16} aria-hidden="true" /> Properties
              </button>
              <span aria-hidden="true" className="text-zinc-300 shrink-0">/</span>
              <span className="min-w-0 truncate text-[14px] font-bold text-[#0b3860] font-['Sora']">{building?.name || "Untitled Property"}</span>
            </div>
            <button type="button" onClick={onLaunch3D} aria-label={`Open the 3D view of ${building?.name || "this property"}`} className={`${BUTTON.primary} shrink-0`}>
              <Box size={16} aria-hidden="true" /> <span>3D<span className="hidden sm:inline"> view</span></span>
            </button>
          </div>

          <div className="overflow-x-auto no-scrollbar -mx-1 px-1">
            <TabBar
              id="property-tab"
              label="Property sections"
              tabs={tabs}
              active={activeTab}
              onChange={setActiveTab}
              className="inline-flex items-center gap-1 rounded-[14px] border border-zinc-200/70 bg-[#f4f4f5] p-1"
              tabClass={(on) => `rounded-[11px] border px-3 text-[14px] ${on ? "border-zinc-200/80 bg-white font-bold text-[#0b3860] shadow-sm" : "border-transparent font-medium text-zinc-600 hover:bg-zinc-200/50 hover:text-zinc-900"}`}
            />
          </div>
        </div>

        <div key={activeTab} id="property-tab-panel" role="tabpanel" aria-labelledby={`property-tab-${activeTab}`} className="flex-1 min-h-0 flex flex-col overflow-hidden animate-fade-in">
          {activeTab === "overview" && (
            <PropertyOverviewTab
              building={building}
              units={units}
              updateBuilding={updateBuilding}
              onNavigateTab={setActiveTab}
              onLaunch3D={onLaunch3D}
              openTicketCount={openTicketCount}
              documentCount={documents.length}
              onDeleteProperty={onDeleteProperty}
            />
          )}
          {activeTab === "documents" && <DocumentsTab building={building} />}
          {activeTab === "units" && <UnitsDirectory units={units} onOpen={(id, action) => setOpened({ id, action })} />}
          {activeTab === "maintenance" && <MaintenanceTab building={building} units={units} userId={userId} />}
          {activeTab === "staff" && <StaffTab building={building} buildings={buildings} userId={userId} />}
        </div>
      </div>

      {openedUnit && (
        <UnitPanel
          unit={openedUnit}
          initialAction={opened.action}
          onClose={() => setOpened(null)}
          isDrawerMode={true}
          onNavigateToMaintenance={() => {
            setActiveTab("maintenance");
            setOpened(null);
          }}
        />
      )}
    </div>
  );
}

function UnitsDirectory({ units, onOpen }) {
  const [status, setStatus] = useState("all");
  const [floor, setFloor] = useState("all");
  const [search, setSearch] = useState("");

  const floors = [...new Set(units.filter((u) => u.floor !== undefined && u.floor !== null).map((u) => Number(u.floor)))].sort((a, b) => a - b);
  const wanted = search.trim().toLowerCase();
  const filtering = !!wanted || status !== "all" || floor !== "all";
  const reset = () => { setSearch(""); setStatus("all"); setFloor("all"); };

  const rows = units
    .map((unit) => ({ unit, standing: STANDING_STYLES[unitStanding(unit)], tenant: isVacant(unit) ? null : unit.tenant }))
    .filter(({ unit, standing, tenant }) =>
      (status === "all" || standing.key === status) &&
      (floor === "all" || String(unit.floor) === floor) &&
      (!wanted || [unit.unit_label, tenant?.name, tenant?.contact].some((v) => String(v || "").toLowerCase().includes(wanted))))
    .sort((a, b) => byPosition(a.unit, b.unit));

  return (
    <div className="flex-1 overflow-y-auto p-3 sm:p-6 md:p-8">
      <div className="rounded-2xl bg-white shadow-[var(--shadow-card)] border border-zinc-200/70 overflow-hidden">
        <div className="border-b border-zinc-100 px-4 sm:px-6 py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <h2 className="text-[16px] font-bold text-zinc-900 font-['Sora']">
            Units Directory <span className="text-[13px] font-semibold text-zinc-600 tabular-nums">({filtering ? `${rows.length} of ${units.length}` : units.length})</span>
          </h2>
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative w-full sm:w-56">
              <Search size={16} aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
              <input
                type="text"
                aria-label="Search units or tenants"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search unit or tenant"
                className="min-h-[42px] w-full rounded-xl border border-zinc-200 bg-zinc-50 pl-9 pr-10 text-[13px] font-medium text-zinc-800 placeholder-zinc-500 outline-none transition focus:border-[#2270b8] focus:bg-white focus-visible:ring-2 focus-visible:ring-[#2270b8]/40"
              />
              {search && (
                <button type="button" onClick={() => setSearch("")} aria-label="Clear search" className="absolute right-0 top-0 grid h-[42px] w-[42px] place-items-center rounded-xl text-zinc-500 hover:text-zinc-800 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2270b8]">
                  <X size={14} />
                </button>
              )}
            </div>
            {floors.length > 1 && (
              <select aria-label="Filter by floor" className={`${SELECT} flex-1 sm:flex-none`} value={floor} onChange={(e) => setFloor(e.target.value)}>
                <option value="all">All floors</option>
                {floors.map((f) => <option key={f} value={String(f)}>Floor {f}</option>)}
              </select>
            )}
            <select aria-label="Filter by status" className={`${SELECT} flex-1 sm:flex-none`} value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="all">Any status</option>
              <option value="occupied">Occupied</option>
              <option value="overdue">Overdue</option>
              <option value="vacant">Vacant</option>
            </select>
          </div>
        </div>

        {rows.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-[14px] font-bold text-zinc-800 font-['Sora']">{units.length === 0 ? "No units yet" : "No units found"}</p>
            <p className="mt-1 text-[13px] text-zinc-600">{units.length === 0 ? "Rooms added in the 3D view show up here." : "Try another name, floor or status."}</p>
            {filtering && <button type="button" onClick={reset} className={`${CARD_BUTTON.plain} mt-3`}>Show all units</button>}
          </div>
        ) : (
          <table className="w-full text-left text-[14px]">
            <thead>
              <tr className="border-b border-zinc-200/80 bg-zinc-50/80 text-[11px] font-bold uppercase tracking-[0.08em] text-zinc-600">
                <th scope="col" className="pl-4 pr-2 sm:px-4 lg:px-6 py-3">Unit</th>
                <th scope="col" className="hidden sm:table-cell px-3 lg:px-6 py-3">Status</th>
                <th scope="col" className="px-2 sm:px-3 lg:px-6 py-3">Tenant</th>
                <th scope="col" className="hidden sm:table-cell px-3 lg:px-6 py-3">Rent / mo</th>
                <th scope="col" className="hidden lg:table-cell px-6 py-3">Lease end</th>
                <th scope="col" className="pl-2 pr-4 lg:px-6 py-3 text-right"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {rows.map(({ unit: u, standing, tenant }) => {
                const name = u.unit_label || "Unnamed unit";
                const owed = unitBalance(u);
                return (
                  <tr key={u.id} onClick={() => onOpen(u.id)} className="cursor-pointer transition hover:bg-zinc-50">
                    <td className="pl-4 pr-2 sm:px-4 lg:px-6 py-2.5 align-middle">
                      <button type="button" onClick={(e) => { e.stopPropagation(); onOpen(u.id); }} className="min-h-[42px] text-left font-bold text-zinc-900 font-['Sora'] hover:underline cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2270b8]">
                        {name}
                        {u.floor !== undefined && u.floor !== null && <span className="block text-[12px] font-medium text-zinc-600 font-['Manrope']">Floor {u.floor}</span>}
                      </button>
                    </td>
                    <td className="hidden sm:table-cell px-3 lg:px-6 py-2.5"><StatusPill standing={standing} /></td>
                    <td className="px-2 sm:px-3 lg:px-6 py-2.5 text-[13px] sm:text-[14px] font-medium text-zinc-800">
                      <span className="break-words">{tenant ? tenant.name || "No name yet" : <span className="hidden sm:inline text-zinc-500">No tenant</span>}</span>
                      {owed > 0 && <span className={`block text-[12px] font-semibold tabular-nums ${standing.key === "overdue" ? "text-[#991b1b]" : "text-[#92400e]"}`}>{formatPeso(owed)} unpaid</span>}
                      <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 sm:hidden">
                        <StatusPill standing={standing} />
                        {u.monthly_rent > 0 && <span className="text-[12px] text-zinc-600 tabular-nums">{formatPeso(u.monthly_rent)}/mo</span>}
                      </span>
                    </td>
                    <td className="hidden sm:table-cell px-3 lg:px-6 py-2.5 font-bold text-zinc-900 font-['Sora'] tabular-nums">{formatPeso(u.monthly_rent)}</td>
                    <td className="hidden lg:table-cell px-6 py-2.5 text-[13px] text-zinc-700">
                      {tenant?.lease_end ? formatDate(tenant.lease_end) || tenant.lease_end : <span className="text-zinc-500">Not set</span>}
                      {leaseDaysLeft(u) < 0 && <span className="block text-[12px] font-semibold text-[#991b1b]">Lease has ended</span>}
                    </td>
                    <td className="pl-2 pr-4 lg:px-6 py-2.5">
                      <div className="flex justify-end gap-2">
                        <span className="hidden sm:block">
                          <button type="button" onClick={(e) => { e.stopPropagation(); onOpen(u.id, "edit"); }} aria-label={`Edit ${name}`} className={CARD_BUTTON.plain}>Edit</button>
                        </span>
                        {tenant && (
                          <button type="button" onClick={(e) => { e.stopPropagation(); onOpen(u.id, "pay"); }} aria-label={`Record a payment for ${name}`} className={CARD_BUTTON.pay}>Pay</button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

function StatusPill({ standing }) {
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wider ${standing.pill}`}>
      <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${standing.dot}`} /> {standing.label}
    </span>
  );
}
