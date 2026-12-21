import { initializeApp } from 'firebase/app';
import {
  Auth,
  browserLocalPersistence,
  browserPopupRedirectResolver,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  indexedDBLocalPersistence,
  initializeAuth,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  User,
} from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

const DEFAULT_AUTH_DOMAIN = 'foodtracker-db.firebaseapp.com';
const PROXIED_AUTH_HOST = 'food-tracker-16q.pages.dev';

function resolveAuthDomain(): string {
  if (typeof window !== 'undefined' && window.location.hostname === PROXIED_AUTH_HOST) {
    return window.location.host;
  }
  return DEFAULT_AUTH_DOMAIN;
}

const firebaseConfig = {
  apiKey: "AIzaSyAO8DaseCCo3aznOppK6XDirg4vFb045XQ",
  authDomain: resolveAuthDomain(),
  projectId: "foodtracker-db",
  storageBucket: "foodtracker-db.firebasestorage.app",
  messagingSenderId: "444560789625",
  appId: "1:444560789625:web:483937f8fc0450b317c4a8"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);

let authInstance: Auth;
try {
  authInstance = initializeAuth(app, {
    persistence: [indexedDBLocalPersistence, browserLocalPersistence],
    popupRedirectResolver: browserPopupRedirectResolver,
  });
} catch {
  // Fallback in case auth was already initialized (e.g. Vite HMR)
  authInstance = getAuth(app);
}

export const auth = authInstance;
export const db = getFirestore(app);

const provider = new GoogleAuthProvider();
provider.setCustomParameters({ prompt: 'select_account' });

let lastAuthError: string | null = null;
const authErrorListeners = new Set<(error: string | null) => void>();

function setAuthError(message: string | null) {
  lastAuthError = message;
  authErrorListeners.forEach((listener) => listener(message));
}

export function subscribeToAuthError(callback: (error: string | null) => void): () => void {
  authErrorListeners.add(callback);
  callback(lastAuthError);
  return () => {
    authErrorListeners.delete(callback);
  };
}

function formatAuthError(error: unknown): string {
  const code = (error as { code?: string } | null)?.code;
  const message = error instanceof Error ? error.message : 'Errore sconosciuto durante il login.';

  switch (code) {
    case 'auth/unauthorized-domain':
      return 'Dominio non autorizzato su Firebase Console (auth/unauthorized-domain).';
    case 'auth/popup-blocked':
      return 'Popup bloccato dal browser: riprova o consenti i popup.';
    case 'auth/network-request-failed':
      return 'Errore di rete durante l\'autenticazione.';
    case 'auth/missing-initial-state':
      return 'Sessione redirect persa su iOS PWA (auth/missing-initial-state).';
    default:
      return code ? `${message} (${code})` : message;
  }
}

function isIOSStandalonePWA(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const isIOS =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const navWithStandalone = navigator as Navigator & { standalone?: boolean };
  const isStandalone =
    navWithStandalone.standalone === true ||
    window.matchMedia?.('(display-mode: standalone)').matches === true;

  return isIOS && isStandalone;
}

let redirectResolutionPromise: Promise<User | null> | null = null;

export const resolveAuthRedirect = (): Promise<User | null> => {
  if (!redirectResolutionPromise) {
    redirectResolutionPromise = getRedirectResult(auth, browserPopupRedirectResolver)
      .then((result) => {
        if (result?.user) {
          setAuthError(null);
          return result.user;
        }
        return null;
      })
      .catch((error) => {
        const code = (error as { code?: string } | null)?.code;
        if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
          console.error('Error resolving Google redirect result', error);
          setAuthError(formatAuthError(error));
        }
        return null;
      });
  }
  return redirectResolutionPromise;
};

export const loginWithGoogle = async (): Promise<User | null> => {
  setAuthError(null);

  if (isIOSStandalonePWA()) {
    try {
      await signInWithRedirect(auth, provider, browserPopupRedirectResolver);
      return null;
    } catch (error) {
      console.error('Error signing in with Google (redirect)', error);
      setAuthError(formatAuthError(error));
      return null;
    }
  }

  try {
    const result = await signInWithPopup(auth, provider, browserPopupRedirectResolver);
    return result.user;
  } catch (error) {
    const code = (error as { code?: string } | null)?.code;
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      return null;
    }
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment'
    ) {
      try {
        await signInWithRedirect(auth, provider, browserPopupRedirectResolver);
        return null;
      } catch (redirectError) {
        console.error('Error signing in with Google (redirect fallback)', redirectError);
        setAuthError(formatAuthError(redirectError));
        return null;
      }
    }

    console.error('Error signing in with Google', error);
    setAuthError(formatAuthError(error));
    return null;
  }
};

export const logoutGoogle = async () => {
  try {
    setAuthError(null);
    await signOut(auth);
  } catch (error) {
    console.error('Error signing out', error);
  }
};

export const listenToAuthStatus = (callback: (user: User | null) => void) => {
  return onAuthStateChanged(auth, callback);
};
