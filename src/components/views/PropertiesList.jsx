"use client";
import { useMemo, useState } from "react";
import { ArrowRight, Layers, MapPin, Plus, Search, X } from "lucide-react";
import { BUTTON, ICON_BUTTON } from "@/components/ui/buttonStyles";
import StoredImage from "@/components/ui/StoredImage";
import { LoadProblem, SELECT } from "@/components/views/tabs/shared";
import { formatPeso, rentRoll, unitStanding } from "@/lib/finance";

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2270b8]";
const AVATAR_COLORS = ["bg-[#0b3860]", "bg-[#0F4C81]", "bg-indigo-700", "bg-teal-700", "bg-slate-700"];

/** The building's photo, or its first letter when there is none. */
export function PropertyAvatar({ building, className = "h-11 w-11 rounded-xl text-[16px]" }) {
  const name = String(building.name || "B");
  const color = AVATAR_COLORS[name.charCodeAt(0) % AVATAR_COLORS.length];
  const letter = (
    <span aria-hidden="true" className={`grid shrink-0 place-items-center font-bold text-white font-['Sora'] ${color} ${className}`}>
      {name.charAt(0).toUpperCase()}
    </span>
  );
  return <StoredImage src={building.photo_url} alt="" fallback={letter} className={`shrink-0 object-cover ${className}`} />;
}

const FILTERS = [
  { key: "all", label: "All", test: () => true },
  { key: "full", label: "Full", test: (s) => s.unitCount > 0 && s.vacantCount === 0 },
  { key: "vacant", label: "With vacancies", test: (s) => s.vacantCount > 0 },
  { key: "overdue", label: "Overdue", test: (s) => s.overdueCount > 0 },
];

function buildingStats(building, units) {
  const own = units.filter((u) => u.buildingId === building.id);
  return {
    ...rentRoll(own),
    // Overdue tenants still live there, so they are part of the occupied count
    overdueCount: own.filter((u) => unitStanding(u) === "overdue").length,
    // A building drawn in the studio can have more floors than its record says
    floors: own.reduce((max, u) => Math.max(max, Number(u.floor) || 1), Number(building.floors) || 1),
  };
}

export default function PropertiesList({
  buildings = [],
  units = [],
  loading,
  error,
  retry,
  emptyState,
  onSelectProperty,
  onAddBuilding,
  onOpen3D
}) {
  const [searchQuery, setSearchQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [sortBy, setSortBy] = useState("name"); // 'name' | 'units' | 'occupancy'

  const cards = useMemo(() => buildings.map((b) => ({ building: b, stats: buildingStats(b, units) })), [buildings, units]);

  const filters = FILTERS
    .map((f) => ({ ...f, count: cards.filter((c) => f.test(c.stats)).length }))
    .filter((f) => f.key !== "overdue" || f.count > 0 || filter === "overdue");

  const query = searchQuery.toLowerCase().trim();
  const shown = cards
    .filter(({ building, stats }) =>
      FILTERS.find((f) => f.key === filter).test(stats) &&
      (!query || `${building.name || ""}\n${building.address || ""}`.toLowerCase().includes(query)))
    .sort((a, b) => {
      if (sortBy === "units") return b.stats.unitCount - a.stats.unitCount;
      if (sortBy === "occupancy") return b.stats.occupancyPct - a.stats.occupancyPct;
      return String(a.building.name || "").localeCompare(String(b.building.name || ""), undefined, { numeric: true });
    });

  const ready = !loading && !error && buildings.length > 0;

  const content = () => {
    if (error) return <LoadProblem error={error} retry={retry} />;
    if (loading) {
      return (
        <div role="status" aria-label="Loading your properties" className="grid gap-5 grid-cols-[repeat(auto-fill,minmax(min(100%,300px),1fr))] animate-pulse motion-reduce:animate-none">
          {[0, 1, 2].map((i) => <div key={i} className="h-[260px] rounded-2xl border border-zinc-200/70 bg-white" />)}
        </div>
      );
    }
    if (buildings.length === 0) return emptyState;
    if (shown.length === 0) {
      return (
        <div className="rounded-2xl border border-zinc-200 bg-white px-6 py-12 text-center">
          <h2 className="text-[16px] font-bold text-zinc-900 font-['Sora']">No matching properties</h2>
          <p className="mt-1 text-[14px] text-zinc-600">Try another name or address, or show everything again.</p>
          <button type="button" onClick={() => { setSearchQuery(""); setFilter("all"); }} className={`${BUTTON.secondary} mt-4`}>Show all</button>
        </div>
      );
    }
    return (
      // As many columns as fit cards of at least 300px, so names stay readable on an iPad
      <ul className="grid gap-5 grid-cols-[repeat(auto-fill,minmax(min(100%,300px),1fr))] animate-fade-up">
        {shown.map(({ building, stats }) => (
          <PropertyCard key={building.id} building={building} stats={stats} onSelect={() => onSelectProperty(building.id)} onOpen3D={() => onOpen3D(building.id)} />
        ))}
      </ul>
    );
  };

  return (
    <div className="h-full overflow-y-auto bg-[#f4f4f5]">
      <div className="mx-auto max-w-[1440px] px-4 sm:px-8 lg:px-12 pt-5 md:pt-8 pb-8 md:pb-12">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-[26px] sm:text-[32px] font-[800] text-[#0b3860] tracking-[-0.03em] font-['Sora'] leading-tight">Properties</h1>
            {ready && (
              <p className="mt-0.5 text-[14px] text-zinc-600 tabular-nums">
                {buildings.length} {buildings.length === 1 ? "property" : "properties"}, {units.length} {units.length === 1 ? "unit" : "units"}
              </p>
            )}
          </div>
          {ready && (
            <button type="button" onClick={onAddBuilding} className={`${BUTTON.primary} shrink-0`}>
              <Plus size={16} strokeWidth={3} aria-hidden="true" /> New building
            </button>
          )}
        </div>

        {ready && (
          <div className="mb-5 flex flex-col gap-3 xl:flex-row xl:items-center">
            <div className="relative w-full xl:max-w-sm">
              <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-600" aria-hidden="true" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Search properties"
                placeholder="Search name or address"
                className="h-[42px] w-full rounded-xl border border-zinc-200 bg-white pl-10 pr-11 text-[14px] text-zinc-900 placeholder-zinc-500 outline-none transition focus:border-[#2270b8] focus:ring-2 focus:ring-[#2270b8]/20"
              />
              {searchQuery && (
                <button type="button" onClick={() => setSearchQuery("")} aria-label="Clear search" className={`${ICON_BUTTON} absolute right-0 top-0`}>
                  <X size={16} />
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 xl:ml-auto">
              {filters.map((f) => (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => setFilter(f.key)}
                  aria-pressed={filter === f.key}
                  className={`min-h-[42px] rounded-xl border px-3 text-[13px] font-semibold tabular-nums transition cursor-pointer ${FOCUS} ${
                    filter === f.key ? "border-[#0b3860] bg-[#0b3860] text-white" : "border-zinc-200 bg-white text-zinc-700 hover:border-zinc-300 hover:text-zinc-900"
                  }`}
                >
                  {f.label} ({f.count})
                </button>
              ))}
              <select value={sortBy} onChange={(e) => setSortBy(e.target.value)} aria-label="Sort properties" className={`${SELECT} !bg-white`}>
                <option value="name">Name, A to Z</option>
                <option value="units">Most units</option>
                <option value="occupancy">Fullest first</option>
              </select>
            </div>
          </div>
        )}

        {content()}
      </div>
    </div>
  );
}

function PropertyCard({ building, stats, onSelect, onOpen3D }) {
  const name = building.name || "Untitled building";
  const segments = [
    { key: "occupied", label: "occupied", n: stats.occupiedCount - stats.overdueCount, color: "bg-[#d98a53]" },
    { key: "overdue", label: "overdue", n: stats.overdueCount, color: "bg-[#e05c5c]" },
    { key: "vacant", label: "vacant", n: stats.vacantCount, color: "bg-[#6e8592]" },
  ].filter((s) => s.n > 0);

  return (
    <li className="relative flex flex-col rounded-2xl border border-zinc-200/80 bg-white p-5 shadow-[var(--shadow-card)] transition-shadow duration-150 hover:shadow-[var(--shadow-card-hover)]">
      <div className="flex items-start gap-3.5">
        <PropertyAvatar building={building} className="h-12 w-12 rounded-2xl text-[17px]" />
        <div className="min-w-0 flex-1">
          <h2 className="text-[17px] font-bold leading-snug text-zinc-900 font-['Sora']">
            {/* Stretched over the card, so all of it can be tapped but only one thing is announced */}
            <button type="button" onClick={onSelect} className="text-left break-words cursor-pointer outline-none after:absolute after:inset-0 after:rounded-2xl after:content-[''] focus-visible:after:ring-2 focus-visible:after:ring-[#2270b8]">
              {name}
            </button>
          </h2>
          <p className="mt-1 flex items-start gap-1.5 text-[13px] leading-snug text-zinc-600">
            <MapPin size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span className="min-w-0 break-words">{building.address || "No address yet"}</span>
          </p>
        </div>
      </div>

      {stats.unitCount > 0 ? (
        <>
          <div className="mt-4 flex h-2 gap-0.5 overflow-hidden rounded-full" aria-hidden="true">
            {segments.map((s) => <div key={s.key} className={s.color} style={{ flexGrow: s.n, flexBasis: 0 }} />)}
          </div>
          <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-zinc-700 tabular-nums">
            {segments.map((s) => (
              <span key={s.key} className={`inline-flex items-center gap-1.5 ${s.key === "overdue" ? "font-semibold text-[#991b1b]" : ""}`}>
                <span className={`h-2 w-2 rounded-full ${s.color}`} aria-hidden="true" />{s.n} {s.key === "occupied" && stats.overdueCount > 0 ? "up to date" : s.label}
              </span>
            ))}
          </p>
        </>
      ) : (
        <p className="mt-4 text-[13px] text-zinc-600">No units yet. Open the 3D view to draw them.</p>
      )}

      <dl className="mb-4 mt-4 grid grid-cols-2 gap-x-3 gap-y-3 border-t border-zinc-100 pt-4">
        <Figure label="Monthly rent">{formatPeso(stats.total)}</Figure>
        <Figure label="Occupied">{stats.occupiedCount} of {stats.unitCount}</Figure>
      </dl>

      <div className="mt-auto flex items-center justify-between gap-3">
        <button type="button" onClick={onOpen3D} aria-label={`Open ${name} in 3D`} className={`${BUTTON.secondary} relative z-10`}>
          <Layers size={16} aria-hidden="true" /> 3D view
        </button>
        <span className="flex items-center gap-1.5 text-[13px] font-semibold text-[#0b3860]" aria-hidden="true">
          {stats.floors} {stats.floors === 1 ? "floor" : "floors"} <ArrowRight size={16} />
        </span>
      </div>
    </li>
  );
}

function Figure({ label, children }) {
  return (
    <div className="min-w-0">
      <dt className="text-[13px] text-zinc-600">{label}</dt>
      <dd className="mt-0.5 text-[17px] font-bold text-zinc-900 font-['Sora'] tabular-nums break-words">{children}</dd>
    </div>
  );
}
