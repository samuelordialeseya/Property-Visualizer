import { initializeApp, getApps, getApp, deleteApp } from "firebase/app";
import { getFirestore, initializeFirestore, memoryLocalCache, connectFirestoreEmulator } from "firebase/firestore";
import { 
  getAuth, 
  connectAuthEmulator,
  initializeAuth, 
  browserLocalPersistence,
  indexedDBLocalPersistence, 
  browserSessionPersistence, 
  inMemoryPersistence 
} from "firebase/auth";
import { getStorage, connectStorageEmulator } from "firebase/storage";

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID
};

// Initialize Firebase (singleton pattern for Next.js)
const app = !getApps().length ? initializeApp(firebaseConfig) : getApp();

// Use memoryLocalCache to eliminate IndexedDB database lock/closure errors on mobile devices
let db;
try {
  db = initializeFirestore(app, {
    localCache: memoryLocalCache(),
  });
} catch {
  db = getFirestore(app);
}

// On mobile browsers (Safari, private mode, webviews), IndexedDB connections frequently
// abort or throw "database is closing" when the tab is hidden or backgrounded.
// Prioritizing browserLocalPersistence (localStorage) guarantees fast, synchronous, persistent auth
// that never disconnects on mobile tab hide/sleep.
let auth;
try {
  if (typeof window !== "undefined") {
    auth = initializeAuth(app, {
      persistence: [browserLocalPersistence, indexedDBLocalPersistence, browserSessionPersistence, inMemoryPersistence]
    });
  } else {
    auth = getAuth(app);
  }
} catch {
  auth = getAuth(app);
}

const storage = getStorage(app);
// The SDK keeps retrying a stuck upload for 10 minutes by default. Two is enough to ride
// out weak mobile data and still tell the user that it failed.
storage.maxUploadRetryTime = 120000;
storage.maxOperationRetryTime = 30000;

export const usingEmulators = process.env.NEXT_PUBLIC_USE_EMULATORS === "1";
// "auth,firestore,storage". The automated tests use their own ports.
const [AUTH_PORT, FIRESTORE_PORT, STORAGE_PORT] =
  (process.env.NEXT_PUBLIC_EMULATOR_PORTS || "9099,8080,9199").split(",").map(Number);
export const storageHost = usingEmulators ? `http://127.0.0.1:${STORAGE_PORT}` : "https://firebasestorage.googleapis.com";

// Local development and QA only: point every service at the Firebase emulators.
if (usingEmulators && !globalThis.__pvEmulators) {
  globalThis.__pvEmulators = true;
  connectAuthEmulator(auth, `http://127.0.0.1:${AUTH_PORT}`, { disableWarnings: true });
  connectFirestoreEmulator(db, "127.0.0.1", FIRESTORE_PORT);
  connectStorageEmulator(storage, "127.0.0.1", STORAGE_PORT);
}

// Creating a login signs that login in. Doing it on a second, throwaway app keeps the
// admin signed in on the main one.
export const openSecondaryAuth = () => {
  const secondary = initializeApp(firebaseConfig, `client-setup-${Date.now()}`);
  const secondaryAuth = initializeAuth(secondary, { persistence: inMemoryPersistence });
  if (usingEmulators) connectAuthEmulator(secondaryAuth, `http://127.0.0.1:${AUTH_PORT}`, { disableWarnings: true });
  return { auth: secondaryAuth, close: () => deleteApp(secondary) };
};

export { app, db, auth, storage };
