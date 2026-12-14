import { FirebaseApp, getApp, getApps, initializeApp } from 'firebase/app';
import {
  Auth,
  GoogleAuthProvider,
  User,
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;

function ensureFirebaseAuth(): Auth | null {
  if (typeof window === 'undefined') return null;
  if (cachedAuth) return cachedAuth;
  try {
    cachedApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
    cachedAuth = getAuth(cachedApp);
    return cachedAuth;
  } catch {
    return null;
  }
}

export interface AuthUserSummary {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
}

function toSummary(user: User | null): AuthUserSummary | null {
  if (!user) return null;
  return {
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
    photoURL: user.photoURL,
  };
}

export function getCurrentAuthUser(): AuthUserSummary | null {
  const auth = ensureFirebaseAuth();
  return toSummary(auth?.currentUser ?? null);
}

export function subscribeAuthUser(listener: (user: AuthUserSummary | null) => void): () => void {
  const auth = ensureFirebaseAuth();
  if (!auth) {
    listener(null);
    return () => {};
  }
  return onAuthStateChanged(auth, (u) => {
    listener(toSummary(u));
  });
}

export async function signInWithGoogle(): Promise<AuthUserSummary> {
  const auth = ensureFirebaseAuth();
  if (!auth) {
    throw new Error('Firebase Auth is unavailable in this environment.');
  }
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const cred = await signInWithPopup(auth, provider);
  const summary = toSummary(cred.user);
  if (!summary) {
    throw new Error('Sign-in completed without a user profile.');
  }
  return summary;
}

export async function signOutFirebaseUser(): Promise<void> {
  const auth = ensureFirebaseAuth();
  if (!auth) return;
  await signOut(auth);
}

/**
 * Returns a fresh Firebase Auth ID token for authenticated backend requests (/api/ocr/extract, /api/voice/parse).
 * Returns null if the user is not signed in.
 */
export async function getFirebaseIdToken(forceRefresh = false): Promise<string | null> {
  const auth = ensureFirebaseAuth();
  const user = auth?.currentUser;
  if (!user) return null;
  try {
    return await user.getIdToken(forceRefresh);
  } catch {
    return null;
  }
}
