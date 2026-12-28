// The Firebase web app's config, inlined at build time from the NEXT_PUBLIC_FIREBASE_* variables
// (.env.local on your machine, build variables on Cloudflare). It identifies the project and
// grants nothing, so it is public. Kept apart from lib/firebase.ts so pages that only ask
// whether sign-in is configured don't load the Firebase SDK.

// Each variable is written out in full: Next.js only inlines `process.env.NEXT_PUBLIC_...` as is.
export const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

/** Host and port of the Firebase Auth emulator, for local development only. */
export const authEmulatorHost =
  process.env.NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST;

export const authConfigured = Boolean(
  firebaseConfig.apiKey &&
  firebaseConfig.authDomain &&
  firebaseConfig.projectId,
);
