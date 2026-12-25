// The demo's database: the part of firebase/firestore this app uses, kept in memory.
// Same names, arguments and results as the real SDK, so no screen knows the difference.
// Nothing here ever touches the network. A reload starts over with the sample data.
//
// The first argument of doc(), collection(), writeBatch() and so on may be the real `db`
// object. It is ignored unless it is one of the references made here.

const failure = (code, message) => Object.assign(new Error(message), { code });

// ─── Values ───────────────────────────────────────────────────────────────────

class MemoryTimestamp {
  constructor(ms) {
    this.seconds = Math.floor(ms / 1000);
    this.nanoseconds = (ms % 1000) * 1e6;
  }
  toMillis() { return this.seconds * 1000 + this.nanoseconds / 1e6; }
  toDate() { return new Date(this.toMillis()); }
}

class FieldChange {
  constructor(kind, value) {
    this.kind = kind;
    this.value = value;
  }
}
export const serverTimestamp = () => new FieldChange("now");
export const deleteField = () => new FieldChange("delete");
export const increment = (n) => new FieldChange("increment", n);
export const arrayUnion = (...items) => new FieldChange("union", items);
export const arrayRemove = (...items) => new FieldChange("remove", items);

const isPlain = (v) => !!v && typeof v === "object" && Object.getPrototypeOf(v) === Object.prototype;

const sameValue = (a, b) => {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  if (a instanceof MemoryTimestamp || b instanceof MemoryTimestamp) {
    return a instanceof MemoryTimestamp && b instanceof MemoryTimestamp && a.toMillis() === b.toMillis();
  }
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => k in b && sameValue(a[k], b[k]));
};

// Records are copied on the way in and out: a screen that edits what it was given must
// not change the stored record, exactly as with the real database.
const copy = (value) => {
  if (Array.isArray(value)) return value.map(copy);
  if (value instanceof Date) return new MemoryTimestamp(value.getTime());
  if (!isPlain(value)) return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, copy(v)]));
};

// The real database refuses the whole write, so a bug must not be able to hide in the demo.
const assertStorable = (value, field = "") => {
  if (value === undefined) throw failure("invalid-argument", `Unsupported field value: undefined (${field || "record"})`);
  if (typeof value === "function") throw failure("invalid-argument", `Unsupported field value: a function (${field})`);
  if (Array.isArray(value)) value.forEach((v, i) => assertStorable(v, `${field}[${i}]`));
  else if (isPlain(value)) Object.entries(value).forEach(([k, v]) => assertStorable(v, field ? `${field}.${k}` : k));
};

// Writes one field, applying increment(), arrayUnion() and the like to what is stored.
const putField = (target, key, value) => {
  if (!(value instanceof FieldChange)) {
    target[key] = isPlain(value) ? fresh(value) : copy(value);
    return;
  }
  const before = target[key];
  const list = Array.isArray(before) ? before : [];
  if (value.kind === "delete") delete target[key];
  else if (value.kind === "now") target[key] = new MemoryTimestamp(Date.now());
  else if (value.kind === "increment") target[key] = (typeof before === "number" ? before : 0) + value.value;
  else if (value.kind === "remove") target[key] = list.filter((v) => !value.value.some((r) => sameValue(v, r)));
  else {
    target[key] = [...list];
    value.value.forEach((v) => {
      if (!target[key].some((existing) => sameValue(existing, v))) target[key].push(copy(v));
    });
  }
};

const fresh = (data) => {
  const result = {};
  Object.entries(data).forEach(([k, v]) => putField(result, k, v));
  return result;
};

const mergeInto = (target, data) => {
  Object.entries(data).forEach(([k, v]) => {
    if (isPlain(v) && Object.keys(v).length > 0) {
      target[k] = isPlain(target[k]) ? { ...target[k] } : {};
      mergeInto(target[k], v);
    } else putField(target, k, v);
  });
};

// update() reads "tenant.name" as a path into the record
const updateInto = (target, data) => {
  Object.entries(data).forEach(([path, v]) => {
    const keys = path.split(".");
    const last = keys.pop();
    let at = target;
    keys.forEach((k) => {
      at[k] = isPlain(at[k]) ? { ...at[k] } : {};
      at = at[k];
    });
    putField(at, last, v);
  });
};

// ─── References ───────────────────────────────────────────────────────────────

const newId = () => {
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  return Array.from({ length: 20 }, () => letters[Math.floor(Math.random() * letters.length)]).join("");
};

class Reference {
  constructor(path) {
    this.path = path;
    this.id = path.slice(path.lastIndexOf("/") + 1);
  }
}
class CollectionReference extends Reference {
  type = "collection";
  get parent() {
    const cut = this.path.lastIndexOf("/");
    return cut < 0 ? null : new DocumentReference(this.path.slice(0, cut));
  }
}
class DocumentReference extends Reference {
  type = "document";
  get parent() { return new CollectionReference(this.path.slice(0, this.path.lastIndexOf("/"))); }
}

const join = (from, segments) => {
  const base = from instanceof Reference ? [from.path] : [];
  const parts = [...base, ...segments].map(String).join("/").split("/");
  if (parts.some((p) => !p)) throw failure("invalid-argument", "A record address has an empty part.");
  return parts;
};

export const collection = (from, ...segments) => {
  const parts = join(from, segments);
  if (parts.length % 2 === 0) throw failure("invalid-argument", `Not a collection: ${parts.join("/")}`);
  return new CollectionReference(parts.join("/"));
};

export const doc = (from, ...segments) => {
  const parts = join(from, from instanceof CollectionReference && segments.length === 0 ? [newId()] : segments);
  if (parts.length % 2 === 1) throw failure("invalid-argument", `Not a document: ${parts.join("/")}`);
  return new DocumentReference(parts.join("/"));
};

// ─── Queries ──────────────────────────────────────────────────────────────────

class Query {
  type = "query";
  constructor(source, constraints) {
    this.source = source;
    this.constraints = constraints;
  }
}

export const collectionGroup = (_db, id) => new Query({ group: id }, []);
export const where = (field, op, value) => ({ kind: "where", field, op, value });
export const orderBy = (field, direction = "asc") => ({ kind: "orderBy", field, direction });
export const limit = (count) => ({ kind: "limit", count });
export const query = (from, ...constraints) =>
  from instanceof Query
    ? new Query(from.source, [...from.constraints, ...constraints])
    : new Query({ path: from.path }, constraints);

const fieldOf = (data, path) =>
  path.split(".").reduce((at, key) => (isPlain(at) ? at[key] : undefined), data);

const comparable = (v) => (v instanceof MemoryTimestamp || v instanceof Date ? Number(v.toMillis?.() ?? v) : v);
const compare = (a, b) => {
  const [x, y] = [comparable(a), comparable(b)];
  return x < y ? -1 : x > y ? 1 : 0;
};
const ordered = (a, b) => typeof comparable(a) === typeof comparable(b) && a !== null && b !== null;

const TESTS = {
  "==": (v, x) => sameValue(v, x),
  "!=": (v, x) => v !== null && !sameValue(v, x),
  "<": (v, x) => ordered(v, x) && compare(v, x) < 0,
  "<=": (v, x) => ordered(v, x) && compare(v, x) <= 0,
  ">": (v, x) => ordered(v, x) && compare(v, x) > 0,
  ">=": (v, x) => ordered(v, x) && compare(v, x) >= 0,
  in: (v, x) => x.some((item) => sameValue(v, item)),
  "not-in": (v, x) => v !== null && !x.some((item) => sameValue(v, item)),
  "array-contains": (v, x) => Array.isArray(v) && v.some((item) => sameValue(item, x)),
  "array-contains-any": (v, x) => Array.isArray(v) && v.some((item) => x.some((y) => sameValue(item, y))),
};

const parentPath = (path) => path.slice(0, path.lastIndexOf("/"));

const isIn = (source, path) => {
  const folder = parentPath(path);
  return source.group ? folder === source.group || folder.endsWith(`/${source.group}`) : folder === source.path;
};

const find = (target) => {
  const { source, constraints } = target instanceof Query ? target : query(target);
  let rows = [];
  store.forEach((data, path) => {
    if (isIn(source, path)) rows.push({ path, data });
  });
  // Without orderBy the real database sorts by address, so lists keep a steady order
  rows.sort((a, b) => (a.path < b.path ? -1 : 1));

  constraints.filter((c) => c.kind === "where").forEach(({ field, op, value }) => {
    if (value === undefined) throw failure("invalid-argument", `where("${field}") was given undefined`);
    // A record without the field never matches, whatever the test is
    rows = rows.filter(({ data }) => {
      const stored = fieldOf(data, field);
      return stored !== undefined && TESTS[op](stored, value);
    });
  });
  const orders = constraints.filter((c) => c.kind === "orderBy");
  if (orders.length) {
    rows = rows.filter(({ data }) => orders.every((o) => fieldOf(data, o.field) !== undefined));
    rows.sort((a, b) => {
      for (const { field, direction } of orders) {
        const result = compare(fieldOf(a.data, field), fieldOf(b.data, field));
        if (result) return direction === "desc" ? -result : result;
      }
      return 0;
    });
  }
  const max = constraints.find((c) => c.kind === "limit");
  return max ? rows.slice(0, max.count) : rows;
};

// ─── The store ────────────────────────────────────────────────────────────────

// Path -> record. A changed record is always a new object, so "is it still the same
// object" is all that is needed to know whether something changed.
let store = new Map();
let samples = () => ({});
const listeners = new Set();
const watchers = new Set();

/** Starts the demo with the records from build(), a function returning { path: data }. */
export const loadSampleData = (build) => {
  samples = build;
  resetSampleData();
};

/** Back to the sample data. Open screens update by themselves. */
export const resetSampleData = () => {
  store = new Map(Object.entries(samples()).map(([path, data]) => [path, copy(data)]));
  notify();
};

/** Calls fn({ path, before, after }) for every record a visitor changes. */
export const watchDemoWrites = (fn) => {
  watchers.add(fn);
  return () => watchers.delete(fn);
};

const METADATA = { fromCache: false, hasPendingWrites: false };

const documentSnapshot = (path, data) => ({
  id: path.slice(path.lastIndexOf("/") + 1),
  ref: new DocumentReference(path),
  metadata: METADATA,
  exists: () => data !== undefined,
  data: () => (data === undefined ? undefined : copy(data)),
  get: (field) => copy(fieldOf(data, field)),
});

const querySnapshot = (rows, previousRows = []) => {
  const docs = rows.map((r) => documentSnapshot(r.path, r.data));
  return {
    docs,
    size: docs.length,
    empty: docs.length === 0,
    metadata: METADATA,
    forEach: (fn) => docs.forEach((d) => fn(d)),
    docChanges: () => {
      const position = (list, path) => list.findIndex((r) => r.path === path);
      const removed = previousRows
        .filter((r) => position(rows, r.path) < 0)
        .map((r) => ({ type: "removed", doc: documentSnapshot(r.path, r.data), oldIndex: position(previousRows, r.path), newIndex: -1 }));
      const others = rows.flatMap((r, newIndex) => {
        const oldIndex = position(previousRows, r.path);
        if (oldIndex >= 0 && previousRows[oldIndex].data === r.data) return [];
        return [{ type: oldIndex < 0 ? "added" : "modified", doc: docs[newIndex], oldIndex, newIndex }];
      });
      return [...removed, ...others];
    },
  };
};

const sameRows = (a, b) =>
  a.length === b.length && a.every((row, i) => row.path === b[i].path && row.data === b[i].data);

const read = (target) =>
  target instanceof DocumentReference
    ? [{ path: target.path, data: store.get(target.path) }]
    : find(target);

const deliver = (listener) => {
  if (!listener.active) return;
  let rows;
  try {
    rows = read(listener.target);
  } catch (err) {
    listener.active = false;
    listeners.delete(listener);
    listener.error?.(err);
    return;
  }
  if (listener.rows && sameRows(listener.rows, rows)) return;
  const snapshot = listener.target instanceof DocumentReference
    ? documentSnapshot(rows[0].path, rows[0].data)
    : querySnapshot(rows, listener.rows || []);
  listener.rows = rows;
  listener.next?.(snapshot);
};

const notify = () => [...listeners].forEach(deliver);

export const onSnapshot = (target, ...args) => {
  // The options come second and may be left out. The demo is never offline, so it has no
  // metadata-only events and nothing to do with them.
  const isOptions = isPlain(args[0]) && !args[0].next && !args[0].error;
  const [next, error] = isOptions ? args.slice(1) : args;
  const observer = typeof next === "function" ? { next, error } : next || {};
  const listener = {
    target,
    next: observer.next?.bind(observer),
    error: observer.error?.bind(observer),
    active: true,
    rows: null,
  };
  listeners.add(listener);
  // Never during the call itself: callers rely on having the unsubscribe function first
  Promise.resolve().then(() => deliver(listener));
  return () => {
    listener.active = false;
    listeners.delete(listener);
  };
};

// ─── Reading and writing ──────────────────────────────────────────────────────

export const getDoc = async (ref) => documentSnapshot(ref.path, store.get(ref.path));
export const getDocs = async (target) => querySnapshot(find(target));
export const getDocsFromServer = getDocs;

const setWrite = (ref, data, options) => {
  assertStorable(data);
  return {
    ref,
    apply: (before) => {
      if (!options?.merge) return fresh(data);
      const next = { ...before };
      mergeInto(next, data);
      return next;
    },
  };
};
const updateWrite = (ref, data) => {
  assertStorable(data);
  return {
    ref,
    apply: (before) => {
      if (before === undefined) throw failure("not-found", `No document to update: ${ref.path}`);
      const next = { ...before };
      updateInto(next, data);
      return next;
    },
  };
};
const deleteWrite = (ref) => ({ ref, apply: () => undefined });

// All or nothing: every write is worked out on the side, and only then put in place.
const commit = async (writes) => {
  const pending = new Map();
  writes.forEach(({ ref, apply }) => {
    const before = pending.has(ref.path) ? pending.get(ref.path) : store.get(ref.path);
    pending.set(ref.path, apply(before));
  });
  const changes = [...pending].map(([path, after]) => ({ path, before: store.get(path), after }));
  changes.forEach(({ path, after }) => {
    if (after === undefined) store.delete(path);
    else store.set(path, after);
  });
  // Screens are updated before the caller continues, like the real SDK's local writes
  await Promise.resolve();
  notify();
  changes.forEach((change) => watchers.forEach((fn) => fn(change)));
};

export const setDoc = async (ref, data, options) => commit([setWrite(ref, data, options)]);
export const updateDoc = async (ref, data) => commit([updateWrite(ref, data)]);
export const deleteDoc = async (ref) => commit([deleteWrite(ref)]);
export const addDoc = async (collectionRef, data) => {
  const ref = doc(collectionRef);
  await commit([setWrite(ref, data)]);
  return ref;
};

export const writeBatch = () => {
  const writes = [];
  let sent = false;
  const add = (write) => {
    if (sent) throw failure("failed-precondition", "This batch was already saved.");
    writes.push(write);
    return batch;
  };
  const batch = {
    set: (ref, data, options) => add(setWrite(ref, data, options)),
    update: (ref, data) => add(updateWrite(ref, data)),
    delete: (ref) => add(deleteWrite(ref)),
    commit: async () => {
      sent = true;
      await commit(writes);
    },
  };
  return batch;
};

const MAX_ATTEMPTS = 5;

export const runTransaction = async (_db, fn) => {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const seen = new Map();
    const writes = [];
    const tx = {
      get: async (ref) => {
        if (writes.length) throw failure("invalid-argument", "Transactions must read everything before writing.");
        seen.set(ref.path, store.get(ref.path));
        return documentSnapshot(ref.path, store.get(ref.path));
      },
      set: (ref, data, options) => { writes.push(setWrite(ref, data, options)); return tx; },
      update: (ref, data) => { writes.push(updateWrite(ref, data)); return tx; },
      delete: (ref) => { writes.push(deleteWrite(ref)); return tx; },
    };
    const result = await fn(tx);
    // Something changed while fn was waiting: run it again on the current data
    if ([...seen].every(([path, data]) => store.get(path) === data)) {
      await commit(writes);
      return result;
    }
  }
  throw failure("aborted", "The record kept changing. Please try again.");
};
