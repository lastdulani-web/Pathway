const STORAGE_KEY = 'pathway_v2_1_state_v1';
const BACKUP_KEY = 'pathway_v2_1_state_prev_v1';
const LEGACY_PASS_KEY = 'pathway_v2_1_mgr_hash_v1'; // old default-password slot, now removed

const DEFAULT_PREFS = {
  theme: 'light',
  contrast: 'normal',
  fontScale: 1
};

export function compareVersions(a = '0', b = '0') {
  const pa = String(a).split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b).split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff) return diff > 0 ? 1 : -1;
  }
  return 0;
}

// Sensitive providers keep ONLY name and category. Every save, import,
// export, search and display path runs through this.
export function sanitizeProvider(p) {
  if (!p || !p.sensitiveService) return p;
  const categories = Array.isArray(p.categories) ? p.categories : [];
  return {
    id: p.id,
    name: p.name,
    category: p.category || categories[0] || '',
    categories,
    tags: [],
    services: '',
    contactPerson: null,
    telephone: null,
    cellphone: null,
    email: null,
    address: null,
    coverageArea: null,
    operatingHours: null,
    referralRequirements: null,
    notes: null,
    sensitiveService: true,
    status: p.status || 'ACTIVE'
  };
}

async function fetchBundledDirectory() {
  try {
    const res = await fetch('./data/directory.json', { cache: 'no-cache' });
    if (!res.ok) return null;
    const data = await res.json();
    return Array.isArray(data.providers) ? data : null;
  } catch {
    return null;
  }
}

// Bundled records replace saved records with the same id.
// Providers the manager added on this device (ids not in the bundle) are kept.
function mergeDirectory(saved, bundled) {
  const bundledIds = new Set(bundled.providers.map((p) => p.id));
  const localOnly = saved.providers.filter((p) => !bundledIds.has(p.id));
  return {
    ...saved,
    version: bundled.version,
    providers: [...bundled.providers, ...localOnly].map(sanitizeProvider)
  };
}

export async function loadInitialDirectory() {
  try { localStorage.removeItem(LEGACY_PASS_KEY); } catch { /* ignore */ }
  const saved = readLocalState();
  const hasSaved = saved && Array.isArray(saved.categories) && Array.isArray(saved.providers);
  const bundled = await fetchBundledDirectory();

  if (hasSaved) {
    if (bundled && compareVersions(bundled.version, saved.version) > 0) {
      try { localStorage.setItem(BACKUP_KEY, JSON.stringify(saved)); } catch { /* storage full */ }
      const merged = mergeDirectory(saved, bundled);
      writeLocalState(merged);
      return { ...merged, updatedFrom: saved.version };
    }
    return saved;
  }

  if (!bundled) throw new Error('Directory unavailable');
  const state = {
    version: bundled.version || '2.1.0',
    categories: bundled.categories || [],
    providers: bundled.providers.map(sanitizeProvider),
    prefs: { ...DEFAULT_PREFS }
  };
  writeLocalState(state);
  return state;
}

export function readLocalState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function writeLocalState(state) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

const CRED_KEY = 'pathway_mgr_cred_v2';
const FAIL_KEY = 'pathway_mgr_fail_v1';
const toB64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const fromB64 = (str) => Uint8Array.from(atob(str), (c) => c.charCodeAt(0));

async function derive(pass, salt, iterations) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveBits']);
  return toB64(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, key, 256));
}

export function hasManagerPasscode() {
  return Boolean(localStorage.getItem(CRED_KEY));
}

export async function setManagerPasscode(pass) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iter = 150000;
  localStorage.setItem(CRED_KEY, JSON.stringify({ salt: toB64(salt), iter, hash: await derive(pass, salt, iter) }));
}

export async function verifyManagerPasscode(pass) {
  try {
    const c = JSON.parse(localStorage.getItem(CRED_KEY));
    return (await derive(pass, fromB64(c.salt), c.iter)) === c.hash;
  } catch {
    return false;
  }
}

export function getLockoutSeconds() {
  try {
    const f = JSON.parse(localStorage.getItem(FAIL_KEY));
    return f && f.until > Date.now() ? Math.ceil((f.until - Date.now()) / 1000) : 0;
  } catch {
    return 0;
  }
}

export function recordFailure() {
  let f = null;
  try { f = JSON.parse(localStorage.getItem(FAIL_KEY)); } catch { /* ignore */ }
  f = f || { count: 0, until: 0 };
  f.count += 1;
  if (f.count >= 5) { f.until = Date.now() + 5 * 60 * 1000; f.count = 0; }
  localStorage.setItem(FAIL_KEY, JSON.stringify(f));
}

export function clearFailures() {
  localStorage.removeItem(FAIL_KEY);
}
