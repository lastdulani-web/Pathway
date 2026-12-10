import {
  loadInitialDirectory,
  writeLocalState,
  hasManagerPasscode,
  setManagerPasscode,
  verifyManagerPasscode,
  getLockoutSeconds,
  recordFailure,
  clearFailures,
  sanitizeProvider
} from './storage.js';
import {
  applyPreferences,
  showToast,
  searchProviders,
  renderCategories,
  renderProviderList,
  renderProviderDetail,
  escapeHtml
} from './ui.js';


import { SYNC_URL, checkRemote, loginRemote, publishRemote, logoutRemote } from './sync.js';

// PATHWAY's authoritative category set. Keep names stable because providers
// use these exact values for category membership and filtering.
const PATHWAY_CATEGORIES = [
  { name: 'Gender-Based Violence & Victim Support', icon: '🧡', color: '#F57C00', sensitiveDefault: true },
  { name: 'Child Protection & Welfare', icon: '🛡️', color: '#C62828', sensitiveDefault: true },
  { name: 'Mental Health', icon: '🧠', color: '#6A5ACD' },
  { name: 'Substance Abuse Services', icon: '🌿', color: '#388E3C' },
  { name: 'Shelters, Safe Houses & Residential Care', icon: '🏠', color: '#00897B', sensitiveDefault: true },
  { name: 'Homeless Shelters', icon: '🛏️', color: '#795548' },
  { name: 'Government Departments', icon: '🏛️', color: '#455A64' },
  { name: 'Health Services', icon: '✚', color: '#1976D2' },
  { name: 'Disability Services', icon: '♿', color: '#3F51B5' },
  { name: 'Legal Assistance & Justice Services', icon: '⚖️', color: '#5D4037' },
  { name: 'Documentation & Immigration Services', icon: '🪪', color: '#546E7A' },
  { name: 'Anti-Human Trafficking Services', icon: '🕊️', color: '#7B1FA2', sensitiveDefault: true },
  { name: 'HIV Related Support Services', icon: '🎗️', color: '#AD1457' },
  { name: 'Municipal services', icon: '🏙️', color: '#607D8B' },
  { name: 'Schools', icon: '🎓', color: '#D4A017' },
  { name: 'Emergency Contacts', icon: '🚨', color: '#D84315' }
];

const CATEGORY_ICONS = {
  'Gender-Based Violence & Victim Support': 'gbv',
  'Child Protection & Welfare': 'child-protection',
  'Mental Health': 'mental-health',
  'Substance Abuse Services': 'substance-abuse',
  'Shelters, Safe Houses & Residential Care': 'shelters',
  'Homeless Shelters': 'homeless-shelters',
  'Government Departments': 'government',
  'Health Services': 'health-services',
  'Disability Services': 'disability_1',
  'Legal Assistance & Justice Services': 'legal-justice',
  'Documentation & Immigration Services': 'documentation',
  'Anti-Human Trafficking Services': 'anti-trafficking',
  'HIV Related Support Services': 'hiv-support',
  'Municipal services': 'municipal',
  'Schools': 'schools',
  'Emergency Contacts': 'emergency'
};
PATHWAY_CATEGORIES.forEach((category) => { category.iconImg = CATEGORY_ICONS[category.name]; });

function normalizeProviderCategories(provider) {
  const allowed = new Set(PATHWAY_CATEGORIES.map((category) => category.name));
  const existing = Array.isArray(provider.categories)
    ? provider.categories.filter((name) => allowed.has(name))
    : [];
  const legacyPrimary = allowed.has(provider.category) ? provider.category : '';
  const categories = [...new Set(existing.length ? existing : (legacyPrimary ? [legacyPrimary] : []))];
  return sanitizeProvider({ ...provider, categories, category: categories[0] || provider.category || '' });
}

const state = {
  version: '2.1.0',
  categories: [],
  providers: [],
  prefs: { theme: 'light', contrast: 'normal', fontScale: 1 },
  activeCategory: '',
  searchQuery: '',
  previousView: 'role',
  managerUnlocked: false,
  editingProviderId: null,
  syncVersion: '',
  syncPublishedAt: '',
  unpublished: false,
  openFolds: []
};

const views = {
  role: document.getElementById('view-role'),
  discovery: document.getElementById('view-discovery'),
  provider: document.getElementById('view-provider'),
  settings: document.getElementById('view-settings')
};

const backBtn = document.getElementById('back-btn');
const settingsBtn = document.getElementById('settings-btn');
const searchInput = document.getElementById('search-input');
const clearSearchBtn = document.getElementById('clear-search-btn');

// ---------- Directory sync ----------
const session = { token: '' };
const syncUi = { status: 'idle', lastChecked: 0 };
const CLOUD_PATH = 'M18 10h-1.3A7 7 0 1 0 4 15.5 4.5 4.5 0 0 0 6.5 20H18a5 5 0 0 0 0-10z';
const SYNC_MARKS = {
  ok: '<path d="M9 14.5l2.2 2.2L15.5 12"></path>',
  offline: '<path d="M3 3l18 18"></path>',
  error: '<path d="M12 11.5v3M12 17.5h.01"></path>'
};
const SYNC_LABELS = {
  idle: 'Check for directory updates',
  checking: 'Checking for updates',
  ok: 'Directory is up to date',
  offline: 'Offline. Using the saved copy',
  error: 'Could not check for updates'
};

function setSyncStatus(status) {
  syncUi.status = status;
  const btn = document.getElementById('sync-btn');
  if (!btn) return;
  btn.className = `icon-btn sync-btn is-${status}`;
  btn.setAttribute('aria-label', SYNC_LABELS[status]);
  btn.setAttribute('title', SYNC_LABELS[status]);
  btn.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${CLOUD_PATH}"></path>${SYNC_MARKS[status] || ''}</svg>`;
}

let syncPopTimer;
function showSyncPop(title, detail) {
  const el = document.getElementById('sync-pop');
  if (!el) return;
  el.innerHTML = `<strong>${escapeHtml(title)}</strong><span>${escapeHtml(detail)}</span>`;
  el.hidden = false;
  clearTimeout(syncPopTimer);
  syncPopTimer = setTimeout(() => { el.hidden = true; }, 4500);
}

function syncDetail() {
  const mins = Math.round((Date.now() - syncUi.lastChecked) / 60000);
  const checked = !syncUi.lastChecked ? '' : mins < 1 ? 'Checked just now.' : mins < 60 ? `Checked ${mins} min ago.` : `Checked ${Math.round(mins / 60)} h ago.`;
  const d = state.syncPublishedAt ? new Date(state.syncPublishedAt) : null;
  const updated = d && !Number.isNaN(d.getTime()) ? ` Directory updated ${d.toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', year: 'numeric' })}.` : '';
  return (checked + updated).trim();
}

async function runSync({ manual = false } = {}) {
  if (syncUi.status === 'checking') return;
  setSyncStatus('checking');
  const res = await checkRemote(state.syncVersion || '');
  if (res.ok !== true) {
    const offline = res.error === 'network';
    setSyncStatus(offline ? 'offline' : 'error');
    if (manual) showSyncPop(offline ? "You're offline" : "Couldn't check for updates", 'Showing the copy saved on this phone.');
    return;
  }
  syncUi.lastChecked = Date.now();
  let updated = false;
  if (!res.upToDate && Array.isArray(res.providers) && res.version !== '3.0.0' && !state.unpublished) {
    state.providers = res.providers.map(normalizeProviderCategories);
    state.syncVersion = res.version;
    state.syncPublishedAt = res.publishedAt || '';
    writeLocalState(state);
    refreshDiscovery();
    updated = true;
  }
  setSyncStatus(state.unpublished ? 'error' : 'ok');
  if (updated) showSyncPop('Directory updated', 'You now have the latest version.');
  else if (manual && state.unpublished) showSyncPop('Changes not published yet', 'Open Directory Manager and tap Publish to everyone.');
  else if (manual) showSyncPop('Directory is up to date', syncDetail());
}

function endSession() {
  if (session.token) { logoutRemote(session.token); session.token = ''; }
}

async function publishDirectory(opts = {}) {
  if (!session.token) { showToast('Open Directory Manager to publish'); return false; }
  setSyncStatus('checking');
  const res = await publishRemote(session.token, opts.base || state.syncVersion || '3.0.0', state.providers.map(sanitizeProvider));
  if (res.ok) {
    state.syncVersion = res.version;
    state.syncPublishedAt = new Date().toISOString();
    state.unpublished = false;
    writeLocalState(state);
    syncUi.lastChecked = Date.now();
    setSyncStatus('ok');
    if (state.managerUnlocked) renderSettingsView();
    showToast('Published. Everyone will see the update.');
    return true;
  }
  if (res.error === 'stale') {
    setSyncStatus('error');
    if (window.confirm('Another device published a newer version. Replace it with the directory on this phone?')) return publishDirectory({ base: res.version });
    showToast('Not published.');
    return false;
  }
  if (res.error === 'not_signed_in') {
    session.token = '';
    setSyncStatus('error');
    showToast('Your sign-in expired. Reopen Directory Manager.', 5000);
    return false;
  }
  state.unpublished = true;
  writeLocalState(state);
  setSyncStatus(res.error === 'network' ? 'offline' : 'error');
  showToast(res.error === 'network' ? 'Saved on this phone. Publish once you are back online.' : 'Saved on this phone, but publishing failed.', 4000);
  if (state.managerUnlocked) renderSettingsView();
  return false;
}

function afterManagerChange() {
  state.unpublished = true;
  writeLocalState(state);
  refreshDiscovery();
  renderSettingsView();
  publishDirectory();
}

function setView(targetKey) {
  state.previousView = Object.entries(views).find(([, el]) => !el.hidden)?.[0] || 'role';
  Object.entries(views).forEach(([key, el]) => {
    el.hidden = key !== targetKey;
  });
  backBtn.hidden = targetKey !== 'provider';
  if (targetKey === 'role') { state.managerUnlocked = false; state.editingProviderId = null; endSession(); }
  window.scrollTo({ top: 0, behavior: 'instant' });
}

async function runSplash() {
  const splash = document.getElementById('splash');
  const stage1 = document.getElementById('splash-stage-1');
  const stage2 = document.getElementById('splash-stage-2');
  const versionEl = document.getElementById('splash-version');
  if (versionEl) versionEl.textContent = `v${state.version}`;

  if (!splash || !stage1 || !stage2) return;

  await new Promise((r) => setTimeout(r, 1000));
  stage1.hidden = true;
  stage2.hidden = false;

  await new Promise((r) => setTimeout(r, 1500));
  splash.classList.add('fade-out');
  await new Promise((r) => setTimeout(r, 350));
  splash.remove();
}

function openProvider(providerId) {
  const found = state.providers.find((p) => p.id === providerId);
  if (!found) return;

  renderProviderDetail(document.getElementById('provider-detail'), found);
  setView('provider');
}

function refreshDiscovery() {
  const categoryGrid = document.getElementById('category-grid');
  const resultsSection = document.getElementById('results-section');

  renderCategories(
    categoryGrid,
    state.categories,
    state.activeCategory,
    state.providers,
    state.searchQuery,
    (catName) => {
      state.activeCategory = state.activeCategory === catName ? '' : catName;
      refreshDiscovery();
    },
    openProvider
  );

  if (state.searchQuery.trim() && !state.activeCategory) {
    const matches = searchProviders(state.providers, state.searchQuery, '');
    renderProviderList(resultsSection, matches, openProvider);
  } else {
    resultsSection.innerHTML = '';
  }
}

function exportDirectoryJson() {
  const blob = new Blob(
    [
      JSON.stringify(
        {
          version: state.version,
          categories: state.categories,
          providers: state.providers.map(sanitizeProvider)
        },
        null,
        2
      )
    ],
    { type: 'application/json' }
  );
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'pathway-directory-backup.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast('Directory exported');
}

function updateThemeControl() {
  const button = document.getElementById('theme-toggle-btn');
  if (!button) return;
  const dark = state.prefs.theme === 'dark';
  button.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
  button.setAttribute('title', dark ? 'Switch to light mode' : 'Switch to dark mode');
  button.setAttribute('aria-pressed', String(dark));
}

function renderSettingsView() {
  const panel = document.getElementById('settings-panel');
  const mgrPanel = document.getElementById('manager-panel');
  if (!panel) return;

  const isLarge = state.prefs.fontScale > 1;
  const isHighContrast = state.prefs.contrast === 'high';

  const openAttr = (id) => (state.openFolds.includes(id) ? 'open' : '');
  if (mgrPanel && mgrPanel.parentElement !== views.settings) views.settings.appendChild(mgrPanel);

  const ico = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${d}</svg>`;
  const chevron = '<span class="fold-chevron" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"></path></svg></span>';

  panel.innerHTML = `
    <div class="settings-head">
      <h2>Settings</h2>
      <p>Make Pathway work the way you need it to.</p>
    </div>

    <div class="settings-group">
      <details class="settings-fold" data-fold="guide" ${openAttr('guide')}>
        <summary>
          <span class="row-icon">${ico('<circle cx="12" cy="12" r="10"></circle><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01"></path>')}</span>
          <span class="row-text"><strong>How to use Pathway</strong><small>Four quick steps to get started</small></span>
          ${chevron}
        </summary>
        <div class="fold-body">
          <ol class="steps">
            <li><span class="step-n">1</span><div><strong>Tap Start</strong><small>Begin from the welcome screen.</small></div></li>
            <li><span class="step-n">2</span><div><strong>Find a provider</strong><small>Browse a category, or type what you need into the search bar. Search results appear at the top.</small></div></li>
            <li><span class="step-n">3</span><div><strong>Open a provider</strong><small>See what they offer, their hours, coverage and referral requirements.</small></div></li>
            <li><span class="step-n">4</span><div><strong>Take action</strong><small>Use the Call, Email, Share or Copy icons to make a referral or pass on the details.</small></div></li>
          </ol>
          <p class="settings-tip">Tips: tap the ✕ at the top right of any list to return to the welcome screen. The cloud icon at the top shows whether you have the latest directory. Tap it to check.</p>
        </div>
      </details>

      <details class="settings-fold" data-fold="readability" ${openAttr('readability')}>
        <summary>
          <span class="row-icon">${ico('<path d="M4 7V5h16v2M9 19h6M12 5v14"></path>')}</span>
          <span class="row-text"><strong>Readability</strong><small>Text size and contrast</small></span>
          ${chevron}
        </summary>
        <div class="fold-body">
          <div class="setting-block">
            <div class="setting-label"><strong>Text size</strong><span class="setting-value">${isLarge ? 'Large' : 'Standard'}</span></div>
            <div class="segmented" role="group" aria-label="Text size">
              <button type="button" class="seg ${!isLarge ? 'is-active' : ''}" data-font-scale="1" aria-pressed="${!isLarge}"><span class="seg-sample">Aa</span><span>Standard</span></button>
              <button type="button" class="seg ${isLarge ? 'is-active' : ''}" data-font-scale="1.15" aria-pressed="${isLarge}"><span class="seg-sample seg-large">Aa</span><span>Large</span></button>
            </div>
          </div>
          <div class="setting-block">
            <button id="toggle-contrast-btn" type="button" class="switch-row ${isHighContrast ? 'is-on' : ''}" aria-pressed="${isHighContrast}">
              <span class="row-text"><strong>High contrast</strong><small>Stronger outlines and clearer edges</small></span>
              <span class="switch" aria-hidden="true"><i></i></span>
            </button>
          </div>
        </div>
      </details>

      <details class="settings-fold" data-fold="confidentiality" ${openAttr('confidentiality')}>
        <summary>
          <span class="row-icon">${ico('<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path>')}</span>
          <span class="row-text"><strong>Confidentiality Clause</strong><small>How Pathway handles information</small></span>
          ${chevron}
        </summary>
        <div class="fold-body">
          <div class="conf-callout"><strong>NEVER ENTER YOUR CLIENT'S DATA</strong><span>Do not store names, ID numbers, case notes or any other identifiable details about the people you serve.</span></div>
          <div class="conf-item"><h4>What Pathway is</h4><p>A directory of service providers. It is not a client record system and has nowhere to capture details about the people you serve.</p></div>
          <div class="conf-item"><h4>How information is stored</h4><p>Directory details are saved on this device so Pathway works offline. When you are online, it checks for updated provider details. Nothing about the people you serve is ever collected or sent.</p></div>
          <div class="conf-item"><h4>Sensitive services</h4><p>For providers marked Sensitive, only the name and category are saved. Addresses, phone numbers, emails and notes are never stored.</p></div>
          <div class="conf-item"><h4>Your device</h4><p>Anyone who can open your phone can open Pathway. Keep it locked, and check provider details before you make a referral.</p></div>
        </div>
      </details>

      ${state.managerUnlocked ? `
      <details class="settings-fold" data-fold="directory" ${openAttr('directory')}>
        <summary>
          <span class="row-icon">${ico('<ellipse cx="12" cy="5" rx="8" ry="3"></ellipse><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"></path>')}</span>
          <span class="row-text"><strong>Directory Management</strong><small>Add, edit and back up providers</small></span>
          ${chevron}
        </summary>
        <div class="fold-body"><div id="manager-slot"></div></div>
      </details>` : ''}

      <details class="settings-fold" data-fold="about" ${openAttr('about')}>
        <summary>
          <span class="row-icon">${ico('<circle cx="12" cy="12" r="10"></circle><path d="M12 16v-4M12 8h.01"></path>')}</span>
          <span class="row-text"><strong>About EPFCC Pathway</strong><small>Purpose, version and credits</small></span>
          ${chevron}
        </summary>
        <div class="fold-body">
          <p class="about-purpose">EPFCC Pathway is an offline-first directory that helps frontline social service practitioners find service providers and referral contacts quickly.</p>
          <div class="principles">
            <div class="principle"><span class="principle-icon">${ico('<circle cx="6" cy="12" r="3"></circle><circle cx="18" cy="6" r="3"></circle><circle cx="18" cy="18" r="3"></circle><path d="M8.6 10.5l6.8-3M8.6 13.5l6.8 3"></path>')}</span><div><strong>Connect people to services</strong><small>Make local resources quick to find and easy to act on.</small></div></div>
            <div class="principle"><span class="principle-icon">${ico('<path d="M2 12h4M18 12h4M12 2v4M12 18v4"></path><circle cx="12" cy="12" r="3"></circle>')}</span><div><strong>Work offline</strong><small>Keep the directory on your phone, even without signal.</small></div></div>
            <div class="principle"><span class="principle-icon">${ico('<rect x="4" y="11" width="16" height="10" rx="2"></rect><path d="M8 11V7a4 4 0 0 1 8 0v4"></path>')}</span><div><strong>Protect confidentiality</strong><small>Pathway is not a client record system. Never enter client details.</small></div></div>
          </div>
          <dl class="meta-list">
            <div><dt>App</dt><dd>EPFCC Pathway</dd></div>
            <div><dt>Version</dt><dd>${escapeHtml(state.version)}</dd></div>
            <div><dt>Designed by</dt><dd>Last Dulani</dd></div>
          </dl>
          <div class="version-history">
            <h4>Version history</h4>
            <div class="version-entry"><span class="version-dot"></span><div><strong>Version ${escapeHtml(state.version)} <em>Current</em></strong><small>Offline service directory with category browsing, provider details, quick call, email, share and copy actions, plus text size and contrast settings and automatic directory updates.</small></div></div>
            <p class="settings-hint">Release notes will appear here with future updates.</p>
          </div>
        </div>
      </details>
    </div>
  `;

  if (mgrPanel) panel.querySelector('#manager-slot')?.appendChild(mgrPanel);
  panel.querySelectorAll('details.settings-fold').forEach((d) => {
    d.addEventListener('toggle', () => {
      const folds = new Set(state.openFolds);
      if (d.open) folds.add(d.dataset.fold); else folds.delete(d.dataset.fold);
      state.openFolds = [...folds];
    });
  });

  panel.querySelectorAll('[data-font-scale]').forEach((button) => {
    button.addEventListener('click', () => {
      state.prefs.fontScale = Number(button.dataset.fontScale) === 1.15 ? 1.15 : 1;
      applyPreferences(state.prefs);
      writeLocalState(state);
      renderSettingsView();
    });
  });

  document.getElementById('toggle-contrast-btn')?.addEventListener('click', () => {
    state.prefs.contrast = state.prefs.contrast === 'high' ? 'normal' : 'high';
    applyPreferences(state.prefs);
    writeLocalState(state);
    renderSettingsView();
  });

  document.getElementById('unlock-manager-btn')?.addEventListener('click', () => {
    promptManagerAccess();
  });

  if (!mgrPanel) return;
  mgrPanel.hidden = !state.managerUnlocked;
  if (!state.managerUnlocked) return;

  const editingProvider = state.editingProviderId
    ? state.providers.find((p) => p.id === state.editingProviderId) || null
    : null;

  const selectedCategories = Array.isArray(editingProvider?.categories)
    ? editingProvider.categories
    : (editingProvider?.category ? [editingProvider.category] : []);
  const categoryOptions = state.categories
    .map((c) => `
      <label class="mgr-category-option">
        <input type="checkbox" name="mgr-categories" value="${escapeHtml(c.name)}" ${selectedCategories.includes(c.name) ? 'checked' : ''}>
        <span class="mgr-category-swatch" style="--category-accent:${escapeHtml(c.color || '#1E3A5F')}"></span>
        <span>${escapeHtml(c.name)}</span>
      </label>
    `)
    .join('');

  const providerRows = state.providers
    .map((p) => {
      const isArchived = (p.status || 'ACTIVE').toUpperCase() !== 'ACTIVE';
      return `
        <div style="border-top:1px solid var(--line);padding:10px 0;">
          <div><strong>${escapeHtml(p.name)}</strong> ${isArchived ? '<span class="muted">(ARCHIVED)</span>' : ''}</div>
          <div class="muted" style="font-size:0.85rem;">${escapeHtml((Array.isArray(p.categories) && p.categories.length ? p.categories : [p.category]).filter(Boolean).join(' · '))}${p.sensitiveService ? ' • Sensitive Service' : ''}</div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;">
            <button type="button" class="btn btn-secondary mgr-edit-btn" data-id="${escapeHtml(p.id)}">Edit</button>
            <button type="button" class="btn btn-secondary mgr-toggle-status-btn" data-id="${escapeHtml(p.id)}">
              ${isArchived ? 'Restore Active' : 'Archive'}
            </button>
          </div>
        </div>
      `;
    })
    .join('');

  mgrPanel.innerHTML = `
    <div class="card">
      <h3>Directory Manager Mode</h3>
      <p class="muted">Active &amp; stored providers: ${state.providers.length} across ${state.categories.length} categories.</p>
      <p class="muted" style="font-size:.85rem;margin:6px 0 0;">${state.unpublished ? 'Changes on this phone are not published yet.' : (state.syncVersion && state.syncVersion !== '3.0.0' ? `Last published: version ${escapeHtml(state.syncVersion)}.` : 'Nothing has been published yet. Tap Publish to everyone to share this directory.')}</p>
      <button id="publish-btn" type="button" class="btn btn-primary">Publish to everyone<span>Send this directory to every Pathway app</span></button>
      <button id="lock-mgr-btn" type="button" class="btn btn-secondary">Lock Directory Manager</button>

      <form id="mgr-provider-form" style="display:flex;flex-direction:column;gap:8px;margin:12px 0;">
        <strong>${editingProvider ? 'Edit Service Provider' : 'Add New Service Provider'}</strong>

        <label class="muted" style="font-size:0.85rem;">Organisation / Office Name *
          <input id="mgr-name" type="text" required value="${escapeHtml(editingProvider?.name || '')}" style="width:100%;padding:8px;margin-top:4px;">
        </label>

        <fieldset class="mgr-category-fieldset">
          <legend>Service Categories *</legend>
          <p class="muted mgr-category-help">Select every category that genuinely applies. The first selected category becomes the primary category for older PATHWAY versions.</p>
          <div class="mgr-category-options">${categoryOptions}</div>
        </fieldset>

        <label class="muted" style="font-size:0.85rem;">Services Offered *
          <input id="mgr-services" type="text" required value="${escapeHtml(editingProvider?.services || '')}" style="width:100%;padding:8px;margin-top:4px;">
        </label>

        <label class="muted" style="font-size:0.85rem;">Contact Role / Desk
          <input id="mgr-contact" type="text" value="${escapeHtml(editingProvider?.contactPerson || '')}" style="width:100%;padding:8px;margin-top:4px;">
        </label>

        <label class="muted" style="font-size:0.85rem;">Telephone
          <input id="mgr-tel" type="text" value="${escapeHtml(editingProvider?.telephone || '')}" style="width:100%;padding:8px;margin-top:4px;">
        </label>

        <label class="muted" style="font-size:0.85rem;">Email
          <input id="mgr-email" type="email" value="${escapeHtml(editingProvider?.email || '')}" style="width:100%;padding:8px;margin-top:4px;">
        </label>

        <label class="muted" style="font-size:0.85rem;">Operating Hours
          <input id="mgr-hours" type="text" value="${escapeHtml(editingProvider?.operatingHours || '')}" style="width:100%;padding:8px;margin-top:4px;">
        </label>

        <label class="muted" style="font-size:0.85rem;">Coverage Area
          <input id="mgr-coverage" type="text" value="${escapeHtml(editingProvider?.coverageArea || 'Eldorado Park / Johannesburg')}" style="width:100%;padding:8px;margin-top:4px;">
        </label>

        <label class="muted" style="font-size:0.85rem;">Office Address (suppressed automatically if Sensitive Service is checked)
          <input id="mgr-address" type="text" value="${escapeHtml(editingProvider?.address || '')}" style="width:100%;padding:8px;margin-top:4px;">
        </label>

        <label class="muted" style="font-size:0.85rem;">Tags (comma-separated)
          <input id="mgr-tags" type="text" value="${escapeHtml((editingProvider?.tags || []).join(', '))}" style="width:100%;padding:8px;margin-top:4px;">
        </label>

        <label class="muted" style="font-size:0.85rem;">Referral Requirements
          <input id="mgr-referral" type="text" value="${escapeHtml(editingProvider?.referralRequirements || '')}" style="width:100%;padding:8px;margin-top:4px;">
        </label>

        <label style="display:flex;align-items:center;gap:8px;margin-top:4px;">
          <input id="mgr-sensitive" type="checkbox" ${editingProvider?.sensitiveService ? 'checked' : ''}>
          <span>Mark as Sensitive Service (keeps only name and category)</span>
        </label>

        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px;">
          <button type="submit" class="btn btn-primary">${editingProvider ? 'Save Provider Changes' : 'Add Provider'}</button>
          ${editingProvider ? '<button id="mgr-cancel-edit" type="button" class="btn btn-secondary">Cancel Edit</button>' : ''}
        </div>
      </form>

      <button id="export-json-btn" type="button" class="btn btn-success">
        Export Directory Backup (JSON)
        <span>Download a local copy of categories &amp; providers</span>
      </button>

      <label class="btn btn-secondary" style="display:block;cursor:pointer;margin-top:8px;">
        Import Directory JSON
        <span>Replace or load providers from a JSON backup file</span>
        <input id="import-json-input" type="file" accept="application/json" hidden>
      </label>

      <div style="margin-top:14px;">
        <strong>Existing Providers (${state.providers.length})</strong>
        ${providerRows}
      </div>
    </div>
  `;

  const sensitiveBox = document.getElementById('mgr-sensitive');
  const lockIds = ['mgr-services', 'mgr-contact', 'mgr-tel', 'mgr-email', 'mgr-hours', 'mgr-coverage', 'mgr-address', 'mgr-tags', 'mgr-referral'];
  const lockFields = (locked) => lockIds.forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    if (locked) el.value = '';
    el.disabled = locked;
    if (id === 'mgr-services') el.required = !locked;
  });
  sensitiveBox?.addEventListener('change', () => {
    if (sensitiveBox.checked) {
      const hasDetails = lockIds
        .filter((id) => id !== 'mgr-coverage')
        .some((id) => document.getElementById(id)?.value.trim())
        || Boolean(editingProvider && (editingProvider.coverageArea || editingProvider.notes || editingProvider.cellphone));
      if (hasDetails && !window.confirm('Marking this provider as Sensitive permanently clears its services, contact details, address, tags and notes. Only the name and category are kept. Continue?')) {
        sensitiveBox.checked = false;
        return;
      }
    }
    lockFields(sensitiveBox.checked);
  });
  if (sensitiveBox?.checked) lockFields(true);

  document.getElementById('mgr-provider-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = document.getElementById('mgr-name').value.trim();
    const categories = [...document.querySelectorAll('input[name="mgr-categories"]:checked')].map((input) => input.value);
    const category = categories[0] || '';
    const services = document.getElementById('mgr-services').value.trim();
    const isSensitiveEntry = document.getElementById('mgr-sensitive').checked;
    if (!name || (!services && !isSensitiveEntry)) return;
    if (!categories.length) { showToast('Select at least one service category'); return; }

    const tags = document
      .getElementById('mgr-tags')
      .value.split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    const payload = sanitizeProvider({
      id: editingProvider ? editingProvider.id : `prov-${Date.now()}`,
      name,
      category,
      categories,
      tags,
      services,
      contactPerson: document.getElementById('mgr-contact').value.trim() || null,
      telephone: document.getElementById('mgr-tel').value.trim() || null,
      cellphone: editingProvider?.cellphone || null,
      email: document.getElementById('mgr-email').value.trim() || null,
      address: document.getElementById('mgr-address').value.trim() || null,
      coverageArea: document.getElementById('mgr-coverage').value.trim() || null,
      operatingHours: document.getElementById('mgr-hours').value.trim() || null,
      referralRequirements: document.getElementById('mgr-referral').value.trim() || null,
      notes: editingProvider?.notes || null,
      sensitiveService: document.getElementById('mgr-sensitive').checked,
      status: editingProvider?.status || 'ACTIVE'
    });

    if (editingProvider) {
      state.providers = state.providers.map((item) => (item.id === editingProvider.id ? payload : item));
      state.editingProviderId = null;
      showToast('Provider updated');
    } else {
      state.providers.push(payload);
      showToast('Provider added');
    }

    afterManagerChange();
  });

  document.getElementById('mgr-cancel-edit')?.addEventListener('click', () => {
    state.editingProviderId = null;
    renderSettingsView();
  });

  mgrPanel.querySelectorAll('.mgr-edit-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.editingProviderId = btn.dataset.id;
      renderSettingsView();
    });
  });

  mgrPanel.querySelectorAll('.mgr-toggle-status-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetId = btn.dataset.id;
      state.providers = state.providers.map((item) => {
        if (item.id !== targetId) return item;
        const nextStatus = (item.status || 'ACTIVE').toUpperCase() === 'ACTIVE' ? 'ARCHIVED' : 'ACTIVE';
        return { ...item, status: nextStatus };
      });
      afterManagerChange();
    });
  });

  document.getElementById('lock-mgr-btn')?.addEventListener('click', () => {
    state.managerUnlocked = false;
    state.editingProviderId = null;
    endSession();
    renderSettingsView();
    showToast('Directory Manager locked');
  });

  document.getElementById('publish-btn')?.addEventListener('click', () => publishDirectory());

  document.getElementById('export-json-btn')?.addEventListener('click', exportDirectoryJson);

  document.getElementById('import-json-input')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      if (!Array.isArray(parsed.providers)) {
        showToast('Invalid JSON: missing providers array');
        return;
      }
      // The current PATHWAY category set is authoritative; imported legacy
      // category definitions must not restore retired categories.
      state.categories = PATHWAY_CATEGORIES.map((category) => ({ ...category }));
      state.providers = parsed.providers.map(normalizeProviderCategories);
      state.editingProviderId = null;
      afterManagerChange();
    } catch {
      showToast('Could not read JSON file');
    } finally {
      e.target.value = '';
    }
  });
}

function askPasscode(title, { confirmField = false, note = '' } = {}) {
  return new Promise((resolve) => {
    const dlg = document.createElement('dialog');
    dlg.className = 'pass-dialog';
    dlg.innerHTML = `
      <form class="pass-form" novalidate>
        <h3>${escapeHtml(title)}</h3>
        ${note ? `<p class="muted">${escapeHtml(note)}</p>` : ''}
        <input type="password" name="p1" autocomplete="off" placeholder="Passphrase" aria-label="Passphrase">
        ${confirmField ? '<input type="password" name="p2" autocomplete="off" placeholder="Confirm passcode" aria-label="Confirm passcode">' : ''}
        <p class="pass-error" role="alert"></p>
        <div class="pass-actions">
          <button type="button" class="btn btn-secondary" data-cancel>Cancel</button>
          <button type="submit" class="btn btn-primary">Continue</button>
        </div>
      </form>`;
    document.body.appendChild(dlg);
    const form = dlg.querySelector('form');
    const err = dlg.querySelector('.pass-error');
    const done = (value) => { dlg.close(); dlg.remove(); resolve(value); };
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const p1 = form.p1.value;
      if (!p1) { err.textContent = 'Enter a passcode.'; return; }
      if (confirmField) {
        if (p1.length < 8) { err.textContent = 'Use at least 8 characters.'; return; }
        if (p1 !== form.p2.value) { err.textContent = 'Passcodes do not match.'; return; }
      }
      done(p1);
    });
    dlg.querySelector('[data-cancel]').addEventListener('click', () => done(null));
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); done(null); });
    dlg.showModal();
    form.p1.focus();
  });
}

function unlockManager() {
  state.managerUnlocked = true;
  if (!state.openFolds.includes('directory')) state.openFolds.push('directory');
  showToast('Manager Mode unlocked');
  renderSettingsView();
  setView('settings');
}

async function promptManagerAccess() {
  if (state.managerUnlocked && session.token) {
    if (!state.openFolds.includes('directory')) state.openFolds.push('directory');
    renderSettingsView();
    setView('settings');
    return;
  }
  const phrase = await askPasscode('Directory Manager', { note: 'Enter your manager passphrase.' });
  if (phrase === null) return;
  showToast('Signing in…');
  const res = await loginRemote(phrase);
  if (res.ok) {
    session.token = res.token;
    unlockManager();
    return;
  }
  const messages = {
    network: 'Connect to the internet to open Directory Manager.',
    wrong_passphrase: 'Incorrect passphrase.',
    locked: 'Too many attempts. Try again in 10 minutes.',
    device_pending: 'This device is waiting for your approval. Tick it on the Devices sheet, then try again.',
    device_full: 'Three devices are already approved. Untick one on the Devices sheet to use this one.',
    not_configured: 'Set the manager passphrase from the Pathway menu in your Google Sheet first.'
  };
  showToast(messages[res.error] || 'Could not sign in. Try again.', 5000);
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

function startSearchHints() {
  const hint = document.getElementById('search-hint');
  if (!hint || !searchInput) return;
  const text = hint.firstElementChild;
  const lines = ['Search for a service…', 'Try “shelter”', 'Try “legal aid”', 'Try “child protection”', 'Try “counselling”', 'Try “GBV”'];
  let i = 0;
  const sync = () => { hint.hidden = Boolean(searchInput.value) || document.activeElement === searchInput; };
  ['input', 'focus', 'blur'].forEach((ev) => searchInput.addEventListener(ev, sync));
  clearSearchBtn?.addEventListener('click', sync);
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  setInterval(() => {
    if (hint.hidden || document.hidden) return;
    const out = text.animate(
      [{ opacity: 1, transform: 'translateY(0)' }, { opacity: 0, transform: 'translateY(-60%)' }],
      { duration: 220, easing: 'ease-in', fill: 'forwards' }
    );
    out.onfinish = () => {
      out.cancel();
      i = (i + 1) % lines.length;
      text.textContent = lines[i];
      text.animate(
        [{ opacity: 0, transform: 'translateY(60%)' }, { opacity: 1, transform: 'translateY(0)' }],
        { duration: 260, easing: 'ease-out' }
      );
    };
  }, 3200);
}

async function init() {
  registerServiceWorker();

  let updatedVersion = '';
  try {
    const loaded = await loadInitialDirectory();
    if (loaded.updatedFrom) updatedVersion = loaded.version;
    state.version = loaded.version;
    state.categories = PATHWAY_CATEGORIES.map((category) => ({ ...category }));
    state.providers = loaded.providers.map(normalizeProviderCategories);
    state.prefs = { ...state.prefs, ...(loaded.prefs || {}) };
    state.syncVersion = loaded.syncVersion || '';
    state.syncPublishedAt = loaded.syncPublishedAt || '';
    state.unpublished = Boolean(loaded.unpublished);
    writeLocalState(state);
  } catch {
    showToast('Running in fallback mode');
  }

  if (!state.categories.length) state.categories = PATHWAY_CATEGORIES.map((category) => ({ ...category }));
  applyPreferences(state.prefs);

  document.getElementById('role-practitioner-btn')?.addEventListener('click', () => {
    refreshDiscovery();
    setView('discovery');
  });

  backBtn?.addEventListener('click', () => setView('discovery'));
  document.querySelectorAll('[data-close]').forEach((btn) => btn.addEventListener('click', () => setView('role')));

  const themeToggleBtn = document.getElementById('theme-toggle-btn');
  updateThemeControl();
  themeToggleBtn?.addEventListener('click', () => {
    state.prefs.theme = state.prefs.theme === 'dark' ? 'light' : 'dark';
    applyPreferences(state.prefs);
    writeLocalState(state);
    updateThemeControl();
  });

  document.getElementById('sync-btn')?.addEventListener('click', () => runSync({ manual: true }));
  window.addEventListener('online', () => runSync());
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && Date.now() - syncUi.lastChecked > 5 * 60 * 1000) runSync();
  });

  let longPressFired = false;
  settingsBtn?.addEventListener('click', () => {
    if (longPressFired) { longPressFired = false; return; }
    renderSettingsView();
    setView('settings');
  });

  // 3-second long-press on Settings icon to unlock Manager Mode
  let pressTimer = null;
  const startPress = () => {
    clearTimeout(pressTimer);
    longPressFired = false;
    pressTimer = setTimeout(() => {
      longPressFired = true;
      promptManagerAccess();
    }, 3000);
  };
  const cancelPress = () => clearTimeout(pressTimer);

  settingsBtn?.addEventListener('pointerdown', startPress);
  settingsBtn?.addEventListener('pointerup', cancelPress);
  settingsBtn?.addEventListener('pointerleave', cancelPress);
  settingsBtn?.addEventListener('pointercancel', cancelPress);

  searchInput?.addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    clearSearchBtn.hidden = !state.searchQuery;
    refreshDiscovery();
  });

  clearSearchBtn?.addEventListener('click', () => {
    state.searchQuery = '';
    searchInput.value = '';
    clearSearchBtn.hidden = true;
    refreshDiscovery();
  });

  startSearchHints();

  await runSplash();
  runSync();
  if (updatedVersion) showToast(`Directory updated to v${updatedVersion}`);
}

init();
