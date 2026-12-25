// npm run test:rules
// Starts private Firebase emulators, runs every test in this folder against them and stops them.
// Uses its own ports and temp folder, so it never disturbs emulators that are already running.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const here = import.meta.dirname;
const root = path.resolve(here, "../..");
const work = fs.mkdtempSync(path.join(os.tmpdir(), "propviz-rules-"));
// Lets a draft be tested before it replaces the real files (a running emulator reloads those on save).
const from = process.env.RULES_DIR || root;
const PORTS = { auth: 9399, firestore: 8380, storage: 9499 };

const read = (name) => fs.readFileSync(path.join(from, name), "utf8");
// "transition" checks the short rollout phase in which membership is not required yet.
const variant = process.argv[2] === "transition" ? "transition" : "strict";
const switchOff = (rules) => rules.replace("function membershipRequired() { return true; }", "function membershipRequired() { return false; }");
for (const name of ["firestore.rules", "storage.rules"]) {
  const rules = read(name);
  if (!rules.includes("function membershipRequired() { return true; }")) {
    console.error(`${name}: membershipRequired() must return true. See docs/ROLLOUT.md.`);
    process.exit(1);
  }
  fs.writeFileSync(path.join(work, name), variant === "transition" ? switchOff(rules) : rules);
}
fs.copyFileSync(path.join(root, "firestore.indexes.json"), path.join(work, "firestore.indexes.json"));
fs.writeFileSync(path.join(work, "firebase.json"), JSON.stringify({
  firestore: { rules: "firestore.rules", indexes: "firestore.indexes.json" },
  storage: { rules: "storage.rules" },
  emulators: {
    auth: { port: PORTS.auth },
    firestore: { port: PORTS.firestore, websocketPort: 9351 },
    storage: { port: PORTS.storage },
    hub: { port: 4491 },
    logging: { port: 4591 },
    ui: { enabled: false },
    singleProjectMode: true,
  },
}));

// The storage emulator deletes its temp folder when it stops, so it gets one of its own.
const temp = path.join(work, "tmp");
fs.mkdirSync(path.join(temp, "firebase", "storage", "blobs"), { recursive: true });

const child = spawn('firebase emulators:exec --project demo-propviz-rules --only auth,firestore,storage "node tests.mjs"', {
  cwd: work,
  shell: true,
  stdio: "inherit",
  env: {
    ...process.env,
    TMP: temp, TEMP: temp, TMPDIR: temp,
    PV_RULES_VARIANT: variant,
    NEXT_PUBLIC_USE_EMULATORS: "1",
    NEXT_PUBLIC_EMULATOR_PORTS: `${PORTS.auth},${PORTS.firestore},${PORTS.storage}`,
    NEXT_PUBLIC_FIREBASE_API_KEY: "fake-key",
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: "demo-propviz-rules",
    NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: "demo-propviz-rules.appspot.com",
  },
});

// Folder names with spaces do not survive the command above, so the list of tests goes in a file.
const suites = [["access.mjs", {}]];
if (variant === "strict") {
  suites.push(["dataLayer.mjs", {}]);
  // Production has no Storage bucket, so uploads are tested that way too.
  suites.push(["dataLayer.mjs", { NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: "" }]);
}
fs.writeFileSync(path.join(work, "tests.mjs"), `
import { spawnSync } from "node:child_process";
let failed = 0;
for (const [file, env] of ${JSON.stringify(suites)}) {
  const run = spawnSync(process.execPath, [${JSON.stringify(here)} + "/" + file], { stdio: "inherit", env: { ...process.env, ...env } });
  if (run.status !== 0) failed++;
}
process.exit(failed ? 1 : 0);
`);

child.on("exit", (code) => {
  try {
    fs.rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  } catch {
    // Windows can keep a log file locked for a moment. It is only a temp folder.
  }
  process.exit(code ?? 1);
});
