// Where uploaded files live. Records only ever hold a short reference to a file:
//   https://...                      Firebase Storage
//   fsfile:{buildingId}/{fileId}     split into pieces inside Firestore
//   data:...                         old records only, never written any more
// Firebase Storage needs a paid plan, so production currently uses the second kind.
import { ref, uploadBytesResumable, getDownloadURL, deleteObject, listAll } from "firebase/storage";
import { storage, auth, usingEmulators, storageHost } from "@/lib/firebase";
import { db, Bytes, collection, doc, getDoc, getDocs, setDoc, updateDoc, writeBatch } from "@/lib/db";
import { isDemoMode } from "@/lib/demo/mode";
import { compressImage } from "@/lib/imageUtils";

// Keep these three in sync with firestore.rules (files and chunks).
const MAX_FIRESTORE_FILE = 5 * 1024 * 1024;
const CHUNK_BYTES = 500 * 1024;
const FILE_TYPES = [
  "image/jpeg", "image/png", "image/webp", "image/gif", "image/heic", "image/heif", "image/avif",
  "application/pdf", "model/gltf-binary",
];
const TYPE_BY_EXTENSION = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif",
  heic: "image/heic", heif: "image/heif", avif: "image/avif", pdf: "application/pdf", glb: "model/gltf-binary",
};
// A single piece that has not gone through after this long is a dead connection, not a slow one.
const STALL_MS = 90000;

const fail = (code, message) => Object.assign(new Error(message), { code });
const OFFLINE_MESSAGE = "The file didn't upload. Check your internet connection and try again.";

const typeOf = (file) => {
  const extension = (file.name || "").split(".").pop().toLowerCase();
  const type = (file.type || TYPE_BY_EXTENSION[extension] || "").toLowerCase();
  return FILE_TYPES.includes(type) ? type : null;
};

const buildingIdFromPath = (path) =>
  /^(?:users\/[^/]+\/)?(?:buildings|documents|maintenance|maintenance_payments)\/([^/]+)\//.exec(path || "")?.[1] || null;

// ─── Is Firebase Storage usable in this project? ──────────────────────────────

let storageCheck = null;

// Google answers 404 when the project has no bucket. Asking first avoids waiting out
// the SDK's retries on every upload. Only a clear answer is remembered.
const storageIsUsable = () => {
  storageCheck = storageCheck || (async () => {
    const bucket = storage.app.options.storageBucket;
    if (!bucket) return false;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const res = await fetch(`${storageHost}/v0/b/${bucket}/o?maxResults=1`, { signal: controller.signal });
      if (res.status >= 500) storageCheck = null;
      // 401/403 only means "sign in first", so the bucket is there.
      return res.ok || res.status === 401 || res.status === 403;
    } catch {
      storageCheck = null;
      return false;
    } finally {
      clearTimeout(timer);
    }
  })();
  return storageCheck;
};

// ─── Uploading ────────────────────────────────────────────────────────────────

/**
 * Stores a file and returns the reference to save on a record.
 * onProgress receives a number from 0 to 1. Throws an Error with a message that can be
 * shown to the user; it never falls back to a shrunken copy.
 */
export const uploadFile = async (path, file, { buildingId, compress = true, onProgress } = {}) => {
  if (!file) return null;
  if (typeof file === "string") return file;

  const upload = compress ? await compressImage(file) : file;
  const type = typeOf(upload);
  if (!type) throw fail("file/type", "This kind of file can't be uploaded. Please use a photo or a PDF.");
  if (!upload.size) throw fail("file/empty", "This file is empty. Please choose another one.");
  const report = (fraction) => onProgress?.(Math.min(1, fraction));

  if (isDemoMode()) return keepForDemo(upload, type, report);
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    throw fail("file/offline", "You're offline. Connect to the internet and try again.");
  }

  const ownerBuilding = buildingId || buildingIdFromPath(path);
  if (await storageIsUsable()) {
    try {
      return await uploadToStorage(path, ownerBuilding, upload, type, report);
    } catch (err) {
      if (err?.code === "storage/retry-limit-exceeded") throw fail("file/offline", OFFLINE_MESSAGE);
      // A bucket whose billing lapsed still answers the check above, then refuses uploads.
      console.warn("Firebase Storage refused the upload, using the database instead:", err?.code || err?.message);
    }
  }
  return uploadToFirestore(ownerBuilding, upload, type, report);
};

// 3D models are only accepted as GLB and must never be re-encoded.
export const uploadModelFile = (path, file, options = {}) =>
  uploadFile(path, file.type === "model/gltf-binary" ? file : new File([file], file.name, { type: "model/gltf-binary" }), {
    ...options,
    compress: false,
  });

const uploadToStorage = (path, buildingId, file, type, report) => {
  // Access is decided by the first folder, so every upload has to sit under one the rules know.
  let target = path;
  if (!/^(users|buildings)\//.test(path)) {
    target = buildingId ? `buildings/${buildingId}/${path}` : `users/${auth.currentUser?.uid}/files/${path}`;
  }
  const storageRef = ref(storage, target);
  return new Promise((resolve, reject) => {
    const task = uploadBytesResumable(storageRef, file, { contentType: type });
    task.on(
      "state_changed",
      (snap) => report(snap.totalBytes ? snap.bytesTransferred / snap.totalBytes : 0),
      reject,
      () => getDownloadURL(storageRef).then(resolve, reject)
    );
  });
};

const uploadToFirestore = async (buildingId, file, type, report) => {
  if (!buildingId) throw fail("file/no-building", "Open a property first, then add the file there.");
  if (file.size > MAX_FIRESTORE_FILE) {
    const mb = (file.size / 1024 / 1024).toFixed(1);
    throw fail("file/too-large", `This file is ${mb} MB. The limit is 5 MB, so please choose a smaller one.`);
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const chunkCount = Math.ceil(bytes.length / CHUNK_BYTES);
  const fileRef = doc(collection(db, "buildings", buildingId, "files"));
  const reference = `fsfile:${buildingId}/${fileRef.id}`;

  try {
    // The file record goes first, marked incomplete, so a broken upload can always be found and cleaned up.
    await settleOrStall(setDoc(fileRef, {
      name: (file.name || "file").slice(0, 200),
      content_type: type,
      size: bytes.length,
      chunk_count: chunkCount,
      complete: false,
      created_at: new Date().toISOString(),
    }));
    for (let n = 0; n < chunkCount; n++) {
      const piece = bytes.slice(n * CHUNK_BYTES, (n + 1) * CHUNK_BYTES);
      await settleOrStall(setDoc(chunkRef(buildingId, fileRef.id, n), { n, data: Bytes.fromUint8Array(piece) }));
      report((n + 1) / (chunkCount + 1));
    }
    await settleOrStall(updateDoc(fileRef, { complete: true }));
    report(1);
    return reference;
  } catch (err) {
    console.warn("File upload failed:", err?.code || err?.message);
    deleteStoredFile(reference).catch(() => {});
    if (err?.code === "permission-denied") {
      throw fail("file/denied", "You don't have access to add files to this property.");
    }
    throw fail(err?.code || "file/failed", OFFLINE_MESSAGE);
  }
};

const chunkRef = (buildingId, fileId, n) =>
  doc(db, "buildings", buildingId, "files", fileId, "chunks", String(n));

// Firestore writes wait forever while offline, which would leave the button on "Uploading".
const settleOrStall = (write) => {
  let timer;
  const stalled = new Promise((_, reject) => {
    timer = setTimeout(() => reject(fail("file/offline", OFFLINE_MESSAGE)), STALL_MS);
  });
  return Promise.race([write, stalled]).finally(() => clearTimeout(timer));
};

// ─── Reading ──────────────────────────────────────────────────────────────────

const MAX_CACHED_URLS = 120;
const urlCache = new Map();
const demoFiles = new Map();

const keepForDemo = (file, type, report) => {
  const reference = `fsfile:demo/${Math.random().toString(36).slice(2)}`;
  demoFiles.set(reference, new Blob([file], { type }));
  report(1);
  return reference;
};

const parseFileRef = (value) => {
  const match = /^fsfile:([^/]+)\/([^/]+)$/.exec(value);
  return match ? { buildingId: match[1], fileId: match[2] } : null;
};

// A blob: page runs with this site's own permissions, so the type is never taken on trust:
// a "photo" that is really a web page must not open as one.
const safeBlob = (parts, type) =>
  new Blob(parts, { type: FILE_TYPES.includes(type) ? type : "application/octet-stream" });

/**
 * Turns a stored reference into a URL for <img src> or a new tab. Repeated calls share one
 * result. Rejects for anything that is not a known kind of file, such as javascript: links.
 */
export const resolveFileUrl = (value) => {
  const key = typeof value === "string" ? value.trim() : "";
  if (urlCache.has(key)) return urlCache.get(key);

  const pending = openRef(key);
  urlCache.set(key, pending);
  pending.catch(() => urlCache.delete(key));
  if (urlCache.size > MAX_CACHED_URLS) {
    const [oldest, url] = urlCache.entries().next().value;
    urlCache.delete(oldest);
    url.then((u) => u.startsWith("blob:") && URL.revokeObjectURL(u)).catch(() => {});
  }
  return pending;
};

const openRef = async (value) => {
  if (/^https:\/\//i.test(value)) return value;
  if (usingEmulators && /^http:\/\/(127\.0\.0\.1|localhost):/i.test(value)) return value;
  // Pictures that ship with the app, such as the default property photo.
  if (/^\/(?![/\\])/.test(value)) return value;
  if (/^data:/i.test(value)) return URL.createObjectURL(blobFromDataUrl(value));

  const demoFile = demoFiles.get(value);
  if (demoFile) return URL.createObjectURL(demoFile);
  const target = parseFileRef(value);
  if (!target) throw fail("file/unknown", "This file link can't be opened.");
  return URL.createObjectURL(await readFromFirestore(target));
};

// Browsers refuse to open data: links in a new tab, so old embedded files become blobs too.
const blobFromDataUrl = (value) => {
  const comma = value.indexOf(",");
  const header = value.slice(5, comma).toLowerCase();
  const type = header.split(";")[0];
  if (comma < 0 || !FILE_TYPES.includes(type)) throw fail("file/unknown", "This file link can't be opened.");
  const body = value.slice(comma + 1);
  const raw = /;base64$/.test(header) ? atob(body) : decodeURIComponent(body);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return safeBlob([bytes], type);
};

const readFromFirestore = async ({ buildingId, fileId }) => {
  const missing = () => fail("file/missing", "This file is no longer available.");
  const meta = await getDoc(doc(db, "buildings", buildingId, "files", fileId));
  if (!meta.exists() || !meta.data().complete) throw missing();
  const { chunk_count, content_type, size } = meta.data();
  const chunks = await Promise.all(
    Array.from({ length: chunk_count }, (_, n) => getDoc(chunkRef(buildingId, fileId, n)))
  );
  if (!chunks.every((c) => c.exists())) throw missing();
  const blob = safeBlob(chunks.map((c) => c.data().data.toUint8Array()), content_type);
  if (blob.size !== size) throw missing();
  return blob;
};

// ─── Deleting ─────────────────────────────────────────────────────────────────

const isGone = (err) => /object-not-found|bucket-not-found/.test(err?.code || "");

/** Removes the file behind a reference. Already gone counts as success; anything else throws. */
export const deleteStoredFile = async (value) => {
  if (typeof value !== "string" || !value) return;
  const cached = urlCache.get(value);
  urlCache.delete(value);
  cached?.then((u) => u.startsWith("blob:") && URL.revokeObjectURL(u)).catch(() => {});
  if (demoFiles.delete(value) || isDemoMode()) return;

  const target = parseFileRef(value);
  if (target) {
    const fileRef = doc(db, "buildings", target.buildingId, "files", target.fileId);
    const meta = await getDoc(fileRef);
    if (!meta.exists()) return;
    const batch = writeBatch(db);
    fileDocRefs(target.buildingId, meta).forEach((r) => batch.delete(r));
    await batch.commit();
    return;
  }

  // Only files in our own bucket: an outside link someone pasted is not ours to delete.
  if (!value.startsWith(`${storageHost}/`) || !(await storageIsUsable())) return;
  try {
    await deleteObject(ref(storage, value));
  } catch (err) {
    if (!isGone(err)) throw err;
  }
};

// Piece ids are counted, not listed, because listing would download the whole file.
const fileDocRefs = (buildingId, fileSnap) => [
  ...Array.from({ length: fileSnap.data().chunk_count || 0 }, (_, n) => chunkRef(buildingId, fileSnap.id, n)),
  fileSnap.ref,
];

/** Every Firestore record that makes up this building's stored files. */
export const listFileDocRefs = async (buildingId) => {
  const files = await getDocs(collection(db, "buildings", buildingId, "files"));
  return files.docs.flatMap((f) => fileDocRefs(buildingId, f));
};

/** Empties a Storage folder. Does nothing when the project has no Storage. */
export const deleteStorageFolder = async (path) => {
  if (isDemoMode() || !(await storageIsUsable())) return;
  const clear = async (folder) => {
    const { items, prefixes } = await listAll(folder);
    await Promise.all(items.map((item) => deleteObject(item).catch((err) => {
      if (!isGone(err)) throw err;
    })));
    await Promise.all(prefixes.map(clear));
  };
  try {
    await clear(ref(storage, path));
  } catch (err) {
    if (!isGone(err)) throw err;
  }
};
