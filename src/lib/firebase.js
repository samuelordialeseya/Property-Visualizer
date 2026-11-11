import { initializeApp, getApps, getApp } from "firebase/app";
import { getFirestore, initializeFirestore, memoryLocalCache } from "firebase/firestore";
import { 
  getAuth, 
  initializeAuth, 
  browserLocalPersistence,
  indexedDBLocalPersistence, 
  browserSessionPersistence, 
  inMemoryPersistence 
} from "firebase/auth";
import { getStorage } from "firebase/storage";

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

export { app, db, auth, storage };
