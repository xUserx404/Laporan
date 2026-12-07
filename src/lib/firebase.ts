import { Capacitor } from '@capacitor/core';
import { SocialLogin } from '@capgo/capacitor-social-login';
import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithCredential,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
] as const;

const app = initializeApp(firebaseConfig);

// CRITICAL: Pass firebaseConfig.firestoreDatabaseId so Firestore connects to the provisioned database.
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

const googleProvider = new GoogleAuthProvider();
WORKSPACE_SCOPES.forEach((scope) => googleProvider.addScope(scope));
googleProvider.setCustomParameters({
  prompt: 'select_account',
});

// In-memory only OAuth token cache (never persisted to localStorage/sessionStorage)
let cachedAccessToken: string | null = null;
let isSigningIn = false;
let nativeSocialLoginReady = false;

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Startup Firestore connectivity probe
async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes('the client is offline')
    ) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export function initAuth(
  onUserChange: (user: User | null, accessToken: string | null) => void
) {
  return onAuthStateChanged(auth, (user) => {
    if (user) {
      onUserChange(user, cachedAccessToken);
    } else {
      cachedAccessToken = null;
      onUserChange(null, null);
    }
  });
}

async function ensureNativeSocialLogin(): Promise<void> {
  if (nativeSocialLoginReady) return;
  const webClientId = firebaseConfig.oAuthClientId;
  if (!webClientId) {
    throw new Error('Konfigurasi Google Web Client ID tidak ditemukan.');
  }
  await SocialLogin.initialize({
    google: {
      webClientId,
      mode: 'online',
    },
  });
  nativeSocialLoginReady = true;
}

export async function signInWithGoogleWorkspace(): Promise<{
  user: User;
  accessToken: string | null;
}> {
  try {
    isSigningIn = true;

    if (Capacitor.isNativePlatform()) {
      await ensureNativeSocialLogin();
      const loginRes = await SocialLogin.login({
        provider: 'google',
        options: {
          scopes: ['email', 'profile', ...WORKSPACE_SCOPES],
          style: 'standard',
          forceRefreshToken: true,
        },
      });

      if (loginRes.result.responseType !== 'online') {
        throw new Error('Mode login Google Android harus online.');
      }

      const idToken = loginRes.result.idToken;
      const accessToken = loginRes.result.accessToken?.token ?? null;
      if (!idToken) {
        throw new Error('Token identitas Google tidak diterima dari perangkat Android.');
      }

      const credential = GoogleAuthProvider.credential(
        idToken,
        accessToken ?? undefined
      );
      const fbResult = await signInWithCredential(auth, credential);
      cachedAccessToken = accessToken;
      return { user: fbResult.user, accessToken: cachedAccessToken };
    }

    const result = await signInWithPopup(auth, googleProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    cachedAccessToken = credential?.accessToken ?? null;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
}

export function getIsSigningIn(): boolean {
  return isSigningIn;
}

export function getGoogleAccessToken(): string | null {
  return cachedAccessToken;
}

export function clearGoogleAccessToken(): void {
  cachedAccessToken = null;
}

export async function logoutGoogle(): Promise<void> {
  cachedAccessToken = null;
  if (Capacitor.isNativePlatform()) {
    try {
      await ensureNativeSocialLogin();
      await SocialLogin.logout({ provider: 'google' });
    } catch {
      // Ignore native logout errors when already signed out
    }
  }
  await signOut(auth);
}
