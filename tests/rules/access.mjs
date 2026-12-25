// Who may read and write what, checked against the real rules files.
import * as F from "firebase/firestore";
import * as S from "firebase/storage";
import { ADMIN_UID, plant, createLogin, connect, allowed, denied, finish } from "./helpers.mjs";

const { doc, collection, collectionGroup, query, where, getDoc, getDocs, setDoc, updateDoc, deleteDoc, addDoc, writeBatch, runTransaction, serverTimestamp, Bytes } = F;
const strict = process.env.PV_RULES_VARIANT !== "transition";
const NOW = "2026-01-10T00:00:00.000Z";

const V = "victim", O = "other", N = "nobody", X = "suspended", W = "weird";
for (const uid of [V, O, N, X, W, ADMIN_UID]) await createLogin(uid);
for (const uid of [V, O]) await plant(`members/${uid}`, { status: "active", name: uid });
await plant(`members/${X}`, { status: "suspended", name: X });
await plant(`members/${W}`, { name: "no status field" });

const PROPERTY = (uid) => `${uid}_b1`;
for (const uid of [V, O, N, X, W]) {
  const b = PROPERTY(uid);
  await plant(`buildings/${b}`, { name: "Sampaguita", user_id: uid, created_at: NOW, floors: 1 });
  for (const u of ["u1", "u2"]) {
    await plant(`buildings/${b}/units/${u}`, { unit_label: u, user_id: uid, buildingId: b, status: "occupied", tenant: { name: "Private" }, payment_history: [{ id: "2026-1", is_paid: false }] });
  }
  await plant(`buildings/${b}/documents/d1`, { title: "Land title", file_url: "https://example.com/a.pdf" });
  await plant(`buildings/${b}/files/f1`, { name: "a.jpg", content_type: "image/jpeg", size: 3, chunk_count: 1, complete: true, created_at: NOW });
  await plant(`staff/${uid}_s1`, { user_id: uid, name: "Pedro", petty_cash_balance: 0, assigned_properties: [b] });
  await plant(`errands/${uid}_e1`, { user_id: uid, staff_id: `${uid}_s1`, amount: 1, date: "2026-12-01" });
  await plant(`maintenance/${uid}_m1`, { user_id: uid, building_id: b, title: "Leak" });
  await plant(`users/${uid}`, { manager_name: uid });
}
await plant("inquiries/i1", { name: "Ana", contact: "0917", buildings: "2", message: "Hi", status: "new" });

const victim = await connect("victim", V);
const other = await connect("other", O);
const nobody = await connect("nobody", N);
const suspended = await connect("suspended", X);
const weird = await connect("weird", W);
const admin = await connect("admin", ADMIN_UID);
const visitor = await connect("visitor", null);

const recordsOf = (uid) => {
  const b = PROPERTY(uid);
  return {
    building: ["buildings", b], unit: ["buildings", b, "units", "u1"], document: ["buildings", b, "documents", "d1"],
    file: ["buildings", b, "files", "f1"], chunk: ["buildings", b, "files", "f1", "chunks", "0"],
    staff: ["staff", `${uid}_s1`], errand: ["errands", `${uid}_e1`], ticket: ["maintenance", `${uid}_m1`], profile: ["users", uid],
  };
};
// The exact queries in src/hooks/useFirestore.js and src/lib/fileStore.js
const appQueries = (db, uid, b = PROPERTY(uid)) => ({
  useBuildings: query(collection(db, "buildings"), where("user_id", "==", uid)),
  useAllUnits: query(collectionGroup(db, "units"), where("user_id", "==", uid)),
  useBuildingUnits: query(collection(db, "buildings", b, "units")),
  usePropertyDocuments: query(collection(db, "buildings", b, "documents")),
  useStaff: query(collection(db, "staff"), where("user_id", "==", uid)),
  useStaffErrands: query(collection(db, "errands"), where("user_id", "==", uid), where("staff_id", "==", `${uid}_s1`)),
  useMaintenanceTickets: query(collection(db, "maintenance"), where("building_id", "==", b), where("user_id", "==", uid)),
  allErrands: query(collection(db, "errands"), where("user_id", "==", uid)),
  allTickets: query(collection(db, "maintenance"), where("user_id", "==", uid)),
  files: collection(db, "buildings", b, "files"),
});

// ── Everybody who must be kept out of the victim's account, or of the app entirely ──
const outsiders = [["another client", other, V], ["visitor", visitor, V], ["non-member", nobody, V], ["suspended client", suspended, V], ["admin's look-alike without status", weird, V]];
if (strict) outsiders.push(["non-member, own data", nobody, N], ["suspended client, own data", suspended, X], ["member without status, own data", weird, W]);
for (const [who, c, target] of outsiders) {
  for (const [what, path] of Object.entries(recordsOf(target))) {
    const r = doc(c.db, ...path);
    await denied(`${who}: read ${what}`, () => getDoc(r));
    await denied(`${who}: update ${what}`, () => updateDoc(r, { note: "x" }));
    await denied(`${who}: replace ${what}`, () => setDoc(r, { user_id: c.uid || "x", created_at: NOW, n: 0, data: Bytes.fromUint8Array(new Uint8Array(3)) }));
    await denied(`${who}: delete ${what}`, () => deleteDoc(r));
  }
  for (const [what, q] of Object.entries(appQueries(c.db, target))) await denied(`${who}: query ${what}`, () => getDocs(q));
}
for (const name of ["buildings", "staff", "errands", "maintenance", "users", "members", "inquiries"]) {
  await denied(`another client: list every ${name}`, () => getDocs(collection(other.db, name)));
}
for (const name of ["units", "documents", "files", "chunks"]) {
  await denied(`another client: list every ${name}`, () => getDocs(collectionGroup(other.db, name)));
}

// ── A new login can do nothing until the owner approves it ──
if (strict) {
  await denied("non-member: create a building", () => addDoc(collection(nobody.db, "buildings"), { user_id: N, name: "x", created_at: NOW }));
  await denied("non-member: create staff", () => addDoc(collection(nobody.db, "staff"), { user_id: N, name: "x" }));
  await denied("suspended client: create an errand", () => addDoc(collection(suspended.db, "errands"), { user_id: X, staff_id: "s" }));
  await denied("suspended client: write own profile", () => setDoc(doc(suspended.db, "users", X), { manager_name: "x" }));
}
await allowed("non-member: see that there is no approval", () => getDoc(doc(nobody.db, "members", N)));
await allowed("client: read own approval", () => getDoc(doc(victim.db, "members", V)));
await denied("client: read someone else's approval", () => getDoc(doc(other.db, "members", V)));
await denied("non-member: approve themselves", () => setDoc(doc(nobody.db, "members", N), { status: "active" }));
await denied("suspended client: reactivate themselves", () => updateDoc(doc(suspended.db, "members", X), { status: "active" }));
await denied("client: approve a friend", () => setDoc(doc(other.db, "members", N), { status: "active" }));
await denied("client: delete own approval", () => deleteDoc(doc(other.db, "members", O)));

// ── Moving records between accounts ──
const vb = PROPERTY(V);
await denied("take over a unit by stamping it", () => updateDoc(doc(other.db, "buildings", vb, "units", "u2"), { user_id: O }));
await denied("plant a unit in another building", () => setDoc(doc(other.db, "buildings", vb, "units", "planted"), { user_id: O }));
await denied("plant a unit naming the victim", () => setDoc(doc(other.db, "buildings", vb, "units", "planted"), { user_id: V }));
await denied("plant a document", () => setDoc(doc(other.db, "buildings", vb, "documents", "planted"), { title: "x" }));
await denied("plant a file", () => setDoc(doc(other.db, "buildings", vb, "files", "planted"), { name: "a", content_type: "image/png", size: 1, chunk_count: 1, complete: true, created_at: NOW }));
await denied("write units outside a building", () => setDoc(doc(other.db, "junk", "a", "units", "b"), { user_id: O }));
await denied("stamp own unit with the victim's id", () => updateDoc(doc(other.db, "buildings", PROPERTY(O), "units", "u1"), { user_id: V }));
await denied("ticket on another building", () => addDoc(collection(other.db, "maintenance"), { user_id: O, building_id: vb }));
for (const [name, id] of [["buildings", PROPERTY(O)], ["staff", `${O}_s1`], ["errands", `${O}_e1`], ["maintenance", `${O}_m1`]]) {
  await denied(`create ${name} for the victim`, () => addDoc(collection(other.db, name), { user_id: V, created_at: NOW, building_id: vb }));
  await denied(`hand own ${name} to the victim`, () => updateDoc(doc(other.db, name, id), { user_id: V }));
}
await denied("one batch: take a building, then add a room", () => {
  const batch = writeBatch(other.db);
  batch.update(doc(other.db, "buildings", vb), { user_id: O });
  batch.set(doc(other.db, "buildings", vb, "units", "planted"), { user_id: O });
  return batch.commit();
});

// ── Bad values ──
const building = (extra) => ({ user_id: V, name: "x", created_at: NOW, ...extra });
for (const [label, extra] of [["a number as date", { created_at: 5 }], ["text that is no date", { created_at: "soon" }], ["a map as date", { created_at: {} }], ["a number as name", { name: 5 }], ["a script link", { photo_url: "javascript:alert(1)" }]]) {
  await denied(`create building with ${label}`, () => addDoc(collection(victim.db, "buildings"), building(extra)));
}
await denied("create building without a date", () => addDoc(collection(victim.db, "buildings"), { user_id: V, name: "x" }));
await denied("break the date of an own building", () => updateDoc(doc(victim.db, "buildings", vb), { created_at: 5 }));
for (const link of ["javascript:alert(1)", " JavaScript:alert(1)", "data:text/html,<script>", "data:image2/x", "vbscript:x", 5, { a: 1 }]) {
  await denied(`document link ${JSON.stringify(link)}`, () => updateDoc(doc(victim.db, "buildings", vb, "documents", "d1"), { file_url: link }));
}
for (const link of ["https://x.com/a", "http://127.0.0.1:9199/a", "fsfile:a/b", "data:image/jpeg;base64,AA==", "data:application/pdf;base64,AA==", "/images/default-property.jpg", "", null]) {
  await allowed(`document link ${JSON.stringify(link)}`, () => updateDoc(doc(victim.db, "buildings", vb, "documents", "d1"), { file_url: link }));
}
await denied("a number as profile name", () => setDoc(doc(victim.db, "users", V), { manager_name: 5 }, { merge: true }));
await denied("a huge profile name", () => setDoc(doc(victim.db, "users", V), { manager_name: "x".repeat(201) }, { merge: true }));
// Odd values that are already stored must not lock the owner out of the record
await plant(`buildings/${V}_old`, { user_id: V, created_at: 5, name: 7, photo_url: "ftp://old" });
await plant(`buildings/${V}_old/documents/d`, { title: "old", file_url: "blob:old" });
await plant(`errands/${V}_old`, { user_id: V, receipt_url: 3 });
await allowed("edit an old building with odd values", () => updateDoc(doc(victim.db, "buildings", `${V}_old`), { address: "Cebu" }));
await allowed("edit an old document with odd values", () => updateDoc(doc(victim.db, "buildings", `${V}_old`, "documents", "d"), { title: "new" }));
await allowed("edit an old errand with odd values", () => updateDoc(doc(victim.db, "errands", `${V}_old`), { is_paid: true }));

// ── Uploaded files ──
const fileRef = (id) => doc(victim.db, "buildings", vb, "files", id);
const meta = { name: "title.pdf", content_type: "application/pdf", size: 600000, chunk_count: 2, complete: false, created_at: NOW };
const piece = (size, n = 0) => ({ n, data: Bytes.fromUint8Array(new Uint8Array(size)) });
await allowed("start a file", () => setDoc(fileRef("new"), meta));
await allowed("largest allowed piece", () => setDoc(doc(fileRef("new"), "chunks", "0"), piece(500 * 1024)));
await allowed("read a piece", () => getDoc(doc(fileRef("new"), "chunks", "0")));
await allowed("finish a file", () => updateDoc(fileRef("new"), { complete: true }));
await denied("piece over the limit", () => setDoc(doc(fileRef("new"), "chunks", "1"), piece(500 * 1024 + 1, 1)));
await denied("piece number over the limit", () => setDoc(doc(fileRef("new"), "chunks", "11"), piece(10, 11)));
await denied("piece under another number", () => setDoc(doc(fileRef("new"), "chunks", "abc"), piece(10)));
await denied("text as piece", () => setDoc(doc(fileRef("new"), "chunks", "1"), { n: 1, data: "text" }));
await denied("extra fields on a piece", () => setDoc(doc(fileRef("new"), "chunks", "1"), { ...piece(10, 1), more: "x" }));
for (const [label, extra] of [["over 5 MB", { size: 5 * 1024 * 1024 + 1 }], ["a web page", { content_type: "text/html" }], ["an SVG", { content_type: "image/svg+xml" }], ["too many pieces", { chunk_count: 12 }], ["extra fields", { payload: "x" }]]) {
  await denied(`file that is ${label}`, () => setDoc(fileRef("bad"), { ...meta, ...extra }));
}
await denied("admin is held to the same file limits", () => setDoc(doc(admin.db, "buildings", vb, "files", "bad"), { ...meta, size: 9e6 }));
await allowed("delete a piece", () => deleteDoc(doc(fileRef("new"), "chunks", "0")));
await allowed("delete a file", () => deleteDoc(fileRef("new")));

// ── Public contact form ──
const inquiry = (extra) => ({ name: "Ana Reyes", contact: "0917 555 0100", buildings: "2", message: "Hello", status: "new", created_at: serverTimestamp(), ...extra });
const send = (c, data) => addDoc(collection(c.db, "inquiries"), data);
const without = (key) => Object.fromEntries(Object.entries(inquiry()).filter(([k]) => k !== key));
await allowed("visitor: send an inquiry", () => send(visitor, inquiry()));
await allowed("non-member: send an inquiry", () => send(nobody, inquiry()));
await allowed("visitor: send with empty optional answers", () => send(visitor, inquiry({ buildings: "", message: "" })));
for (const key of Object.keys(inquiry())) await denied(`inquiry without ${key}`, () => send(visitor, without(key)));
for (const [label, extra] of [
  ["empty name", { name: "" }], ["long name", { name: "x".repeat(101) }], ["long contact", { contact: "x".repeat(121) }],
  ["long buildings", { buildings: "x".repeat(61) }], ["long message", { message: "x".repeat(2001) }], ["number as buildings", { buildings: 3 }],
  ["list as message", { message: ["x"] }], ["other status", { status: "done" }], ["extra field", { admin_note: "x" }],
  ["fake date", { created_at: "2020-01-01" }], ["back-dated time", { created_at: F.Timestamp.fromMillis(0) }],
]) await denied(`inquiry with ${label}`, () => send(visitor, inquiry(extra)));
for (const [who, c] of [["visitor", visitor], ["client", victim]]) {
  await denied(`${who}: read an inquiry`, () => getDoc(doc(c.db, "inquiries", "i1")));
  await denied(`${who}: list inquiries`, () => getDocs(collection(c.db, "inquiries")));
  await denied(`${who}: overwrite an inquiry`, () => setDoc(doc(c.db, "inquiries", "i1"), inquiry()));
  await denied(`${who}: change an inquiry`, () => updateDoc(doc(c.db, "inquiries", "i1"), { status: "new" }));
  await denied(`${who}: delete an inquiry`, () => deleteDoc(doc(c.db, "inquiries", "i1")));
}

// ── What a client does every day ──
for (const [what, q] of Object.entries(appQueries(victim.db, V))) await allowed(`client: ${what}`, () => getDocs(q));
await denied("client: errands without naming the owner", () => getDocs(query(collection(victim.db, "errands"), where("staff_id", "==", `${V}_s1`))));
await allowed("client: read profile", () => getDoc(doc(victim.db, "users", V)));
await allowed("client: save profile", () => setDoc(doc(victim.db, "users", V), { manager_name: "Maria", default_currency: "PHP" }, { merge: true }));
await allowed("client: add building with 60 rooms in one batch", () => {
  const batch = writeBatch(victim.db);
  batch.set(doc(victim.db, "buildings", "fresh"), building({ is_new: true }));
  for (let i = 0; i < 60; i++) batch.set(doc(victim.db, "buildings", "fresh", "units", `r${i}`), { user_id: V, buildingId: "fresh" });
  return batch.commit();
});
await allowed("client: bill a unit in a transaction", () => runTransaction(victim.db, async (tx) => {
  const r = doc(victim.db, "buildings", vb, "units", "u1");
  const unit = (await tx.get(r)).data();
  tx.update(r, { payment_history: [...unit.payment_history, { id: "2026-2" }] });
}));
await allowed("client: add staff", () => setDoc(doc(victim.db, "staff", "s9"), { user_id: V, name: "Liza", petty_cash_balance: 0 }));
await allowed("client: cash advance in one batch", () => {
  const batch = writeBatch(victim.db);
  batch.set(doc(victim.db, "errands", "e9"), { user_id: V, staff_id: "s9", amount: 100, receipt_url: null });
  batch.update(doc(victim.db, "staff", "s9"), { petty_cash_balance: F.increment(100) });
  return batch.commit();
});
await allowed("client: add ticket", () => setDoc(doc(victim.db, "maintenance", "m9"), { user_id: V, building_id: vb, title: "Leak", receipt_urls: [] }));
await allowed("client: update ticket", () => updateDoc(doc(victim.db, "maintenance", "m9"), { status: "resolved", payment_receipt_url: "fsfile:a/b" }));
for (const path of [["maintenance", "m9"], ["errands", "e9"], ["staff", "s9"]]) await allowed(`client: delete ${path[0]}`, () => deleteDoc(doc(victim.db, ...path)));
await allowed("client: delete building with its rooms in one batch", () => {
  const batch = writeBatch(victim.db);
  for (let i = 0; i < 60; i++) batch.delete(doc(victim.db, "buildings", "fresh", "units", `r${i}`));
  batch.delete(doc(victim.db, "buildings", "fresh"));
  return batch.commit();
});

// ── The owner of the site, working for a client ──
for (const [what, q] of Object.entries(appQueries(admin.db, V))) await allowed(`admin: ${what}`, () => getDocs(q));
for (const name of ["buildings", "users", "members", "inquiries"]) await allowed(`admin: list ${name}`, () => getDocs(collection(admin.db, name)));
await allowed("admin: create a client's access and profile", () => {
  const batch = writeBatch(admin.db);
  batch.set(doc(admin.db, "members", "newclient"), { status: "active", name: "New", email: "n@x.com" });
  batch.set(doc(admin.db, "users", "newclient"), { manager_name: "New" });
  return batch.commit();
});
await allowed("admin: build for a client", () => {
  const batch = writeBatch(admin.db);
  batch.set(doc(admin.db, "buildings", "built"), { user_id: V, name: "x", created_at: NOW });
  batch.set(doc(admin.db, "buildings", "built", "units", "a"), { user_id: V });
  return batch.commit();
});
await allowed("client: open what the admin built", () => getDocs(collection(victim.db, "buildings", "built", "units")));
await allowed("admin: file for a client", () => setDoc(doc(admin.db, "buildings", vb, "files", "adm"), meta));
await allowed("admin: staff for a client", () => setDoc(doc(admin.db, "staff", "adm"), { user_id: V, name: "x" }));
await allowed("admin: handle an inquiry", () => updateDoc(doc(admin.db, "inquiries", "i1"), { status: "contacted" }));
await allowed("admin: delete an inquiry", () => deleteDoc(doc(admin.db, "inquiries", "i1")));
if (strict) {
  await allowed("client works", () => getDoc(doc(other.db, "users", O)));
  await allowed("admin: suspend a client", () => updateDoc(doc(admin.db, "members", O), { status: "suspended" }));
  await denied("suspending works at once", () => getDocs(appQueries(other.db, O).useBuildings));
  await allowed("admin: reactivate a client", () => updateDoc(doc(admin.db, "members", O), { status: "active" }));
  await allowed("client is back", () => getDocs(appQueries(other.db, O).useBuildings));
}

// ── Firebase Storage ──
const jpg = { contentType: "image/jpeg" }, img = new Uint8Array(500).fill(7);
const put = (c, path, data = img, type = jpg) => S.uploadBytes(S.ref(c.st, path), data, type);
const cover = `buildings/${vb}/cover.jpg`, model = `users/${V}/buildings/${vb}/models/a.glb`, glb = { contentType: "model/gltf-binary" };
await allowed("client: upload photo", () => put(victim, cover));
await allowed("client: upload PDF", () => put(victim, `buildings/${vb}/documents/${vb}/a.pdf`, img, { contentType: "application/pdf" }));
await allowed("client: upload tenant photo", () => put(victim, `buildings/${vb}/units/u1/photo.jpg`));
await allowed("client: upload model", () => put(victim, model, img, glb));
await allowed("client: list own building files", () => S.listAll(S.ref(victim.st, `buildings/${vb}`)));
await allowed("admin: upload for a client", () => put(admin, `buildings/${vb}/admin.jpg`));
const strangers = [["another client", other], ["visitor", visitor], ["non-member", nobody], ["suspended client", suspended]];
for (const [who, c] of strangers) {
  for (const path of [cover, model]) {
    const r = S.ref(c.st, path);
    await denied(`${who}: read ${path}`, () => S.getBytes(r));
    await denied(`${who}: link to ${path}`, () => S.getDownloadURL(r));
    await denied(`${who}: overwrite ${path}`, () => put(c, path, img, path === model ? glb : jpg));
    await denied(`${who}: delete ${path}`, () => S.deleteObject(r));
  }
  for (const folder of ["", "buildings", `buildings/${vb}`, `users/${V}`]) await denied(`${who}: list /${folder}`, () => S.listAll(S.ref(c.st, folder)));
}
if (strict) {
  await denied("non-member: upload to own building", () => put(nobody, `buildings/${PROPERTY(N)}/a.jpg`));
  await denied("suspended client: upload to own folder", () => put(suspended, `users/${X}/a.jpg`));
}
await denied("client: upload a web page", () => put(victim, `buildings/${vb}/a.html`, img, { contentType: "text/html" }));
await denied("client: upload an SVG", () => put(victim, `buildings/${vb}/a.svg`, img, { contentType: "image/svg+xml" }));
await denied("client: photo over 15 MB", () => put(victim, `buildings/${vb}/big.jpg`, new Uint8Array(15 * 1024 * 1024 + 1)));
await denied("client: file with no known folder", () => put(victim, "junk/a.jpg"));
await denied("client: old units folder", () => put(victim, "units/u1/a.jpg"));
await allowed("client: delete own photo", () => S.deleteObject(S.ref(victim.st, cover)));

finish(`Access rules (${strict ? "strict" : "transition"})`);
