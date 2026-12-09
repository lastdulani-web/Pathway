export const SYNC_URL = 'https://script.google.com/macros/s/AKfycbzOrgkL5frySkQ7wf3qTZ13Wj-n6yo6lkLi0mCU0uRJWV1837aSAmrJd0WhTsZXyLvy/exec';
const DEVICE_KEY = 'pathway_device_id_v1';

export function getDeviceId() {
  let id = localStorage.getItem(DEVICE_KEY);
  if (!id) {
    id = (crypto.randomUUID && crypto.randomUUID()) || String(Date.now()) + Math.random().toString(16).slice(2);
    localStorage.setItem(DEVICE_KEY, id);
  }
  return id;
}

export function getDeviceName() {
  const ua = navigator.userAgent;
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android phone' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows PC' : 'Device';
  const browser = /CriOS|Chrome/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : /Firefox/.test(ua) ? 'Firefox' : 'Browser';
  return `${os} (${browser})`;
}

async function request(url, options) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12000);
  try {
    const res = await fetch(url, { ...options, signal: ctrl.signal });
    return await res.json();
  } catch {
    return { ok: false, error: 'network' };
  } finally {
    clearTimeout(timer);
  }
}

const post = (body) => request(SYNC_URL, {
  method: 'POST',
  headers: { 'Content-Type': 'text/plain;charset=utf-8' },
  body: JSON.stringify(body)
});

export const checkRemote = (version) => request(`${SYNC_URL}?v=${encodeURIComponent(version || '')}`);
export const loginRemote = (passphrase) => post({ action: 'login', passphrase, deviceId: getDeviceId(), deviceName: getDeviceName() });
export const publishRemote = (token, baseVersion, providers) => post({ action: 'save', token, baseVersion, providers });
export const logoutRemote = (token) => post({ action: 'logout', token });
