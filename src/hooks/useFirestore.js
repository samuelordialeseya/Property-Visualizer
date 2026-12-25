// The app's data layer. Screens never talk to Firestore directly.
//
// Every live hook returns { ...data, loading, error, fromCache, retry }:
//   loading    nothing has arrived yet. Do not show "empty" or "all paid" while it is true.
//   error      an Error with a message that can be shown, or null. Being offline with nothing
//              to show counts as an error, so an unreachable account never looks empty.
//   fromCache  what is shown may be out of date because the server can't be reached.
//   retry()    subscribe again after an error.
// Data from a previous building or client is cleared as soon as the id changes.
import { useState, useEffect, useCallback, useMemo } from "react";
import { createUserWithEmailAndPassword, sendPasswordResetEmail } from "firebase/auth";
import { auth, openSecondaryAuth } from "@/lib/firebase";
import { isAdminUid } from "@/lib/admin";
import { isDemoMode } from "@/lib/demo/mode";
import {
  db,
  live,
  collection,
  collectionGroup,
  doc,
  getDocs,
  getDoc,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  where,
  writeBatch,
  runTransaction,
  increment,
} from "@/lib/db";
import { uploadFile, uploadModelFile, resolveFileUrl, deleteStoredFile, listFileDocRefs, deleteStorageFolder } from "@/lib/fileStore";
import { unitBalance, todayLocalISO } from "@/lib/finance";

export { uploadFile, uploadModelFile, resolveFileUrl, deleteStoredFile };

// ─── Shared helpers ───────────────────────────────────────────────────────────

const text = (value) => (value === null || value === undefined ? "" : String(value));
// One record with a bad value must never break the whole list, so nothing is assumed to be a string.
const newestFirst = (field) => (a, b) => text(b[field]).localeCompare(text(a[field]));

const friendlyError = (code, message) => Object.assign(new Error(message), { code });

const readableError = (err) => {
  if (err?.code === "permission-denied") {
    return friendlyError("permission-denied", "You don't have access to these records.");
  }
  if (err?.code === "unavailable") return unreachable();
  return friendlyError(err?.code || "unknown", "Something went wrong while loading your records. Please try again.");
};

const unreachable = () =>
  friendlyError("unavailable", "Can't reach the server. Check your internet connection and try again.");

const currentUid = () => auth?.currentUser?.uid || null;

// Firestore rejects a whole write when any nested value is undefined.
const withoutUndefined = (value) => {
  if (Array.isArray(value)) return value.map((v) => (v === undefined ? null : withoutUndefined(v)));
  if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(
      Object.entries(value).filter(([, v]) => v !== undefined).map(([k, v]) => [k, withoutUndefined(v)])
    );
  }
  return value;
};

const NO_ROWS = [];
const rowsOf = (snapshot) => snapshot.docs.map((d) => ({ ...d.data(), id: d.id }));

/**
 * Listens to a query or a single document.
 * `key` must name everything makeTarget and read depend on; an empty key means "not ready yet".
 */
function useLive(key, makeTarget, read, empty = NO_ROWS) {
  const [state, setState] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const liveKey = key ? `${isDemoMode() ? "demo" : "live"}/${attempt}/${key}` : null;

  useEffect(() => {
    if (!liveKey) return undefined;
    let data = null;
    const onError = (err) => {
      console.warn(`Could not load ${key}:`, err?.message);
      setState({ liveKey, data: data ?? empty, error: readableError(err), fromCache: false });
    };
    return onSnapshot(
      makeTarget(),
      // Needed to tell "this account is empty" apart from "offline, so nothing arrived".
      { includeMetadataChanges: true },
      (snapshot) => {
        const isList = Array.isArray(snapshot.docs);
        const fromCache = !!snapshot.metadata?.fromCache;
        // Keep the same array when only the metadata changed, so the 3D view isn't rebuilt.
        const onlyMetadata = data !== null && isList && snapshot.docChanges?.().length === 0;
        if (!onlyMetadata) {
          try {
            data = read(snapshot);
          } catch (err) {
            onError(err);
            return;
          }
        }
        const nothing = isList ? snapshot.docs.length === 0 : !snapshot.exists();
        setState({ liveKey, data, error: fromCache && nothing ? unreachable() : null, fromCache });
      },
      onError
    );
    // makeTarget, read and empty are fully described by the key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveKey]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const current = liveKey && state?.liveKey === liveKey ? state : null;
  return {
    data: current ? current.data : empty,
    loading: !!liveKey && !current,
    error: current?.error || null,
    fromCache: !!current?.fromCache,
    retry,
  };
}

// ─── Units ────────────────────────────────────────────────────────────────────

const toUnit = (d) => ({
  ...d.data(),
  id: d.id,
  ref: d.ref,
  buildingId: d.ref.parent?.parent?.id || d.data().buildingId,
});

// Accepts a document reference, a unit from one of the hooks, or { buildingId, id }.
const unitRefOf = (unit, buildingId, unitId) => {
  if (unit?.ref) return unit.ref;
  const bId = buildingId || unit?.buildingId;
  const uId = unitId || unit?.id;
  if (typeof unit?.path === "string") return unit;
  if (!bId || !uId) throw new Error("Unit reference could not be determined for update.");
  return doc(db, "buildings", bId, "units", uId);
};

export const updateUnitDoc = async (unitRef, data, buildingId, unitId) => {
  await updateDoc(unitRefOf(unitRef, buildingId, unitId), data);
};

export const addUnitDoc = async (buildingId, data) => {
  return await addDoc(collection(db, "buildings", buildingId, "units"), data);
};

export const deleteUnitDoc = async (unitRef) => {
  await deleteDoc(unitRefOf(unitRef));
};

/** A permanent id for a room that is not saved yet, so saving twice can't create it twice. */
export const newUnitId = (buildingId) => doc(collection(db, "buildings", buildingId, "units")).id;

/**
 * Changes a unit based on what is stored right now, not on what this device last saw.
 * fn receives the current data and returns the fields to change, or null to change nothing.
 * It may run more than once, so it must not have side effects.
 */
export const updateUnitTx = async (unitRef, fn) => {
  const target = unitRefOf(unitRef);
  return await runTransaction(db, async (tx) => {
    const snap = await tx.get(target);
    if (!snap.exists()) {
      throw friendlyError("not-found", "This unit was removed on another device.");
    }
    const patch = await fn(snap.data());
    if (patch && Object.keys(patch).length > 0) tx.update(target, withoutUndefined(patch));
    return patch || null;
  });
};

/** Moves the tenant and every bill to the unit's history, then frees the unit. */
export const endTenancy = async (unitRef, { moveOutDate, notes } = {}) =>
  updateUnitTx(unitRef, (unit) => {
    if (!unit.tenant && !(unit.payment_history || []).length) {
      throw friendlyError("no-tenant", "This unit has no tenant to move out.");
    }
    return {
      past_tenancies: [
        ...(unit.past_tenancies || []),
        {
          tenant: unit.tenant || null,
          monthly_rent: unit.monthly_rent || 0,
          statements: unit.payment_history || [],
          // Someone who still has bills owes them, even if the unit was already marked vacant by hand.
          balance_due: unitBalance({ ...unit, status: "occupied" }),
          ended_at: moveOutDate || todayLocalISO(),
          notes: text(notes).trim(),
        },
      ],
      tenant: null,
      payment_history: [],
      status: "vacant",
    };
  });

/**
 * Saves a whole layout in one step: either everything is stored or nothing is.
 * Create ids come from newUnitId(), which makes trying again after a failure safe.
 * Rooms another device deleted in the meantime are skipped and returned as { missing: [ids] }.
 */
export const saveLayoutBatch = async ({ buildingId, ownerUid, buildingPatch, creates = [], updates = [], deletes = [] }) => {
  const buildingRef = doc(db, "buildings", buildingId);
  const unitRef = (id) => doc(db, "buildings", buildingId, "units", id);
  let owner = ownerUid;
  if (!owner && creates.length > 0) {
    // Without an owner the room would never show up in the client's account.
    owner = (await getDoc(buildingRef)).data()?.user_id || currentUid();
  }

  const commit = async (skip) => {
    const batch = writeBatch(db);
    if (buildingPatch && Object.keys(buildingPatch).length > 0) {
      batch.update(buildingRef, withoutUndefined(buildingPatch));
    }
    deletes.forEach((id) => batch.delete(unitRef(id)));
    updates.filter((u) => !skip.has(u.id)).forEach((u) => batch.update(unitRef(u.id), withoutUndefined(u.data)));
    creates.forEach((u) => batch.set(unitRef(u.id), { ...withoutUndefined(u.data), buildingId, user_id: owner }));
    await batch.commit();
  };

  try {
    await commit(new Set());
    return { missing: [] };
  } catch (err) {
    if (updates.length === 0) throw err;
    const stored = await getDocs(collection(db, "buildings", buildingId, "units"));
    const existing = new Set(stored.docs.map((d) => d.id));
    const missing = updates.map((u) => u.id).filter((id) => !existing.has(id));
    // The failure had another cause: trying again would only fail again.
    if (missing.length === 0) throw err;
    await commit(new Set(missing));
    return { missing };
  }
};

export function useAllUnits(userId) {
  const { data: units, ...status } = useLive(
    userId && `units of ${userId}`,
    () => query(collectionGroup(db, "units"), where("user_id", "==", userId)),
    (snapshot) => snapshot.docs.map(toUnit)
  );

  const updateUnit = async (unitRef, data) => {
    await updateDoc(unitRefOf(unitRef), data);
  };

  const addUnit = async (buildingId, data) => {
    return await addUnitDoc(buildingId, { ...data, user_id: userId || data.user_id || null });
  };

  return { units, ...status, updateUnit, addUnit, deleteUnit: deleteUnitDoc };
}

export function useBuildingUnits(buildingId) {
  const { data: units, ...status } = useLive(
    buildingId && `units in ${buildingId}`,
    () => query(collection(db, "buildings", buildingId, "units")),
    (snapshot) => snapshot.docs.map(toUnit)
  );
  return { units, ...status };
}

// ─── Buildings ────────────────────────────────────────────────────────────────

const STARTER_ROOM = { status: "vacant", monthly_rent: 0, z: 0, height: 2.2, tenant: null };

// Rooms as independent boxes, side by side on each floor.
const starterRooms = ({ floors, units_per_floor, advanced_build_mode }) => {
  if (advanced_build_mode) {
    return [{ ...STARTER_ROOM, unit_label: "A1", floor: 1, x: 0, width: 3.0, depth: 3.0 }];
  }
  const width = 2.6;
  const rooms = [];
  for (let f = 1; f <= floors; f++) {
    for (let u = 1; u <= units_per_floor; u++) {
      rooms.push({
        ...STARTER_ROOM,
        unit_label: `${String.fromCharCode(64 + f)}${u}`, // A1, A2, etc.
        floor: f,
        x: (u - 1 - (units_per_floor - 1) / 2) * (width + 0.4),
        width,
        depth: 3.2,
      });
    }
  }
  return rooms;
};

export function useBuildings(userId) {
  const { data: buildings, ...status } = useLive(
    userId && `buildings of ${userId}`,
    () => query(collection(db, "buildings"), where("user_id", "==", userId)),
    // Sorted here to avoid needing a composite index
    (snapshot) => rowsOf(snapshot).sort(newestFirst("created_at"))
  );

  const addBuilding = async (buildingData) => {
    const owner = userId || buildingData.user_id || null;
    const buildingRef = doc(collection(db, "buildings"));
    // One batch, so a dropped connection can't leave a building with half of its rooms.
    const batch = writeBatch(db);
    batch.set(buildingRef, withoutUndefined({ ...buildingData, user_id: owner, created_at: new Date().toISOString() }));
    starterRooms(buildingData).forEach((room) => {
      batch.set(doc(collection(db, "buildings", buildingRef.id, "units")), {
        ...room,
        buildingId: buildingRef.id,
        user_id: owner,
      });
    });
    await batch.commit();
    return buildingRef.id;
  };

  const updateBuilding = async (buildingId, data) => {
    await updateDoc(doc(db, "buildings", buildingId), data);
  };

  return { buildings, ...status, addBuilding, updateBuilding, deleteBuilding };
}

// Splits long lists into batches. The last batch goes last on purpose: access to everything
// inside a building is decided by the building record, so that one must be removed at the end.
const MAX_BATCH = 400;
const commitInOrder = async (writes) => {
  for (let i = 0; i < writes.length; i += MAX_BATCH) {
    const batch = writeBatch(db);
    writes.slice(i, i + MAX_BATCH).forEach((write) => write(batch));
    await batch.commit();
  }
};

/**
 * Deletes a building with its units, documents, tickets and files, and takes it off its staff.
 * Someone assigned only to this building ends up assigned to none, which the app shows on
 * every property, so no staff record becomes unreachable. Throws if any step fails; running it
 * again picks up where it stopped.
 */
export const deleteBuilding = async (buildingId) => {
  const buildingRef = doc(db, "buildings", buildingId);
  const building = await getDoc(buildingRef);
  if (!building.exists()) return;
  const owner = building.data().user_id || null;

  // Tickets and staff must be asked for by owner too, or the security rules refuse the query.
  const [units, documents, fileRefs, tickets, staff] = await Promise.all([
    getDocs(collection(db, "buildings", buildingId, "units")),
    getDocs(collection(db, "buildings", buildingId, "documents")),
    listFileDocRefs(buildingId),
    getDocs(query(collection(db, "maintenance"), where("building_id", "==", buildingId), where("user_id", "==", owner))),
    getDocs(query(collection(db, "staff"), where("user_id", "==", owner))),
  ]);

  await deleteStorageFolder(`buildings/${buildingId}`);
  if (owner) await deleteStorageFolder(`users/${owner}/buildings/${buildingId}`);

  const isAssigned = (s) => Array.isArray(s.data().assigned_properties) && s.data().assigned_properties.includes(buildingId);
  await commitInOrder([
    ...staff.docs.filter(isAssigned).map((s) => (batch) =>
      batch.update(s.ref, { assigned_properties: s.data().assigned_properties.filter((id) => id !== buildingId) })),
    ...[...tickets.docs, ...documents.docs, ...units.docs].map((d) => (batch) => batch.delete(d.ref)),
    ...fileRefs.map((ref) => (batch) => batch.delete(ref)),
    (batch) => batch.delete(buildingRef),
  ]);
};

// ─── Admin: clients, members and inquiries ────────────────────────────────────

const MEMBER_STATUSES = ["active", "suspended"];

/**
 * Whether this login may use the app. "none" means the login exists but the owner never
 * approved it. "error" means we could not find out, so offer retry() instead of locking out.
 */
export function useMembership(user) {
  const uid = typeof user === "string" ? user : user?.uid;
  const isAdmin = !isDemoMode() && isAdminUid(uid);
  const skip = isAdmin || isDemoMode();
  const { data: member, loading, error, retry } = useLive(
    !skip && uid && `membership of ${uid}`,
    () => doc(db, "members", uid),
    (snapshot) => (snapshot.exists() ? snapshot.data() : null),
    null
  );

  let status = "none";
  if (skip) status = "active";
  else if (loading) status = "loading";
  else if (error) status = "error";
  else if (MEMBER_STATUSES.includes(member?.status)) status = member.status;
  return { status, isAdmin, member, error, retry };
}

/** Admin only: everyone the owner has given access to. */
export function useMembers(enabled) {
  const { data: members, ...status } = useLive(
    enabled && "members",
    () => collection(db, "members"),
    (snapshot) => rowsOf(snapshot).map((m) => ({ ...m, uid: m.id })).sort(newestFirst("created_at"))
  );
  return { members, ...status };
}

/** Admin only: approve, suspend or rename a client, for example setMember(uid, { status: "active" }). */
export const setMember = async (uid, patch) => {
  if (!uid) throw new Error("Choose a client first.");
  if (patch.status !== undefined && !MEMBER_STATUSES.includes(patch.status)) {
    throw new Error("A client can only be active or suspended.");
  }
  const memberRef = doc(db, "members", uid);
  const now = new Date().toISOString();
  await runTransaction(db, async (tx) => {
    const existing = await tx.get(memberRef);
    tx.set(
      memberRef,
      withoutUndefined({ ...(existing.exists() ? {} : { created_at: now }), ...patch, updated_at: now }),
      { merge: true }
    );
  });
};

const randomPassword = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return `Pv1!${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
};

const ACCOUNT_ERRORS = {
  "auth/email-already-in-use": "This email already has a login. Approve it from the client list instead.",
  "auth/invalid-email": "That email address doesn't look right. Please check it.",
  "auth/network-request-failed": "Can't reach the server. Check your internet connection and try again.",
  "auth/admin-restricted-operation": "New logins are switched off in the Firebase console. Switch sign-up back on there first.",
  "auth/too-many-requests": "Too many tries in a short time. Please wait a few minutes.",
};

/** Sends (or sends again) the email a client uses to choose their own password. */
export const sendPasswordSetup = async (email) => {
  await sendPasswordResetEmail(auth, email);
};

/**
 * Admin only: creates a client's login and gives it access.
 * Returns { uid, emailSent }. When emailSent is false the account works, and the email can be
 * sent again with sendPasswordSetup(email).
 */
export const createClientAccount = async ({ email, name }) => {
  if (isDemoMode()) throw new Error("Client accounts can't be created in the demo.");
  const cleanEmail = text(email).trim().toLowerCase();
  const cleanName = text(name).trim();
  if (!cleanEmail) throw new Error("Please enter the client's email address.");
  if (!cleanName) throw new Error("Please enter the client's name.");

  const secondary = openSecondaryAuth();
  try {
    // Nobody ever sees this password: the client picks their own through the email.
    const { user } = await createUserWithEmailAndPassword(secondary.auth, cleanEmail, randomPassword());
    try {
      const now = new Date().toISOString();
      const batch = writeBatch(db);
      batch.set(doc(db, "members", user.uid), {
        status: "active", email: cleanEmail, name: cleanName, created_at: now, updated_at: now,
      });
      batch.set(doc(db, "users", user.uid), {
        manager_name: cleanName, email: cleanEmail, default_currency: "PHP", created_at: now,
      });
      await batch.commit();
    } catch (err) {
      // Without its records the login is useless and would block using this email again.
      await user.delete().catch(() => {});
      throw err;
    }
    const emailSent = await sendPasswordResetEmail(secondary.auth, cleanEmail).then(() => true, (err) => {
      console.warn("Password email was not sent:", err?.code);
      return false;
    });
    return { uid: user.uid, emailSent };
  } catch (err) {
    console.warn("Could not create client account:", err?.code || err?.message);
    throw friendlyError(err?.code || "unknown", ACCOUNT_ERRORS[err?.code] || "The account couldn't be created. Please try again.");
  } finally {
    secondary.close().catch(() => {});
  }
};

/**
 * Admin only: every client that has a member record, a profile or a building.
 * Clients without any building are included, so the owner can build their first one.
 * Each entry is { uid, name, email, status, label, buildings: [names] }.
 */
export function useAllClients(enabled) {
  const { data: buildings } = useLive(enabled && "all buildings", () => collection(db, "buildings"), rowsOf);
  const { data: profiles } = useLive(enabled && "all profiles", () => collection(db, "users"), rowsOf);
  const { members } = useMembers(enabled);

  return useMemo(() => {
    const byUid = new Map();
    const entry = (uid) => {
      if (!byUid.has(uid)) byUid.set(uid, { uid, name: "", email: "", status: "none", buildings: [] });
      return byUid.get(uid);
    };
    // The owner's own names win over what clients call themselves, so nobody can pose as someone else.
    members.forEach((m) => Object.assign(entry(m.uid), { name: text(m.name), email: text(m.email), status: text(m.status) || "none" }));
    profiles.forEach((p) => {
      const client = entry(p.id);
      client.name = client.name || text(p.manager_name || p.display_name || p.name);
      client.email = client.email || text(p.email);
    });
    buildings.forEach((b) => {
      if (b.user_id) entry(text(b.user_id)).buildings.push(text(b.name) || "Untitled");
    });
    return [...byUid.values()]
      .map((c) => {
        const title = c.name || c.buildings.slice(0, 2).join(", ") || "Client";
        return { ...c, label: `${title} (${c.email || c.uid.slice(0, 6)})` };
      })
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [members, profiles, buildings]);
}

// These limits match firestore.rules, which reject anything longer.
export const INQUIRY_LIMITS = { name: 100, contact: 120, buildings: 60, message: 2000 };

/** Public: the "contact us" form. Works without a login, and from inside the demo. */
export const submitInquiry = async ({ name, contact, buildings, message }) => {
  const clean = (value, field) => text(value).trim().slice(0, INQUIRY_LIMITS[field]);
  const inquiry = {
    name: clean(name, "name"),
    contact: clean(contact, "contact"),
    buildings: clean(buildings, "buildings"),
    message: clean(message, "message"),
    status: "new",
    created_at: live.serverTimestamp(),
  };
  if (!inquiry.name || !inquiry.contact) {
    throw new Error("Please add your name and a phone number or email so we can reply.");
  }
  if (typeof navigator !== "undefined" && navigator.onLine === false) throw unreachable();
  let timer;
  try {
    await Promise.race([
      live.addDoc(live.collection(db, "inquiries"), inquiry),
      // Writes wait forever while offline, and the form would keep saying "Sending".
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(unreachable()), 25000);
      }),
    ]);
  } catch (err) {
    console.warn("Inquiry was not sent:", err?.code);
    throw err?.code === "unavailable"
      ? unreachable()
      : friendlyError(err?.code || "unknown", "Your message couldn't be sent. Please try again.");
  } finally {
    clearTimeout(timer);
  }
};

/** Admin only: messages from the public form, newest first. */
export function useInquiries(enabled) {
  const { data: inquiries, ...status } = useLive(
    enabled && "inquiries",
    () => collection(db, "inquiries"),
    (snapshot) => rowsOf(snapshot)
      // Stored as a server time so senders can't fake it. The rest of the app uses ISO text.
      .map((i) => ({ ...i, created_at: i.created_at?.toDate?.().toISOString() || text(i.created_at) }))
      .sort(newestFirst("created_at"))
  );
  return { inquiries, ...status };
}

export const updateInquiry = async (id, patch) => {
  await updateDoc(doc(db, "inquiries", id), { ...patch, updated_at: new Date().toISOString() });
};

export const deleteInquiry = async (id) => {
  await deleteDoc(doc(db, "inquiries", id));
};

// ─── Staff Hooks ──────────────────────────────────────────────────────────────

export function useStaff(userId, buildingId) {
  const { data: allStaff, ...status } = useLive(
    userId && `staff of ${userId}`,
    () => query(collection(db, "staff"), where("user_id", "==", userId)),
    (snapshot) => rowsOf(snapshot).sort((a, b) => text(a.name).localeCompare(text(b.name)))
  );
  const staff = useMemo(
    () => (buildingId
      ? allStaff.filter((s) => !s.assigned_properties?.length || s.assigned_properties.includes(buildingId))
      : allStaff),
    [allStaff, buildingId]
  );
  return { staff, ...status };
}

export function useStaffErrands(staffId, userId) {
  // Both filters are required: the rules refuse a query that doesn't name its owner.
  const owner = userId || currentUid();
  const { data: errands, ...status } = useLive(
    staffId && owner && `errands of ${staffId} for ${owner}`,
    () => query(collection(db, "errands"), where("user_id", "==", owner), where("staff_id", "==", staffId)),
    (snapshot) => rowsOf(snapshot).sort(newestFirst("date"))
  );
  return { errands, ...status };
}

export const addStaffDoc = async (data) => {
  return await addDoc(collection(db, "staff"), {
    ...data,
    user_id: data.user_id || currentUid(),
    petty_cash_balance: 0,
    created_at: new Date().toISOString(),
  });
};

export const updateStaffDoc = async (staffId, data) => {
  await updateDoc(doc(db, "staff", staffId), data);
};

export const deleteStaffDoc = async (staffId) => {
  await deleteDoc(doc(db, "staff", staffId));
};

export const addErrandDoc = async (data) => {
  return await addDoc(collection(db, "errands"), {
    ...data,
    user_id: data.user_id || currentUid(),
    created_at: new Date().toISOString(),
  });
};

export const updateErrandDoc = async (errandId, data) => {
  await updateDoc(doc(db, "errands", errandId), data);
};

export const deleteErrandDoc = async (errandId) => {
  await deleteWithFiles(doc(db, "errands", errandId), ["receipt_url"]);
};

export const giveCashAdvance = async (staffId, amount, title, userId) => {
  // One batch with a server-side add, so two advances at once are both counted.
  const batch = writeBatch(db);
  batch.set(doc(collection(db, "errands")), {
    staff_id: staffId,
    user_id: userId || currentUid(),
    type: "cash_advance",
    title: title || "Cash Advance",
    date: todayLocalISO(),
    amount: Number(amount) || 0,
    is_paid: false,
    receipt_url: null,
    created_at: new Date().toISOString(),
  });
  batch.update(doc(db, "staff", staffId), { petty_cash_balance: increment(Number(amount) || 0) });
  await batch.commit();
};

export const settleStaffLedger = async (staffId, errandIds) => {
  const batch = writeBatch(db);
  errandIds.forEach((id) => batch.update(doc(db, "errands", id), { is_paid: true }));
  batch.update(doc(db, "staff", staffId), { petty_cash_balance: 0 });
  await batch.commit();
};

// ─── Records with attached files ──────────────────────────────────────────────

const fileRefsIn = (data, fields) =>
  new Set(fields.flatMap((f) => data?.[f] || []).filter((v) => typeof v === "string" && v));

// The files go first: if that fails the record is still there, so the user can try again
// instead of leaving a file behind that nothing points to.
const deleteWithFiles = async (recordRef, fields) => {
  const snap = await getDoc(recordRef);
  if (snap.exists()) await Promise.all([...fileRefsIn(snap.data(), fields)].map(deleteStoredFile));
  await deleteDoc(recordRef);
};

// ─── Maintenance Hooks ────────────────────────────────────────────────────────

const TICKET_FILES = ["receipt_urls", "payment_receipt_url"];

export function useMaintenanceTickets(buildingId, userId) {
  const owner = userId || currentUid();
  const { data: tickets, ...status } = useLive(
    buildingId && owner && `tickets in ${buildingId} for ${owner}`,
    () => query(collection(db, "maintenance"), where("building_id", "==", buildingId), where("user_id", "==", owner)),
    (snapshot) => rowsOf(snapshot).sort(newestFirst("created_at"))
  );
  return { tickets, ...status };
}

export const addMaintenanceTicketDoc = async (data) => {
  return await addDoc(collection(db, "maintenance"), {
    ...data,
    user_id: data.user_id || currentUid(),
    status: data.status || "reported",
    is_paid: false,
    receipt_urls: data.receipt_urls || [],
    created_at: new Date().toISOString(),
  });
};

export const updateMaintenanceTicketDoc = async (ticketId, data) => {
  await updateDoc(doc(db, "maintenance", ticketId), data);
};

export const deleteMaintenanceTicketDoc = async (ticketId) => {
  await deleteWithFiles(doc(db, "maintenance", ticketId), TICKET_FILES);
};

// ─── User Profile Hooks ───────────────────────────────────────────────────────

export function useUserProfile(userId) {
  const fallback = useMemo(() => (userId ? { id: userId, default_currency: "PHP" } : null), [userId]);
  const { data: profile, ...status } = useLive(
    userId && `profile of ${userId}`,
    () => doc(db, "users", userId),
    (snapshot) => (snapshot.exists() ? { ...snapshot.data(), id: snapshot.id } : fallback),
    null
  );
  // A failed load still needs a usable profile; `error` says whether it is the real one.
  return { profile: profile || (status.error ? fallback : null), ...status };
}

export const updateUserProfile = async (userId, data) => {
  const docRef = doc(db, "users", userId);
  await setDoc(docRef, data, { merge: true });
};

/**
 * Permanently removes everything a user owns. Throws if any part fails, and removes the
 * profile last, so it can simply be run again. Never delete the login when this throws:
 * without the login nobody but the admin could reach what is left.
 */
export const deleteUserData = async (userId, includeBuildings = true) => {
  if (!userId) return;

  if (includeBuildings) {
    const ownedBy = (name) => getDocs(query(collection(db, name), where("user_id", "==", userId)));
    const buildings = await ownedBy("buildings");
    for (const building of buildings.docs) await deleteBuilding(building.id);

    // Tickets are looked up again because some may belong to buildings that are long gone.
    const leftovers = await Promise.all(["staff", "errands", "maintenance"].map(ownedBy));
    await commitInOrder(leftovers.flatMap((s) => s.docs).map((d) => (batch) => batch.delete(d.ref)));
    await deleteStorageFolder(`users/${userId}`);
  }

  await deleteDoc(doc(db, "users", userId));
};

// --- Property Documents Suite ---
const DOCUMENT_FILES = ["file_url", "thumbnail_url"];

export function usePropertyDocuments(buildingId) {
  const { data: documents, ...status } = useLive(
    buildingId && `documents in ${buildingId}`,
    // Sorted here so documents without created_at are not left out
    () => query(collection(db, "buildings", buildingId, "documents")),
    (snapshot) => rowsOf(snapshot).sort(newestFirst("created_at"))
  );
  return { documents, ...status };
}

export const addPropertyDocument = async (buildingId, data) => {
  return await addDoc(collection(db, "buildings", buildingId, "documents"), {
    ...data,
    created_at: new Date().toISOString(),
  });
};

export const updatePropertyDocument = async (buildingId, docId, data) => {
  const recordRef = doc(db, "buildings", buildingId, "documents", docId);
  const before = (await getDoc(recordRef)).data();
  await updateDoc(recordRef, data);
  // The record is already saved, so a replaced file that can't be removed must not look like a failed save.
  const kept = fileRefsIn({ ...before, ...data }, DOCUMENT_FILES);
  const replaced = [...fileRefsIn(before, DOCUMENT_FILES)].filter((f) => !kept.has(f));
  await Promise.all(replaced.map((f) =>
    deleteStoredFile(f).catch((err) => console.warn("Old file was not removed:", err?.code))));
};

export const deletePropertyDocument = async (buildingId, docId) => {
  await deleteWithFiles(doc(db, "buildings", buildingId, "documents", docId), DOCUMENT_FILES);
};
