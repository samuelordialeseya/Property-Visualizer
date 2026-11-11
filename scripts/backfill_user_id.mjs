import { initializeApp } from "firebase/app";
import { 
  getFirestore, 
  collection, 
  getDocs, 
  updateDoc, 
  doc, 
  collectionGroup 
} from "firebase/firestore";
import fs from "fs";
import path from "path";

// Usage: node scripts/backfill_user_id.mjs <YOUR_FIREBASE_UID>
const targetUserId = process.argv[2];

if (!targetUserId) {
  console.error("Error: Please provide your Firebase User ID (UID).");
  console.error("Usage: node scripts/backfill_user_id.mjs <TARGET_USER_ID>");
  process.exit(1);
}

// Load .env.local if present in project root
const envPath = path.resolve(process.cwd(), ".env.local");
if (fs.existsSync(envPath)) {
  const lines = fs.readFileSync(envPath, "utf-8").split("\n");
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed && !trimmed.startsWith("#") && trimmed.includes("=")) {
      const [key, ...valParts] = trimmed.split("=");
      const val = valParts.join("=").trim().replace(/^["']|["']$/g, "");
      process.env[key.trim()] = val;
    }
  }
}

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID
};

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);

async function backfill() {
  console.log("Starting backfill of user_id: " + targetUserId);

  let count = 0;

  // 1. Buildings
  console.log("Checking buildings...");
  const bSnap = await getDocs(collection(db, "buildings"));
  for (const bDoc of bSnap.docs) {
    const data = bDoc.data();
    if (!data.user_id) {
      await updateDoc(bDoc.ref, { user_id: targetUserId });
      console.log(`Updated building: ${bDoc.id}`);
      count++;
    }
  }

  // 2. Units
  console.log("Checking units across all buildings...");
  const uSnap = await getDocs(collectionGroup(db, "units"));
  for (const uDoc of uSnap.docs) {
    const data = uDoc.data();
    if (!data.user_id) {
      await updateDoc(uDoc.ref, { user_id: targetUserId });
      console.log(`Updated unit: ${uDoc.id}`);
      count++;
    }
  }

  // 3. Staff
  console.log("Checking staff...");
  const sSnap = await getDocs(collection(db, "staff"));
  for (const sDoc of sSnap.docs) {
    const data = sDoc.data();
    if (!data.user_id) {
      await updateDoc(sDoc.ref, { user_id: targetUserId });
      console.log(`Updated staff: ${sDoc.id}`);
      count++;
    }
  }

  // 4. Maintenance
  console.log("Checking maintenance tickets...");
  const mSnap = await getDocs(collection(db, "maintenance"));
  for (const mDoc of mSnap.docs) {
    const data = mDoc.data();
    if (!data.user_id) {
      await updateDoc(mDoc.ref, { user_id: targetUserId });
      console.log(`Updated maintenance ticket: ${mDoc.id}`);
      count++;
    }
  }

  // 5. Errands
  console.log("Checking errands...");
  const eSnap = await getDocs(collection(db, "errands"));
  for (const eDoc of eSnap.docs) {
    const data = eDoc.data();
    if (!data.user_id) {
      await updateDoc(eDoc.ref, { user_id: targetUserId });
      console.log(`Updated errand: ${eDoc.id}`);
      count++;
    }
  }

  console.log(`\nBackfill complete! Updated ${count} documents with user_id: ${targetUserId}`);
  process.exit(0);
}

backfill().catch((err) => {
  console.error("Backfill failed:", err);
  process.exit(1);
});
