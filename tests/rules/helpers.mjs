import { initializeApp } from "firebase/app";
import * as A from "firebase/auth";
import * as F from "firebase/firestore";
import * as S from "firebase/storage";

export const ADMIN_UID = "XGeCp1RzqLWtq0uHhLeE4LdMzp82";
const PROJECT = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
const BUCKET = `${PROJECT}.appspot.com`;
const [AUTH, FIRESTORE, STORAGE] = process.env.NEXT_PUBLIC_EMULATOR_PORTS.split(",").map(Number);
const OWNER = { Authorization: "Bearer owner", "Content-Type": "application/json" };
const ROOT = `http://127.0.0.1:${FIRESTORE}/v1/projects/${PROJECT}/databases/(default)/documents`;

F.setLogLevel("silent");

const encode = (v) => {
  if (v === null || v === undefined) return { nullValue: null };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(encode) } };
  if (typeof v === "object") return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, encode(x)])) } };
  if (typeof v === "number") return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === "boolean") return { booleanValue: v };
  return { stringValue: v };
};

/** Writes a record with the rules switched off. */
export const plant = async (path, data) => {
  const res = await fetch(`${ROOT}/${path}`, { method: "PATCH", headers: OWNER, body: JSON.stringify({ fields: encode(data).mapValue.fields }) });
  if (!res.ok) throw new Error(`${path}: ${await res.text()}`);
};

/** Whether a record exists, with the rules switched off. */
export const stored = async (path) => {
  const res = await fetch(`${ROOT}/${path}`, { headers: OWNER });
  return res.ok ? (await res.json()).fields || {} : null;
};

export const createLogin = (uid) =>
  fetch(`http://127.0.0.1:${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts`, {
    method: "POST", headers: OWNER, body: JSON.stringify({ localId: uid, email: `${uid.toLowerCase()}@test.local`, password: "test1234" }),
  });

export const connect = async (name, uid) => {
  const app = initializeApp({ projectId: PROJECT, apiKey: "fake", storageBucket: BUCKET }, name);
  const auth = A.initializeAuth(app, { persistence: A.inMemoryPersistence });
  A.connectAuthEmulator(auth, `http://127.0.0.1:${AUTH}`, { disableWarnings: true });
  const db = F.getFirestore(app);
  F.connectFirestoreEmulator(db, "127.0.0.1", FIRESTORE);
  const st = S.getStorage(app);
  S.connectStorageEmulator(st, "127.0.0.1", STORAGE);
  st.maxUploadRetryTime = st.maxOperationRetryTime = 8000;
  if (uid) await A.signInWithEmailAndPassword(auth, `${uid.toLowerCase()}@test.local`, "test1234");
  return { uid, db, st };
};

let passed = 0;
const failures = [];
export const record = (ok, label, detail = "") => {
  if (ok) passed++;
  else {
    failures.push(label);
    console.log(`FAILED  ${label} ${detail}`);
  }
};

const DENIED = /permission-denied|storage\/unauthorized/;
const attempt = async (expected, label, action) => {
  let outcome = "allowed";
  try {
    await action();
  } catch (err) {
    // Only a refusal by the rules counts as "denied": any other error is a broken test.
    outcome = DENIED.test(err.code) ? "denied" : `error: ${err.code || err.message}`;
  }
  record(outcome === expected, label, `expected ${expected}, got ${outcome}`);
};
export const allowed = (label, action) => attempt("allowed", label, action);
export const denied = (label, action) => attempt("denied", label, action);

export const finish = (title) => {
  console.log(`\n${title}: ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
};
