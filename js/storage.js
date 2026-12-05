const STORAGE_KEY = 'pathway_v2_1_state_v1';
const MANAGER_PASS_KEY = 'pathway_v2_1_mgr_hash_v1';

const DEFAULT_PREFS = {
  theme: 'light',
  contrast: 'normal',
  fontScale: 1
};

export async function loadInitialDirectory() {
  const saved = readLocalState();
  if (saved && Array.isArray(saved.categories) && Array.isArray(saved.providers)) {
    return saved;
  }

  const res = await fetch('./data/directory.json');
  const data = await res.json();
  const state = {
    version: data.version || '2.1.0',
    categories: data.categories || [],
    providers: data.providers || [],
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

export function getStoredManagerPasscode() {
  return localStorage.getItem(MANAGER_PASS_KEY) || 'pathway2026';
}

export function setStoredManagerPasscode(newPass) {
  localStorage.setItem(MANAGER_PASS_KEY, newPass);
}