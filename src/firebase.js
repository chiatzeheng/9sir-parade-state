'use strict';

const admin = require('firebase-admin');
const path = require('path');

let db;

function initFirebase() {
  if (admin.apps.length > 0) return admin.app();

  const serviceAccountPath = path.resolve(process.env.FIREBASE_SERVICE_ACCOUNT_PATH || './firebase-service-account.json');

  try {
    const serviceAccount = require(serviceAccountPath);
    admin.initializeApp({
      credential: admin.credential.cert(serviceAccount),
      projectId: process.env.FIREBASE_PROJECT_ID,
    });
  } catch (err) {
    console.error('❌  Firebase service account not found at:', serviceAccountPath);
    console.error('    Copy .env.example → .env and follow README setup instructions.');
    process.exit(1);
  }

  db = admin.firestore();
  console.log('✅  Firebase connected to project:', process.env.FIREBASE_PROJECT_ID);
  return admin.app();
}

function getDb() {
  if (!db) throw new Error('Firebase not initialised. Call initFirebase() first.');
  return db;
}

// ── Firestore helpers ─────────────────────────────────────────────────────────

/** Returns a single document or null */
async function getDoc(collectionPath, docId) {
  const snap = await getDb().collection(collectionPath).doc(docId).get();
  if (!snap.exists) return null;
  return { id: snap.id, ...snap.data() };
}

/** Returns all documents in a collection (optionally filtered) */
async function getDocs(collectionPath, filters = []) {
  let ref = getDb().collection(collectionPath);
  for (const [field, op, value] of filters) {
    ref = ref.where(field, op, value);
  }
  const snap = await ref.get();
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

/** Creates a document with auto-generated ID */
async function addDoc(collectionPath, data) {
  const ref = await getDb().collection(collectionPath).add({
    ...data,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  });
  return ref.id;
}

/** Sets (creates or overwrites) a document with a specific ID */
async function setDoc(collectionPath, docId, data) {
  await getDb().collection(collectionPath).doc(docId).set({
    ...data,
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  }, { merge: true });
}

/** Deletes a document */
async function deleteDoc(collectionPath, docId) {
  await getDb().collection(collectionPath).doc(docId).delete();
}

/** Updates specific fields in a document */
async function updateDoc(collectionPath, docId, data) {
  await getDb().collection(collectionPath).doc(docId).update({
    ...data,
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  });
}

module.exports = {
  initFirebase,
  getDb,
  getDoc,
  getDocs,
  addDoc,
  setDoc,
  deleteDoc,
  updateDoc,
  admin,
};
