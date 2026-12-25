// Run with: node --test tests/unit/memoryFirestore.test.mjs
process.env.TZ = "Asia/Manila"; // before any Date is used, whatever the machine is set to
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  collection, collectionGroup, doc, query, where, orderBy, limit, onSnapshot, addDoc, setDoc, updateDoc,
  deleteDoc, getDoc, getDocs, writeBatch, runTransaction, serverTimestamp, deleteField, increment,
  arrayUnion, arrayRemove, loadSampleData, resetSampleData, watchDemoWrites,
} from "../../src/lib/demo/memoryFirestore.js";
import { buildSampleData } from "../../src/lib/demo/seed.js";
import { unitStanding, unitBalance, unpaidStatements, isRentable, rentRoll, leaseDaysLeft } from "../../src/lib/finance.js";

const db = { app: "the real database object, which must be ignored" };
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const labels = (snapshot) => snapshot.docs.map((d) => d.data().label);

beforeEach(() => loadSampleData(() => ({
  "buildings/b1": { user_id: "me", name: "One" },
  "buildings/b2": { user_id: "you", name: "Two" },
  "buildings/b1/units/u1": { user_id: "me", label: "101", rent: 100, tenant: { name: "Ana", notes: "x" }, tags: ["a"] },
  "buildings/b1/units/u2": { user_id: "me", label: "102", rent: 300 },
  "buildings/b2/units/u3": { user_id: "you", label: "201", rent: 200 },
})));

test("references know their id, path and parents", () => {
  const unit = doc(db, "buildings", "b1", "units", "u1");
  assert.equal(unit.id, "u1");
  assert.equal(unit.path, "buildings/b1/units/u1");
  assert.equal(unit.parent.parent.id, "b1");
  assert.equal(doc(collection(db, "buildings"), "b9").path, "buildings/b9");
  const [a, b] = [doc(collection(db, "staff")), doc(collection(db, "staff"))];
  assert.equal(a.id.length, 20);
  assert.notEqual(a.id, b.id);
  assert.throws(() => doc(db, "buildings"), { code: "invalid-argument" });
  assert.throws(() => doc(db, "buildings", ""), { code: "invalid-argument" });
});

test("collection group queries find units of every building", async () => {
  const mine = await getDocs(query(collectionGroup(db, "units"), where("user_id", "==", "me")));
  assert.deepEqual(labels(mine), ["101", "102"]);
  assert.equal(mine.docs[0].ref.parent.parent.id, "b1");
  assert.equal((await getDocs(collection(db, "buildings"))).size, 2);
});

test("filters, order and limit", async () => {
  const units = collectionGroup(db, "units");
  assert.deepEqual(labels(await getDocs(query(units, where("rent", ">", 100), orderBy("rent", "desc")))), ["102", "201"]);
  assert.deepEqual(labels(await getDocs(query(units, orderBy("rent"), limit(1)))), ["101"]);
  assert.deepEqual(labels(await getDocs(query(units, where("label", "in", ["201", "999"])))), ["201"]);
  assert.deepEqual(labels(await getDocs(query(units, where("tags", "array-contains", "a")))), ["101"]);
  assert.deepEqual(labels(await getDocs(query(units, where("tenant.name", "==", "Ana")))), ["101"]);
  // Like the real database: a record without the field does not match "not equal"
  assert.deepEqual(labels(await getDocs(query(units, where("tags", "!=", "zzz")))), ["101"]);
});

test("live lists report first the current rows, then every change, and stop when told", async () => {
  const seen = [];
  const stop = onSnapshot(
    query(collection(db, "buildings", "b1", "units")), { includeMetadataChanges: true },
    (s) => seen.push([labels(s), s.docChanges().map((c) => c.type), s.metadata.fromCache])
  );
  assert.equal(seen.length, 0, "nothing arrives during the call itself");
  await settle();
  const added = await addDoc(collection(db, "buildings", "b1", "units"), { label: "103" });
  await updateDoc(added, { label: "103b" });
  await updateDoc(doc(db, "buildings", "b2"), { name: "Elsewhere" });
  await deleteDoc(added);
  stop();
  await addDoc(collection(db, "buildings", "b1", "units"), { label: "104" });
  assert.deepEqual(seen.map(([, types]) => types), [["added", "added"], ["added"], ["modified"], ["removed"]]);
  assert.ok(seen.every(([, , fromCache]) => fromCache === false));
});

test("a live record says when it is gone, and a stopped listener never fires", async () => {
  const seen = [];
  const ref = doc(db, "buildings", "b1");
  onSnapshot(ref, (s) => seen.push(s.exists() ? s.data().name : null));
  const stop = onSnapshot(ref, () => assert.fail("was stopped before the first delivery"));
  stop();
  await settle();
  await deleteDoc(ref);
  assert.deepEqual(seen, ["One", null]);
});

test("screens can't change stored records by accident", async () => {
  const ref = doc(db, "buildings", "b1", "units", "u1");
  const input = { tenant: { name: "Ben" } };
  await updateDoc(ref, input);
  input.tenant.name = "changed later";
  (await getDoc(ref)).data().tenant.name = "changed too";
  assert.equal((await getDoc(ref)).data().tenant.name, "Ben");
});

test("update changes only the named fields and refuses missing records and undefined", async () => {
  const ref = doc(db, "buildings", "b1", "units", "u1");
  await updateDoc(ref, { "tenant.name": "Cely", rent: increment(50), tags: arrayUnion("a", "b") });
  assert.deepEqual((await getDoc(ref)).data(), {
    user_id: "me", label: "101", rent: 150, tenant: { name: "Cely", notes: "x" }, tags: ["a", "b"],
  });
  await updateDoc(ref, { tenant: deleteField(), tags: arrayRemove("a") });
  assert.equal((await getDoc(ref)).data().tenant, undefined);
  assert.deepEqual((await getDoc(ref)).data().tags, ["b"]);
  await assert.rejects(updateDoc(doc(db, "buildings", "nope"), { a: 1 }), { code: "not-found" });
  await assert.rejects(updateDoc(ref, { rent: undefined }), { code: "invalid-argument" });
  assert.equal((await getDoc(ref)).data().rent, 150);
});

test("set replaces, set with merge keeps the rest", async () => {
  const ref = doc(db, "users", "me");
  await setDoc(ref, { name: "Me", prefs: { a: 1 }, at: serverTimestamp() });
  await setDoc(ref, { prefs: { b: 2 } }, { merge: true });
  const stored = (await getDoc(ref)).data();
  assert.deepEqual(stored.prefs, { a: 1, b: 2 });
  assert.ok(Math.abs(stored.at.toDate() - new Date()) < 5000);
  await setDoc(ref, { name: "New" });
  assert.deepEqual((await getDoc(ref)).data(), { name: "New" });
});

test("a batch is all or nothing and shows up as one change", async () => {
  let events = 0;
  onSnapshot(collection(db, "buildings", "b1", "units"), () => { events++; });
  await settle();
  const bad = writeBatch(db);
  bad.delete(doc(db, "buildings", "b1", "units", "u1"));
  bad.update(doc(db, "buildings", "b1", "units", "ghost"), { rent: 1 });
  await assert.rejects(bad.commit(), { code: "not-found" });
  assert.equal((await getDoc(doc(db, "buildings", "b1", "units", "u1"))).exists(), true);
  assert.equal(events, 1);

  const good = writeBatch(db);
  good.set(doc(db, "buildings", "b1", "units", "u4"), { label: "104" });
  good.update(doc(db, "buildings", "b1", "units", "u4"), { rent: 5 });
  good.delete(doc(db, "buildings", "b1", "units", "u1"));
  await good.commit();
  assert.equal(events, 2);
  assert.deepEqual((await getDoc(doc(db, "buildings", "b1", "units", "u4"))).data(), { label: "104", rent: 5 });
});

test("transactions at the same moment both count", async () => {
  const ref = doc(db, "buildings", "b1", "units", "u2");
  const add = () => runTransaction(db, async (tx) => {
    const { rent } = (await tx.get(ref)).data();
    await settle();
    tx.update(ref, { rent: rent + 1 });
    return "done";
  });
  assert.deepEqual(await Promise.all([add(), add(), add()]), ["done", "done", "done"]);
  assert.equal((await getDoc(ref)).data().rent, 303);
  await assert.rejects(runTransaction(db, async (tx) => {
    tx.delete(ref);
    throw new Error("changed my mind");
  }), /changed my mind/);
  assert.equal((await getDoc(ref)).exists(), true);
});

test("reset brings the sample data back and tells open screens", async () => {
  const seen = [];
  onSnapshot(doc(db, "buildings", "b1"), (s) => seen.push(s.data()?.name));
  await settle();
  await updateDoc(doc(db, "buildings", "b1"), { name: "Renamed" });
  resetSampleData();
  assert.deepEqual(seen, ["One", "Renamed", "One"]);
});

test("the demo bar is told which record changed", async () => {
  const seen = [];
  const stop = watchDemoWrites((c) => seen.push([c.path, c.before?.name, c.after?.name]));
  await updateDoc(doc(db, "buildings", "b1"), { name: "Renamed" });
  stop();
  await deleteDoc(doc(db, "buildings", "b1"));
  assert.deepEqual(seen, [["buildings/b1", "One", "Renamed"]]);
});

// ─── Sample data ──────────────────────────────────────────────────────────────

// Days on which month arithmetic usually goes wrong
const DAYS = ["2026-12-25", "2027-01-01", "2027-02-28", "2028-02-29", "2027-03-31", "2027-05-04", "2027-05-31"];

test("the sample data shows every kind of tenant on any day of the year", async () => {
  for (const day of DAYS) {
    const [y, m, d] = day.split("-").map(Number);
    const records = buildSampleData(new Date(y, m - 1, d, 0, 30));
    const units = Object.entries(records).filter(([path]) => path.includes("/units/")).map(([, u]) => u);
    const rentable = units.filter(isRentable);
    const count = (standing) => rentable.filter((u) => unitStanding(u, day) === standing).length;
    assert.deepEqual([count("vacant"), count("overdue"), count("due")], [6, 5, 7], day);
    assert.equal(rentRoll(rentable).unitCount, 48, day);
    rentable.filter((u) => u.status === "overdue").forEach((u) => assert.ok(unitBalance(u, day) > 0));
    assert.ok(rentable.some((u) => leaseDaysLeft(u, day) < 0) && rentable.some((u) => leaseDaysLeft(u, day) === 18), day);
    // No bill twice, and nobody paid in the future
    units.forEach((u) => {
      assert.equal(new Set(u.payment_history.map((s) => s.id)).size, u.payment_history.length);
      u.payment_history.forEach((s) => assert.ok(s.date_paid <= day, `${s.date_paid} on ${day}`));
      unpaidStatements(u, day).forEach((s) => assert.ok(s.due_date));
    });
  }
});

test("the sample data can be stored as it is, and links point to records that exist", async () => {
  const records = buildSampleData();
  loadSampleData(() => records);
  const batch = writeBatch(db);
  Object.entries(records).forEach(([path, data]) => batch.set(doc(db, path), data)); // refuses undefined
  await batch.commit();
  Object.values(records).forEach((r) => {
    if (r.building_id) assert.ok(records[`buildings/${r.building_id}`]);
    if (r.unit_id && r.unit_id !== "common_area") assert.ok(records[`buildings/${r.building_id}/units/${r.unit_id}`], r.unit_id);
    if (r.staff_id) assert.ok(records[`staff/${r.staff_id}`]);
    if (r.assigned_staff_id) assert.ok(records[`staff/${r.assigned_staff_id}`]);
  });
});
