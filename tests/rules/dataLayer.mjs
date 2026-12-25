// Runs the app's own data layer (not copies of it) against the real rules.
// Started twice: once with Firebase Storage and once without, like production.
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";
import path from "node:path";
import { ADMIN_UID, plant, stored, createLogin, record, finish } from "./helpers.mjs";

// "@/lib/x" is resolved by Next.js in the app, so Node has to be told about it here.
const src = path.resolve(import.meta.dirname, "../../src");
registerHooks({
  resolve: (specifier, context, next) =>
    specifier.startsWith("@/")
      ? next(pathToFileURL(path.join(src, `${specifier.slice(2)}.js`)).href, context)
      : next(specifier, context),
});

const hasStorage = !!process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET;
const { signInWithEmailAndPassword, signOut } = await import("firebase/auth");
const { auth } = await import("../../src/lib/firebase.js");
const data = await import("../../src/hooks/useFirestore.js");

const check = async (label, action) => {
  try {
    const result = await action();
    record(result === true, label, `got ${JSON.stringify(result)}`);
  } catch (err) {
    record(false, label, err.stack);
  }
};
const fails = async (label, pattern, action) => {
  const message = await action().then(() => "no error", (err) => `${err.code} ${err.message}`);
  record(pattern.test(message), label, message);
};
const as = (uid) => signInWithEmailAndPassword(auth, `${uid.toLowerCase()}@test.local`, "test1234");

const run = hasStorage ? "st" : "fs";
const V = `${run}client`, O = `${run}rival`, B = `${run}_b1`, B2 = `${run}_b2`, T = "2026-01-10T00:00:00.000Z";
const at = (id, b = B) => `buildings/${b}/units/${id}`;
const unit = (id, extra) => ({ buildingId: B, id, ...extra });
for (const uid of [V, O, ADMIN_UID]) await createLogin(uid);
for (const uid of [V, O]) await plant(`members/${uid}`, { status: "active", name: uid });
for (const b of [B, B2]) await plant(`buildings/${b}`, { user_id: V, name: b, created_at: T });
const bill = (id, paid, rent) => ({ id, month: "January", year: 2026, rent_amount: rent, electric_amount: 0.1, water_amount: 0.2, is_paid: paid });
for (const id of ["a", "b", "c"]) {
  await plant(at(id), { user_id: V, buildingId: B, unit_label: id, status: "occupied", monthly_rent: 5000, tenant: { name: "Ana" }, payment_history: [bill("1", true, 5000), bill("2", false, 5000)] });
}
await as(V);

// ── Layout ──
const fresh = data.newUnitId(B);
await check("layout is saved in one step", async () => {
  const layout = {
    buildingId: B, ownerUid: V, buildingPatch: { architecture: { roof: "gable", bad: undefined } },
    creates: [{ id: fresh, data: { unit_label: "New", x: 1, nested: { gone: undefined } } }],
    updates: [{ id: "a", data: { x: 9 } }], deletes: ["c"],
  };
  await data.saveLayoutBatch(layout);
  await data.saveLayoutBatch(layout); // trying again must not create a second room
  const made = await stored(at(fresh));
  return made.user_id.stringValue === V && made.buildingId.stringValue === B && !(await stored(at("c")))
    && (await stored(at("a"))).x.integerValue === "9" && !!(await stored(`buildings/${B}`)).architecture;
});
await check("a failing layout changes nothing", async () => {
  const error = await data.saveLayoutBatch({
    buildingId: B, ownerUid: V, buildingPatch: { architecture: "changed" }, deletes: ["b"],
    creates: [{ id: "never", data: { photo: "x".repeat(1100000) } }], updates: [{ id: "a", data: { x: 1 } }],
  }).then(() => null, (e) => e);
  return !!error && !!(await stored(at("b"))) && !(await stored(at("never")))
    && (await stored(at("a"))).x.integerValue === "9" && !(await stored(`buildings/${B}`)).architecture.stringValue;
});
await check("rooms deleted elsewhere are skipped and reported", async () => {
  const result = await data.saveLayoutBatch({ buildingId: B, ownerUid: V, updates: [{ id: "ghost", data: { x: 1 } }, { id: "a", data: { x: 5 } }] });
  return result.missing.join() === "ghost" && (await stored(at("a"))).x.integerValue === "5" && !(await stored(at("ghost")));
});
await check("600 rooms fit in one save", async () => {
  const creates = Array.from({ length: 600 }, (_, i) => ({ id: `bulk${i}`, data: { x: i } }));
  await data.saveLayoutBatch({ buildingId: B2, ownerUid: V, creates });
  return !!(await stored(at("bulk0", B2))) && !!(await stored(at("bulk599", B2)));
});

// ── Payments and move-out ──
await check("two devices adding a bill at once both count", async () => {
  await Promise.all(["3", "4", "5"].map((id) =>
    data.updateUnitTx(unit("a"), (u) => ({ payment_history: [...u.payment_history, bill(id, false, 1)] }))));
  const ids = (await stored(at("a"))).payment_history.arrayValue.values.map((v) => v.mapValue.fields.id.stringValue);
  return ids.sort().join() === "1,2,3,4,5";
});
await fails("billing a deleted unit explains itself", /removed on another device/, () => data.updateUnitTx(unit("ghost"), () => ({ x: 1 })));
await check("moving out keeps the history and the debt", async () => {
  await data.endTenancy(unit("b"), { moveOutDate: "2026-12-31", notes: " Left the keys " });
  const after = await stored(at("b"));
  const past = after.past_tenancies.arrayValue.values[0].mapValue.fields;
  return after.status.stringValue === "vacant" && "nullValue" in after.tenant && !after.payment_history.arrayValue.values?.length
    && past.balance_due.doubleValue === 5000.3 && past.statements.arrayValue.values.length === 2 && past.ended_at.stringValue === "2026-12-31"
    && past.notes.stringValue === "Left the keys" && past.tenant.mapValue.fields.name.stringValue === "Ana";
});
await fails("an empty unit can't be moved out twice", /no tenant/, () => data.endTenancy(unit("b"), {}));

// ── Staff money ──
await check("cash advances add up and settle", async () => {
  await plant(`staff/${run}_s`, { user_id: V, name: "P", petty_cash_balance: 0, assigned_properties: [B] });
  await plant(`staff/${run}_s2`, { user_id: V, name: "L", assigned_properties: [B, B2] });
  await Promise.all([data.giveCashAdvance(`${run}_s`, 100, "", V), data.giveCashAdvance(`${run}_s`, 50.5, "", V)]);
  const balance = (await stored(`staff/${run}_s`)).petty_cash_balance.doubleValue;
  await data.settleStaffLedger(`${run}_s`, []);
  return balance === 150.5 && (await stored(`staff/${run}_s`)).petty_cash_balance.integerValue === "0";
});

// ── Files ──
const content = new Uint8Array(1300000).map((_, i) => i % 251);
const pdf = new File([content], "Land title.pdf", { type: "application/pdf" });
// A deleted file answers 403 or 404, depending on whether the rules are asked first.
const gone = async (url) => [403, 404].includes((await fetch(url)).status);
const steps = [];
const reference = await data.uploadFile(`documents/${B}/1_title.pdf`, pdf, { buildingId: B, onProgress: (p) => steps.push(p) });
record(hasStorage ? /^http.*buildings%2F/.test(reference) : reference.startsWith(`fsfile:${B}/`), "upload lands inside the building", reference);
record(steps.at(-1) === 1 && steps.every((p, i) => p <= 1 && (!i || p >= steps[i - 1])), "progress runs from 0 to 1", steps.join());
const sameBytes = async (url) => {
  const res = await fetch(url);
  const got = new Uint8Array(await res.arrayBuffer());
  return res.ok && got.length === content.length && got.every((b, i) => b === content[i]);
};
await check("the file comes back unchanged", async () => sameBytes(await data.resolveFileUrl(reference)));
await check("repeated reads share one result", async () => data.resolveFileUrl(reference) === data.resolveFileUrl(reference));
await check("the building is found from the path", async () => {
  const other = await data.uploadFile(`maintenance/${B}/2_a.jpg`, new File([content], "a.jpg", { type: "image/jpeg" }));
  return other.includes(B);
});
for (const link of ["javascript:alert(1)", "data:text/html,<b>", "data:image/svg+xml,<svg>", "blob:x", "//evil.com/a", "/\\evil.com", "fsfile:a", "ftp://a", "", null, 5]) {
  await fails(`refuses to open ${JSON.stringify(link)}`, /can't be opened/, () => data.resolveFileUrl(link));
}
await check("opens old embedded photos", async () => {
  const res = await fetch(await data.resolveFileUrl("data:image/png;base64,AAEC"));
  return res.headers.get("content-type") === "image/png" && (await res.arrayBuffer()).byteLength === 3;
});
await fails("refuses other file types", /photo or a PDF/, () => data.uploadFile("x", new File(["a"], "a.html", { type: "text/html" }), { buildingId: B }));
if (!hasStorage) {
  await fails("explains the size limit", /limit is 5 MB/, () => data.uploadFile("x", new File([new Uint8Array(5.1 * 1024 * 1024)], "a.pdf", { type: "application/pdf" }), { buildingId: B }));
  await check("a file of exactly 5 MB fits", async () => (await data.uploadFile("x", new File([new Uint8Array(5 * 1024 * 1024)], "a.pdf", { type: "application/pdf" }), { buildingId: B })).startsWith("fsfile:"));
  await fails("needs a property", /Open a property/, () => data.uploadFile("staff/s/receipts/1", pdf));
}
await fails("another client can't upload into this building", /access/, async () => {
  await as(O);
  return data.uploadFile("x", pdf, { buildingId: B }).finally(() => as(V));
});

await check("deleting a document deletes its file", async () => {
  const added = await data.addPropertyDocument(B, { title: "Title", file_url: reference, thumbnail_url: reference });
  await data.deletePropertyDocument(B, added.id);
  return !(await stored(`buildings/${B}/documents/${added.id}`)) && (hasStorage
    ? await gone(reference)
    : !(await stored(`buildings/${B}/files/${reference.split("/")[1]}`)) && !(await stored(`buildings/${B}/files/${reference.split("/")[1]}/chunks/0`)));
});
await check("replacing a document removes only the old file", async () => {
  const [one, two] = await Promise.all([1, 2].map(() => data.uploadFile(`documents/${B}/${Math.random()}.pdf`, pdf)));
  const added = await data.addPropertyDocument(B, { title: "Title", file_url: one });
  await data.updatePropertyDocument(B, added.id, { file_url: two });
  const oldIsGone = await data.resolveFileUrl(one).then(async (u) => gone(u), () => true);
  return oldIsGone && sameBytes(await data.resolveFileUrl(two));
});

// ── Deleting a property ──
await check("deleting a property leaves nothing behind", async () => {
  await plant(`maintenance/${run}_m`, { user_id: V, building_id: B, title: "Leak" });
  await plant(`maintenance/${run}_m2`, { user_id: V, building_id: B2, title: "Other" });
  const left = await data.uploadFile(`documents/${B}/9.pdf`, pdf);
  await data.deleteBuilding(B);
  const assigned = async (id) => (await stored(`staff/${id}`)).assigned_properties.arrayValue.values?.map((v) => v.stringValue).join() || "";
  const fileGone = hasStorage ? await gone(left)
    : !(await stored(`buildings/${B}/files/${left.split("/")[1]}`)) && !(await stored(`buildings/${B}/files/${left.split("/")[1]}/chunks/2`));
  return fileGone && !(await stored(`buildings/${B}`)) && !(await stored(at("a"))) && !(await stored(`maintenance/${run}_m`))
    && !!(await stored(`maintenance/${run}_m2`)) && (await assigned(`${run}_s`)) === "" && (await assigned(`${run}_s2`)) === B2;
});
await fails("someone else's property can't be deleted", /permission-denied/, async () => {
  await as(O);
  return data.deleteBuilding(B2).finally(() => as(V));
});
await check("a building with 600 rooms can be deleted", async () => {
  await data.deleteBuilding(B2);
  return !(await stored(`buildings/${B2}`)) && !(await stored(at("bulk0", B2))) && !(await stored(at("bulk599", B2)));
});

// ── Accounts ──
await fails("account deletion reports failure", /permission-denied/, async () => {
  await as(O);
  return data.deleteUserData(V).finally(() => as(V));
});
await check("account deletion removes everything", async () => {
  await plant(`users/${V}`, { manager_name: "x" });
  await plant(`buildings/${run}_b3`, { user_id: V, created_at: T });
  await plant(at("z", `${run}_b3`), { user_id: V });
  await plant(`errands/${run}_e`, { user_id: V });
  await data.deleteUserData(V);
  const left = await Promise.all([`users/${V}`, `buildings/${run}_b3`, at("z", `${run}_b3`), `errands/${run}_e`, `staff/${run}_s`].map(stored));
  return left.every((r) => r === null);
});

await as(ADMIN_UID);
const email = `${run}.new@test.local`;
await check("admin creates a client and stays signed in", async () => {
  const made = await data.createClientAccount({ email: ` ${email.toUpperCase()} `, name: "New Client" });
  const member = await stored(`members/${made.uid}`);
  const profile = await stored(`users/${made.uid}`);
  await data.setMember(made.uid, { status: "suspended" });
  const after = await stored(`members/${made.uid}`);
  return made.emailSent && auth.currentUser.uid === ADMIN_UID && member.status.stringValue === "active" && member.email.stringValue === email
    && profile.manager_name.stringValue === "New Client" && after.status.stringValue === "suspended" && after.name.stringValue === "New Client";
});
await fails("the same email can't be used twice", /already has a login/, () => data.createClientAccount({ email, name: "Again" }));
await fails("unknown status is refused", /active or suspended/, () => data.setMember("x", { status: "admin" }));

await signOut(auth);
await check("a visitor can send an inquiry", async () => (await data.submitInquiry({ name: "Ana", contact: "0917", buildings: 3, message: "x".repeat(5000) })) === undefined);
await fails("an inquiry needs a contact", /phone number or email/, () => data.submitInquiry({ name: "Ana" }));

finish(`Data layer (${hasStorage ? "with" : "without"} Firebase Storage)`);
