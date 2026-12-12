const fs = require("fs");
const path = require("path");

const {
  applicationDefault,
  cert,
  getApps,
  initializeApp,
} = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { FieldValue, getFirestore } = require("firebase-admin/firestore");
const { getStorage } = require("firebase-admin/storage");

const projectId = process.env.FIREBASE_PROJECT_ID || "people-connect-dee79";
const defaultServiceAccountPath = path.resolve(__dirname, "../../serviceAccountKey.json");
const serviceAccountPath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH
  ? path.resolve(process.cwd(), process.env.FIREBASE_SERVICE_ACCOUNT_PATH)
  : defaultServiceAccountPath;
let credential;

if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
  credential = cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON));
} else if (fs.existsSync(serviceAccountPath)) {
  credential = cert(require(serviceAccountPath));
} else if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
  credential = applicationDefault();
}

const appOptions = {
  projectId,
  storageBucket: process.env.FIREBASE_STORAGE_BUCKET || `${projectId}.firebasestorage.app`,
};
if (credential) appOptions.credential = credential;

const firebaseApp = getApps().length ? getApps()[0] : initializeApp(appOptions);
const db = getFirestore(firebaseApp);
const auth = getAuth(firebaseApp);
const storage = getStorage(firebaseApp);

module.exports = { firebaseApp, db, auth, storage, FieldValue };
