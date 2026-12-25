"use client";
import { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import UnitPanel from "@/components/UnitPanel";
import { newUnitId, saveLayoutBatch } from "@/hooks/useFirestore";
import { layoutChanges, unitRecords } from "@/lib/roomEdit";

const Visualizer3D = dynamic(() => import("@/components/Visualizer3D"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full w-full items-center justify-center bg-[#0b0f13] text-zinc-400 font-sans text-[13px]">
      Loading 3D Visualizer…
    </div>
  ),
});

/**
 * The 3D/2D screen: the visualizer, the unit panel floating over it, and the layout save.
 * `units` are the live units of this building, hallways and stairs included.
 *
 * New building: pass a draft that is NOT in the database, `building={{ id: "draft",
 * is_draft: true, name: "" }}`, plus `onCreateBuilding({ name, address })`. Nothing is written
 * until the name is confirmed. onCreateBuilding must create the record and then show it (the
 * new id remounts this view); if it throws, the form stays open with what was typed.
 * onCancelNewBuilding is only ever called for a draft, so it has nothing to delete.
 *
 * onDirtyChange(true) means the studio has unsaved changes: ask before leaving this view,
 * switching client or signing out. It reports false once saved, discarded or closed.
 */
export default function SpatialView({
  building,
  units,
  updateBuilding,
  onCreateBuilding,
  onCancelNewBuilding,
  onDirtyChange,
  onBack,
  onGoToDashboard,
}) {
  // Only the id is kept. The unit itself always comes from the live list, so the panel never
  // shows (or bills from) values that were saved over in the meantime.
  const [selectedUnitId, setSelectedUnitId] = useState(null);
  const liveUnit = units.find((u) => u.id === selectedUnitId) || null;

  // Every database update rebuilds all unit objects. The panel gets a new object only when
  // this unit really changed, so edits elsewhere do not reset a form someone is typing in.
  const liveUnitKey = useMemo(() => (liveUnit ? JSON.stringify({ ...liveUnit, ref: null }) : ""), [liveUnit]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const selectedUnit = useMemo(() => liveUnit, [liveUnitKey]);

  /**
   * Stores the difference between the layout the studio opened with and the current one.
   * Resolves to { missing, kept }: labels of rooms another device removed, and of rooms that
   * got a tenant after they were deleted in the studio and therefore stay.
   */
  const handleSaveLayout = async ({ startRooms, rooms, architecture }) => {
    const { creates, updates, deletes } = layoutChanges(startRooms, rooms);
    const live = new Map(units.map((u) => [u.id, u]));
    const kept = deletes.filter((id) => unitRecords(live.get(id)).occupied);

    const { missing } = await saveLayoutBatch({
      buildingId: building.id,
      ownerUid: building.user_id,
      buildingPatch: architecture ? { architecture } : null,
      creates,
      updates,
      deletes: deletes.filter((id) => !kept.includes(id)),
    });
    const label = (list, id) => list.find((r) => r.id === id)?.unit_label || "A room";
    return {
      missing: missing.map((id) => label(rooms, id)),
      kept: kept.map((id) => label(startRooms, id)),
    };
  };

  if (!building) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center bg-[#0b0f13] text-white p-6 font-sans text-center">
        <div className="h-10 w-10 animate-spin rounded-full border-3 border-white/20 border-t-[#479de9] mb-4" />
        <p className="text-[14px] font-semibold text-zinc-300 font-['Manrope']">Loading 3D Visualizer…</p>
        <button
          onClick={onGoToDashboard}
          className="mt-6 px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-[12px] font-bold border border-white/10 transition cursor-pointer"
        >
          ← Return to Dashboard
        </button>
      </div>
    );
  }

  return (
    <div key={`3d_view_${building.id}`} className="absolute inset-0 bg-[#0b0f13] overflow-hidden">
      <Visualizer3D
        building={building}
        onUpdateBuilding={(data) => updateBuilding(building.id, data)}
        onCreateBuilding={onCreateBuilding}
        onCancelNewBuilding={onCancelNewBuilding}
        units={units}
        selectedUnitId={selectedUnitId}
        onSelectUnit={(unit) => {
          if (unit && unit.element_type && unit.element_type !== "unit") return;
          setSelectedUnitId(unit?.id || null);
        }}
        makeRoomId={() => newUnitId(building.id)}
        onSaveLayout={handleSaveLayout}
        onDirtyChange={onDirtyChange}
        onBack={onBack}
      />
      {selectedUnit && (
        <UnitPanel unit={selectedUnit} onClose={() => setSelectedUnitId(null)} />
      )}
    </div>
  );
}
