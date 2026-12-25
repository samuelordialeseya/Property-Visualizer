// Every Firestore call in the app goes through this file, so the public demo can swap
// the real database for an in-memory one without any screen knowing about it.
import * as real from "firebase/firestore";
import * as memory from "@/lib/demo/memoryFirestore";
import { isDemoMode } from "@/lib/demo/mode";
import { db } from "@/lib/firebase";

export { db };

// Chosen per call, not at import time: one tab can move between /demo and /app.
// The real function is passed by name so unused parts of the SDK are still dropped.
const route = (name, realFn) => (...args) => (isDemoMode() ? memory[name] : realFn)(...args);

export const collection = route("collection", real.collection);
export const collectionGroup = route("collectionGroup", real.collectionGroup);
export const doc = route("doc", real.doc);
export const query = route("query", real.query);
export const where = route("where", real.where);
export const orderBy = route("orderBy", real.orderBy);
export const limit = route("limit", real.limit);
export const onSnapshot = route("onSnapshot", real.onSnapshot);
export const addDoc = route("addDoc", real.addDoc);
export const setDoc = route("setDoc", real.setDoc);
export const updateDoc = route("updateDoc", real.updateDoc);
export const deleteDoc = route("deleteDoc", real.deleteDoc);
export const getDoc = route("getDoc", real.getDoc);
export const getDocs = route("getDocs", real.getDocs);
export const getDocsFromServer = route("getDocsFromServer", real.getDocsFromServer);
export const writeBatch = route("writeBatch", real.writeBatch);
export const runTransaction = route("runTransaction", real.runTransaction);
export const serverTimestamp = route("serverTimestamp", real.serverTimestamp);
export const deleteField = route("deleteField", real.deleteField);
export const increment = route("increment", real.increment);
export const arrayUnion = route("arrayUnion", real.arrayUnion);
export const arrayRemove = route("arrayRemove", real.arrayRemove);

// Always the real database, even inside the demo: a visitor trying the demo can still
// send an inquiry. Nothing else should use this.
export const live = {
  addDoc: real.addDoc,
  collection: real.collection,
  serverTimestamp: real.serverTimestamp,
};

// File chunks are stored as raw bytes (base64 would waste a third of the space).
// The demo keeps its files in memory, so it never needs this.
export const Bytes = real.Bytes;
