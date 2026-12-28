const DEFAULT_PROJECT_ID = 'foodtracker-db';
const FIRESTORE_SCOPE = 'https://www.googleapis.com/auth/datastore';

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Secret',
    },
  });
}

function base64UrlEncode(input) {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : new Uint8Array(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function pemToArrayBuffer(pem) {
  const normalized = pem.replace(/\\n/g, '\n');
  const base64 = normalized
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '');
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

async function getGoogleAccessToken(clientEmail, privateKey) {
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = base64UrlEncode(
    JSON.stringify({
      iss: clientEmail,
      scope: FIRESTORE_SCOPE,
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
    })
  );

  const unsignedToken = `${header}.${payload}`;
  const cryptoKey = await crypto.subtle.importKey(
    'pkcs8',
    pemToArrayBuffer(privateKey),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    new TextEncoder().encode(unsignedToken)
  );

  const jwt = `${unsignedToken}.${base64UrlEncode(signature)}`;

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
  });

  if (!tokenRes.ok) {
    const errText = await tokenRes.text();
    throw new Error(`OAuth token error (${tokenRes.status}): ${errText}`);
  }

  const tokenData = await tokenRes.json();
  return tokenData.access_token;
}

function parseLocaleNumber(raw) {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : undefined;
  }
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  // Gestisce formati italiani (es. "64,6" o "64,6 kg") e separatori migliaia
  const cleaned = trimmed.replace(/[^\d.,-]/g, '');
  if (!cleaned) return undefined;
  let normalized = cleaned;
  if (cleaned.includes(',') && cleaned.includes('.')) {
    normalized = cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')
      ? cleaned.replace(/\./g, '').replace(',', '.')
      : cleaned.replace(/,/g, '');
  } else if (cleaned.includes(',')) {
    normalized = cleaned.replace(',', '.');
  }
  const num = Number(normalized);
  return Number.isFinite(num) ? num : undefined;
}

function normalizeDateString(rawDate) {
  if (typeof rawDate !== 'string') return null;
  const trimmed = rawDate.trim();
  if (!trimmed) return null;

  // YYYY-MM-DD (anche prefisso di ISO timestamp)
  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  }

  // DD/MM/YYYY (formato italiano comune in Comandi Rapidi)
  const itMatch = trimmed.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (itMatch) {
    return `${itMatch[3]}-${itMatch[2]}-${itMatch[1]}`;
  }

  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().split('T')[0];
  }
  return null;
}

function normalizeEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const date = normalizeDateString(raw.date || raw.data || raw.day);
  if (!date) return null;

  const weightKg = parseLocaleNumber(raw.weightKg ?? raw.weight ?? raw.peso);
  let bodyFatPct = parseLocaleNumber(raw.bodyFatPct ?? raw.bodyFat ?? raw.bfPct ?? raw.grasso);
  if (typeof bodyFatPct === 'number' && bodyFatPct > 0 && bodyFatPct <= 1) {
    // HealthKit archivia le percentuali come frazione (es. 0.161 -> 16.1%)
    bodyFatPct = Math.round(bodyFatPct * 10000) / 100;
  }

  const activeEnergyKcal = parseLocaleNumber(
    raw.activeEnergyKcal ?? raw.activeEnergy ?? raw.activeCalories ?? raw.energiaAttiva
  );

  const entry = { date, source: typeof raw.source === 'string' ? raw.source : 'apple_health_shortcut' };
  if (typeof weightKg === 'number' && weightKg > 20 && weightKg < 400) {
    entry.weightKg = Math.round(weightKg * 100) / 100;
  }
  if (typeof bodyFatPct === 'number' && bodyFatPct >= 2 && bodyFatPct <= 70) {
    entry.bodyFatPct = Math.round(bodyFatPct * 100) / 100;
  }
  if (typeof activeEnergyKcal === 'number' && activeEnergyKcal >= 0 && activeEnergyKcal < 15000) {
    entry.activeEnergyKcal = Math.round(activeEnergyKcal);
  }

  if (
    entry.weightKg === undefined &&
    entry.bodyFatPct === undefined &&
    entry.activeEnergyKcal === undefined
  ) {
    return null;
  }

  return entry;
}

function fromFirestoreFields(fields = {}) {
  const out = {};
  for (const [key, val] of Object.entries(fields)) {
    if (val.stringValue !== undefined) out[key] = val.stringValue;
    else if (val.doubleValue !== undefined) out[key] = Number(val.doubleValue);
    else if (val.integerValue !== undefined) out[key] = Number(val.integerValue);
    else if (val.booleanValue !== undefined) out[key] = Boolean(val.booleanValue);
  }
  return out;
}

function toFirestoreFields(obj) {
  const fields = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value === undefined || value === null) continue;
    if (typeof value === 'number' && Number.isFinite(value)) {
      fields[key] = { doubleValue: value };
    } else if (typeof value === 'boolean') {
      fields[key] = { booleanValue: value };
    } else {
      fields[key] = { stringValue: String(value) };
    }
  }
  return fields;
}

function getMissingEnvVars(env) {
  const required = [
    'FIREBASE_CLIENT_EMAIL',
    'FIREBASE_PRIVATE_KEY',
    'FIREBASE_TARGET_UID',
    'HEALTH_SYNC_SECRET',
  ];
  return required.filter((name) => !env?.[name]);
}

function constantTimeEquals(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function onRequest(context) {
  const { request, env } = context;

  if (request.method === 'OPTIONS') {
    return jsonResponse({ ok: true }, 204);
  }

  const missingEnv = getMissingEnvVars(env);

  if (request.method === 'GET') {
    return jsonResponse({
      ok: true,
      endpoint: '/api/health-sync',
      configured: missingEnv.length === 0,
      missing: missingEnv,
    });
  }

  if (request.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  if (missingEnv.length > 0) {
    return jsonResponse(
      { error: 'Server non ancora configurato', missing: missingEnv },
      500
    );
  }

  const authHeader = request.headers.get('Authorization') || '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const headerSecret = request.headers.get('X-Sync-Secret')?.trim() || '';
  const providedSecret = bearerToken || headerSecret;

  if (!constantTimeEquals(providedSecret, String(env.HEALTH_SYNC_SECRET).trim())) {
    return jsonResponse({ error: 'Unauthorized: invalid sync secret' }, 401);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON payload' }, 400);
  }

  const rawEntries = Array.isArray(body)
    ? body
    : Array.isArray(body?.entries)
      ? body.entries
      : [body];

  const entries = rawEntries.map(normalizeEntry).filter(Boolean);
  if (entries.length === 0) {
    return jsonResponse(
      { error: 'Nessun dato valido trovato nel payload (serve almeno date + weightKg/bodyFatPct/activeEnergyKcal).' },
      400
    );
  }

  const projectId = env.FIREBASE_PROJECT_ID || DEFAULT_PROJECT_ID;
  const uid = String(env.FIREBASE_TARGET_UID).trim();

  try {
    const accessToken = await getGoogleAccessToken(env.FIREBASE_CLIENT_EMAIL, env.FIREBASE_PRIVATE_KEY);
    const saved = [];

    for (const incoming of entries) {
      const docUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        projectId
      )}/databases/(default)/documents/users/${encodeURIComponent(uid)}/weightLogs/${encodeURIComponent(
        incoming.date
      )}`;

      let existing = {};
      const existingRes = await fetch(docUrl, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (existingRes.ok) {
        const existingDoc = await existingRes.json();
        existing = fromFirestoreFields(existingDoc.fields);
      }

      const merged = {
        ...existing,
        ...incoming,
        updatedAt: new Date().toISOString(),
      };

      if (typeof merged.weightKg === 'number' && typeof merged.bodyFatPct === 'number') {
        const fm = merged.weightKg * (merged.bodyFatPct / 100);
        merged.fmKg = Math.round(fm * 100) / 100;
        merged.ffmKg = Math.round((merged.weightKg - fm) * 100) / 100;
      }

      const fields = toFirestoreFields(merged);
      const maskParams = Object.keys(fields)
        .map((key) => `updateMask.fieldPaths=${encodeURIComponent(key)}`)
        .join('&');

      const patchRes = await fetch(`${docUrl}?${maskParams}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ fields }),
      });

      if (!patchRes.ok) {
        const errText = await patchRes.text();
        throw new Error(`Firestore write error (${patchRes.status}): ${errText}`);
      }

      saved.push(merged);
    }

    return jsonResponse({
      ok: true,
      syncedCount: saved.length,
      entries: saved,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return jsonResponse({ error: message }, 500);
  }
}
