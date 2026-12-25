// Pure helpers for editing rooms in the layout studio.
//
// Why this exists: normalizeSpace() gives `bounds` priority over x/z/width/depth/rotation,
// so any room that carries `bounds` (every preset / AI-blueprint room, and every room that
// was saved once) ignored plain x/z/rotation edits. Every helper here keeps x, z, width,
// depth and bounds in sync so edits always take effect.

import { normalizeSpace } from "./buildingGeometry.js";

// Everything the studio may write to a room that already exists. Tenant, status, rent and
// payments are left out on purpose: they belong to the unit panel and may change on another
// device while the studio is open.
const FIELD_DEFAULTS = {
  unit_label: "",
  floor: 1,
  element_type: "unit",
  height: 2.6,
  door_wall: null,
  window_style: "standard",
  roof_type: "gable",
  material_type: "stucco",
  texture_url: null,
  wall_color: "#e5dacb",
  has_balcony: false,
  balcony_side: "S",
  balcony_depth: 1.0,
};
// normalizeSpace() prefers bounds over x/z/size, so these are always written together.
const GEOMETRY_FIELDS = ["x", "z", "width", "depth", "bounds", "rotation"];

export const GRID = 0.5;
export const MIN_SIZE = 1.0;
export const MAX_SIZE = 24.0;

const r3 = (v) => Math.round(v * 1000) / 1000;

export const snapTo = (v, step = GRID) => Math.round(v / step) * step;

export const clampSize = (v) => Math.min(MAX_SIZE, Math.max(MIN_SIZE, v));

// Rebuild a room from a centre + size, keeping every geometry field consistent.
// Rotation is baked into the dimensions (rotation resets to 0) so it can never be
// applied twice.
function fromCenter(room, cx, cz, w, d) {
  return {
    ...room,
    x: r3(cx),
    z: r3(cz),
    width: r3(w),
    depth: r3(d),
    rotation: 0,
    bounds: [r3(cx - w / 2), r3(cz - d / 2), r3(cx + w / 2), r3(cz + d / 2)],
  };
}

export function moveRoom(room, dx, dz) {
  const n = normalizeSpace(room);
  return fromCenter(room, n.x + dx, n.z + dz, n.width, n.depth);
}

export function placeRoomAt(room, cx, cz) {
  const n = normalizeSpace(room);
  return fromCenter(room, cx, cz, n.width, n.depth);
}

// Resize around the room's centre. Pass only the dimension(s) that changed.
export function resizeRoom(room, { width, depth } = {}) {
  const n = normalizeSpace(room);
  return fromCenter(
    room,
    n.x,
    n.z,
    width != null ? clampSize(width) : n.width,
    depth != null ? clampSize(depth) : n.depth
  );
}

// Rotate 90° about the centre by swapping the footprint.
export function rotateRoom90(room) {
  const n = normalizeSpace(room);
  return fromCenter(room, n.x, n.z, n.depth, n.width);
}

// Snap a room so its top-left edges sit on the grid (keeps walls of neighbouring
// rooms lining up better than snapping the centre).
export function snapRoomToGrid(room, step = GRID) {
  const n = normalizeSpace(room);
  const x1 = snapTo(n.x - n.width / 2, step);
  const z1 = snapTo(n.z - n.depth / 2, step);
  return fromCenter(room, x1 + n.width / 2, z1 + n.depth / 2, n.width, n.depth);
}

const EPS = 0.01;

export function roomsOverlap(a, b) {
  if ((Number(a.floor) || 1) !== (Number(b.floor) || 1)) return false;
  const na = normalizeSpace(a);
  const nb = normalizeSpace(b);
  return (
    na.x1 < nb.x2 - EPS &&
    na.x2 > nb.x1 + EPS &&
    na.z1 < nb.z2 - EPS &&
    na.z2 > nb.z1 + EPS
  );
}

// Finds an empty spot on `floor` for a w×d room: scans a grid outward from the origin,
// preferring spots right next to existing rooms on that floor. Falls back to the
// far right of the floor when nothing is free in range.
export function findFreeSpot(rooms, floor, w, d) {
  const onFloor = rooms.filter((r) => (Number(r.floor) || 1) === floor);
  if (onFloor.length === 0) return { x: 0, z: 0 };
  const norms = onFloor.map((r) => normalizeSpace(r));
  const collides = (cx, cz) =>
    norms.some(
      (n) =>
        cx - w / 2 < n.x2 - EPS &&
        cx + w / 2 > n.x1 + EPS &&
        cz - d / 2 < n.z2 - EPS &&
        cz + d / 2 > n.z1 + EPS
    );

  const candidates = [];
  for (const n of norms) {
    candidates.push(
      { x: n.x2 + w / 2, z: n.z },
      { x: n.x1 - w / 2, z: n.z },
      { x: n.x, z: n.z2 + d / 2 },
      { x: n.x, z: n.z1 - d / 2 }
    );
  }
  // Closest to the building's centre of mass first, so the plan grows compactly.
  const cx0 = norms.reduce((s, n) => s + n.x, 0) / norms.length;
  const cz0 = norms.reduce((s, n) => s + n.z, 0) / norms.length;
  candidates.sort(
    (a, b) =>
      Math.hypot(a.x - cx0, a.z - cz0) - Math.hypot(b.x - cx0, b.z - cz0)
  );
  for (const c of candidates) {
    const sx = snapTo(c.x - w / 2) + w / 2;
    const sz = snapTo(c.z - d / 2) + d / 2;
    if (!collides(sx, sz)) return { x: r3(sx), z: r3(sz) };
  }
  const maxX = Math.max(...norms.map((n) => n.x2));
  return { x: r3(maxX + 0.5 + w / 2), z: 0 };
}

// Next "Unit 1NN" style label for a floor.
export function nextUnitLabel(rooms, floor) {
  let maxSeq = 0;
  for (const r of rooms) {
    if ((Number(r.floor) || 1) !== floor) continue;
    if (r.element_type && r.element_type !== "unit") continue;
    const m = String(r.unit_label || "").match(/(\d+)\s*$/);
    if (m) maxSeq = Math.max(maxSeq, parseInt(m[1], 10) % 100);
  }
  return `Unit ${floor}${String(maxSeq + 1).padStart(2, "0")}`;
}

// ─── From the database to the studio and back ────────────────────────────────

/** The part of a stored unit the studio works on, with missing fields filled in. */
export function toEditorRoom(unit) {
  const room = {
    id: unit.id,
    x: unit.x ?? 0,
    z: unit.z ?? 0,
    width: unit.width ?? 2.6,
    depth: unit.depth ?? 3.2,
    bounds: Array.isArray(unit.bounds) ? unit.bounds : null,
    rotation: unit.rotation || 0,
  };
  for (const [field, fallback] of Object.entries(FIELD_DEFAULTS)) {
    room[field] = unit[field] || fallback;
  }
  room.floor = Number(room.floor) || 1;
  return room;
}

const pick = (room, fields) => Object.fromEntries(fields.map((f) => [f, room[f] ?? null]));

// Unlike normalizeSpace() this does not round, so small size changes are not lost.
function corners(room) {
  if (Array.isArray(room.bounds) && room.bounds.length === 4) return room.bounds.map(Number);
  const turned = Math.abs((((Number(room.rotation) || 0) % 180) + 180) % 180 - 90) < 15;
  const w = Number(turned ? room.depth : room.width) || 0;
  const d = Number(turned ? room.width : room.depth) || 0;
  const x = Number(room.x) || 0;
  const z = Number(room.z) || 0;
  return [x - w / 2, z - d / 2, x + w / 2, z + d / 2];
}

const sameFootprint = (a, b) => {
  const cb = corners(b);
  return corners(a).every((v, i) => Math.abs(v - cb[i]) < 0.002);
};

function changedFields(before, after) {
  return Object.keys(FIELD_DEFAULTS).filter((f) => (before[f] ?? null) !== (after[f] ?? null));
}

/** What has to be written to turn the rooms the studio opened with into the current ones. */
export function layoutChanges(startRooms, rooms) {
  const startById = new Map(startRooms.map((r) => [r.id, r]));
  const creates = [];
  const updates = [];
  for (const room of rooms) {
    const start = startById.get(room.id);
    if (!start) {
      const hasTenant = !!room.tenant;
      creates.push({
        id: room.id,
        data: {
          ...pick(room, [...Object.keys(FIELD_DEFAULTS), ...GEOMETRY_FIELDS]),
          floor: Number(room.floor) || 1,
          rotation: room.rotation || 0,
          status: hasTenant && room.status ? room.status : hasTenant ? "occupied" : "vacant",
          monthly_rent: Number(room.monthly_rent) || 0,
          tenant: room.tenant || null,
        },
      });
      continue;
    }
    if (start === room) continue;
    const data = pick(room, changedFields(start, room));
    if (!sameFootprint(start, room)) Object.assign(data, pick(room, GEOMETRY_FIELDS));
    if (Object.keys(data).length > 0) updates.push({ id: room.id, data });
  }
  const kept = new Set(rooms.map((r) => r.id));
  return { creates, updates, deletes: startRooms.map((r) => r.id).filter((id) => !kept.has(id)) };
}

/** Whether deleting this unit would take a tenant or past bills with it. */
export function unitRecords(unit) {
  const status = String(unit?.status || "vacant");
  const bills = unit?.payment_history?.length || 0;
  const pastTenants = unit?.past_tenancies?.length || (unit?.last_tenant ? 1 : 0);
  return {
    occupied: !!unit?.tenant || status === "occupied" || status === "overdue",
    hasHistory: bills > 0 || pastTenants > 0,
    bills,
    pastTenants,
  };
}

/**
 * Names the edit between two undo snapshots ({ rooms, architecture }), so that typing "12.5"
 * is one undo step but two different edits never are.
 * null = nothing changed; { key: null } = always its own step.
 */
export function describeEdit(prev, next) {
  const archFields = [...new Set([...Object.keys(prev.architecture || {}), ...Object.keys(next.architecture || {})])].filter(
    (k) => JSON.stringify(prev.architecture?.[k] ?? null) !== JSON.stringify(next.architecture?.[k] ?? null)
  );
  if (prev.rooms === next.rooms) {
    return archFields.length ? { key: `building:${archFields.join()}` } : null;
  }
  const before = new Map(prev.rooms.map((r) => [r.id, r]));
  if (prev.rooms.length !== next.rooms.length || next.rooms.some((r) => !before.has(r.id))) return { key: null };

  const edits = next.rooms.flatMap((room) => {
    const old = before.get(room.id);
    if (old === room) return [];
    const fields = changedFields(old, room);
    if (!sameFootprint(old, room)) {
      const a = corners(old);
      const b = corners(room);
      const wider = Math.abs(b[2] - b[0] - (a[2] - a[0])) > 0.002;
      const deeper = Math.abs(b[3] - b[1] - (a[3] - a[1])) > 0.002;
      fields.push(wider && deeper ? "turn" : wider ? "width" : deeper ? "depth" : "position");
    }
    return fields.length ? [{ id: room.id, fields }] : [];
  });
  if (edits.length === 0) return archFields.length ? { key: `building:${archFields.join()}` } : null;
  if (edits.length > 1 || archFields.length || edits[0].fields.length > 1 || edits[0].fields[0] === "turn") {
    return { key: null };
  }
  return { key: `${edits[0].id}:${edits[0].fields[0]}` };
}

// ─── Dragging ────────────────────────────────────────────────────────────────

const MAGNET = 0.25;

/**
 * Where a dragged room lands. The distance moved is snapped, not the position: rooms off the
 * grid (3.2 m deep, most templates) would otherwise jump sideways out of their row. An edge
 * close to a neighbour's edge sticks to it.
 */
export function dragTarget(startRoom, others, cx, cz, step = GRID) {
  const start = normalizeSpace(startRoom);
  const neighbours = others
    .filter((r) => r.id !== startRoom.id && (Number(r.floor) || 1) === start.floor)
    .map(normalizeSpace);

  const along = (centre, from, size, lo, hi, near) => {
    if (snapTo(centre - from, step) === 0) return from;
    let best = null;
    for (const n of neighbours.filter(near)) {
      for (const edge of [n[lo], n[hi]]) {
        for (const candidate of [edge - size / 2, edge + size / 2]) {
          const gap = Math.abs(candidate - centre);
          if (gap <= MAGNET && (best === null || gap < Math.abs(best - centre))) best = candidate;
        }
      }
    }
    return best ?? from + snapTo(centre - from, step);
  };

  // Only rooms next to or in line with the dragged one attract it.
  const reach = 0.6;
  const x = along(cx, start.x, start.width, "x1", "x2", (n) => n.z1 < cz + start.depth / 2 + reach && n.z2 > cz - start.depth / 2 - reach);
  const z = along(cz, start.z, start.depth, "z1", "z2", (n) => n.x1 < x + start.width / 2 + reach && n.x2 > x - start.width / 2 - reach);
  return { x: r3(x), z: r3(z) };
}

// ─── Copies ──────────────────────────────────────────────────────────────────

// Only the room itself is copied: never the tenant, the bills or the tenants before.
const blankCopy = (room) => ({
  ...pick(room, [...Object.keys(FIELD_DEFAULTS), ...GEOMETRY_FIELDS]),
  monthly_rent: room.monthly_rent || 0,
  tenant: null,
  status: "vacant",
});

/** Copy of `room` in free space on `floor` (default: same floor). makeId gives the new id. */
export function duplicateRoom(room, rooms, { floor, label, makeId }) {
  const targetFloor = floor ?? (Number(room.floor) || 1);
  const n = normalizeSpace(room);
  const spot = findFreeSpot(rooms, targetFloor, n.width, n.depth);
  return {
    ...fromCenter(blankCopy(room), spot.x, spot.z, n.width, n.depth),
    id: makeId(),
    floor: targetFloor,
    unit_label: label ?? `${room.unit_label || "Room"} copy`,
  };
}

/** Clones every room on `fromFloor` onto `toFloor` at the same x/z (stacked floors). */
export function copyFloor(rooms, fromFloor, toFloor, makeId) {
  return rooms
    .filter((r) => (Number(r.floor) || 1) === fromFloor)
    .map((r) => ({
      ...blankCopy(r),
      id: makeId(),
      floor: toFloor,
      unit_label: String(r.unit_label || "Room").replace(
        /(\d)(\d{2})\s*$/,
        (_, _f, seq) => `${toFloor}${seq}`
      ),
    }));
}
