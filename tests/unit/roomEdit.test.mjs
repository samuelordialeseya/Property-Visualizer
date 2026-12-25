// Run with: npm run test:unit
import test from "node:test";
import assert from "node:assert/strict";
import {
  copyFloor, describeEdit, dragTarget, duplicateRoom, layoutChanges, moveRoom, resizeRoom, rotateRoom90, toEditorRoom, unitRecords,
} from "../../src/lib/roomEdit.js";
import { compileBuildingRoofs, fitRoofsToRooms, normalizeSpace, repairStoredRoofs } from "../../src/lib/buildingGeometry.js";
import { ARCHITECTURAL_PRESETS, parseAgentBlueprintJSON } from "../../src/lib/architecturalPresets.js";

const stored = (patch = {}) => ({
  id: "u1", unit_label: "Unit 101", floor: 1, x: 0, z: 0, width: 3, depth: 3.2,
  status: "occupied", monthly_rent: 7000, tenant: { name: "Ana" },
  payment_history: [{ id: "b1" }], past_tenancies: [{ tenant: { name: "Ben" } }],
  ...patch,
});
let n = 0;
const makeId = () => `new${++n}`;
const replace = (rooms, id, fn) => rooms.map((r) => (r.id === id ? fn(r) : r));

test("opening and saving without edits writes nothing, also for old units with missing fields", () => {
  const start = [stored(), { id: "old", unit_label: "Old", rotation: 90 }].map(toEditorRoom);
  assert.deepEqual(layoutChanges(start, start.map((r) => ({ ...r }))), { creates: [], updates: [], deletes: [] });
});

test("moving a room writes its whole geometry and nothing about the tenant", () => {
  const start = [stored(), stored({ id: "u2", x: 4 })].map(toEditorRoom);
  const { creates, updates, deletes } = layoutChanges(start, replace(start, "u1", (r) => moveRoom(r, 0.5, 0)));
  assert.equal(creates.length + deletes.length, 0);
  assert.equal(updates.length, 1);
  assert.deepEqual(updates[0], {
    id: "u1",
    data: { x: 0.5, z: 0, width: 3, depth: 3.2, rotation: 0, bounds: [-1, -1.6, 2, 1.6] },
  });
});

test("a colour change writes only the colour; moving back writes nothing", () => {
  const start = [toEditorRoom(stored())];
  const painted = [{ ...start[0], wall_color: "#ffffff" }];
  assert.deepEqual(layoutChanges(start, painted).updates, [{ id: "u1", data: { wall_color: "#ffffff" } }]);
  assert.deepEqual(layoutChanges(start, [moveRoom(moveRoom(start[0], 1, 0), -1, 0)]).updates, []);
});

test("the editor copy has no tenant, status, rent or payments", () => {
  const room = toEditorRoom(stored());
  for (const field of ["tenant", "status", "monthly_rent", "payment_history", "past_tenancies", "ref"]) {
    assert.equal(field in room, false, field);
  }
});

test("new rooms keep their id across saves and start vacant", () => {
  const start = [toEditorRoom(stored())];
  const copy = duplicateRoom({ ...stored(), last_tenant: { name: "Ben" } }, start, { makeId });
  const first = layoutChanges(start, [...start, copy]);
  const second = layoutChanges(start, [...start, copy]);
  assert.deepEqual(first, second);
  const { id, data } = first.creates[0];
  assert.equal(id, copy.id);
  assert.equal(data.tenant, null);
  assert.equal(data.status, "vacant");
  assert.equal(data.monthly_rent, 7000);
  for (const field of ["payment_history", "past_tenancies", "last_tenant"]) assert.equal(field in data, false, field);
});

test("copying a floor stacks it and renumbers, without tenants", () => {
  const [copy] = copyFloor([stored()], 1, 2, makeId);
  assert.equal(copy.floor, 2);
  assert.equal(copy.unit_label, "Unit 201");
  assert.equal(copy.tenant, null);
  assert.equal("payment_history" in copy, false);
});

test("removed rooms are reported as deletes", () => {
  const start = [stored(), stored({ id: "u2" })].map(toEditorRoom);
  assert.deepEqual(layoutChanges(start, [start[0]]).deletes, ["u2"]);
});

test("unitRecords protects tenants and history", () => {
  assert.equal(unitRecords(stored()).occupied, true);
  assert.equal(unitRecords({ status: "overdue" }).occupied, true);
  const vacated = unitRecords({ status: "vacant", tenant: null, payment_history: [], past_tenancies: [{}] });
  assert.deepEqual([vacated.occupied, vacated.hasHistory], [false, true]);
  const fresh = unitRecords({ status: "vacant" });
  assert.deepEqual([fresh.occupied, fresh.hasHistory], [false, false]);
  assert.equal(unitRecords(undefined).occupied, false);
});

test("undo steps: typing merges, different edits do not", () => {
  const rooms = [toEditorRoom(stored()), toEditorRoom(stored({ id: "u2", x: 4 }))];
  const architecture = { roof_type: "gable" };
  const a = { rooms, architecture };
  const key = (next) => describeEdit(a, next)?.key;
  const w1 = { rooms: replace(rooms, "u1", (r) => resizeRoom(r, { width: 4 })), architecture };
  const w2 = { rooms: replace(w1.rooms, "u1", (r) => resizeRoom(r, { width: 4.5 })), architecture };
  assert.equal(key(w1), "u1:width");
  assert.equal(describeEdit(w1, w2).key, "u1:width");
  assert.equal(key({ rooms: replace(rooms, "u1", (r) => moveRoom(r, 1, 0)), architecture }), "u1:position");
  assert.equal(key({ rooms: replace(rooms, "u2", (r) => moveRoom(r, 1, 0)), architecture }), "u2:position");
  assert.equal(key({ rooms: replace(rooms, "u1", rotateRoom90), architecture }), null);
  assert.equal(key({ rooms: [rooms[0]], architecture }), null);
  assert.equal(key({ rooms, architecture: { roof_type: "hip" } }), "building:roof_type");
  assert.equal(describeEdit(a, { rooms: rooms.map((r) => ({ ...r })), architecture: { ...architecture } }), null);
});

test("dragging sideways keeps the row, and edges stick to a neighbour", () => {
  const room = toEditorRoom(stored({ x: -1.5 }));
  assert.deepEqual(dragTarget(room, [room], -1.05, 0.2), { x: -1, z: 0 });
  const neighbour = toEditorRoom(stored({ id: "u2", x: 4.17 })); // left edge at 2.67
  const near = dragTarget(room, [room, neighbour], 1.0, 0);
  assert.ok(Math.abs(near.x + 1.5 - normalizeSpace(neighbour).x1) < 0.001, `edge at ${near.x + 1.5}`);
  assert.equal(near.z, 0);
  const upstairs = { ...neighbour, floor: 2 };
  assert.equal(dragTarget(room, [room, upstairs], 1.0, 0).x, 1);
});

test("gable roof is high in the middle and low at the edges, along both axes", () => {
  for (const [width, depth] of [[8, 4], [4, 8]]) {
    const [roof] = compileBuildingRoofs({ architecture: { roof_type: "gable" } }, [{ id: "a", x: 0, z: 0, width, depth }], 1, 2.6);
    const pos = roof.roofDeckGeo.getAttribute("position");
    const heights = { ridge: [], eave: [] };
    for (let i = 0; i < pos.count; i++) {
      const across = Math.abs(width > depth ? pos.getZ(i) : pos.getX(i));
      if (across < 0.2) heights.ridge.push(pos.getY(i));
      if (across > 2.2) heights.eave.push(pos.getY(i));
    }
    assert.ok(Math.min(...heights.ridge) > Math.max(...heights.eave) + 1);
  }
});

test("roof finish changes the roof colour, ribbed metal keeps the stored one", () => {
  const color = (architecture) =>
    compileBuildingRoofs({ architecture: { roof_type: "hip", ...architecture } }, [{ id: "a", x: 0, z: 0 }], 1)[0].color;
  assert.notEqual(color({ roof_material: "clay_tile" }), color({}));
  const roofs = [{ type: "hip", floor: 1, bounds: [-2, -2, 2, 2], color: "#123456" }];
  assert.equal(color({ roofs }), "#123456");
  assert.equal(color({ roofs, roof_material: "metal_rib" }), "#123456");
});

test("template roofs cover their rooms untouched, moved, and with a floor on top", () => {
  for (const preset of ARCHITECTURAL_PRESETS) {
    const rooms = preset.generateRooms();
    const { roofs } = preset.architecture;
    assert.equal(repairStoredRoofs(roofs, rooms), roofs, `${preset.id} should not need repair`);
    assert.equal(fitRoofsToRooms(roofs, rooms, rooms), roofs);

    const moved = fitRoofsToRooms(roofs, rooms, rooms.map((r) => moveRoom(r, 8, 0)));
    moved.forEach((zone, i) => assert.ok(Math.abs(zone.bounds[0] - roofs[i].bounds[0] - 8) < 0.05, preset.id));

    const top = Math.max(...rooms.map((r) => r.floor));
    const taller = [...rooms, ...copyFloor(rooms, top, top + 1, makeId)];
    for (const fitted of [fitRoofsToRooms(roofs, rooms, taller), repairStoredRoofs(roofs, taller)]) {
      const main = fitted.filter((_, i) => roofs[i].floor === top);
      assert.ok(main.length > 0 && main.every((zone) => zone.floor === top + 1), preset.id);
    }
  }
});

test("a new top-floor room beside the roof is covered; a deleted porch takes its roof along", () => {
  const house = ARCHITECTURAL_PRESETS.find((p) => p.id === "house_duplex_2f");
  const rooms = house.generateRooms();
  const { roofs } = house.architecture;
  const extra = { id: "x", floor: 2, x: 8, z: 0, width: 3, depth: 3 };
  assert.ok(fitRoofsToRooms(roofs, rooms, [...rooms, extra])[0].bounds[2] >= 9.5);
  const withoutPorch = rooms.filter((r) => r.element_type !== "porch");
  assert.equal(fitRoofsToRooms(roofs, rooms, withoutPorch).length, 1);
});

test("a pasted blueprint accepts number ids and ignores a tenant that is only text", () => {
  const { rooms } = parseAgentBlueprintJSON(JSON.stringify({ rooms: [{ id: 7, unit_label: "A", tenant: "Ana" }] }));
  assert.equal(rooms.length, 1);
  assert.equal(rooms[0].tenant, null);
});
