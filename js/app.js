import {
  loadInitialDirectory,
  writeLocalState,
  getStoredManagerPasscode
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
  { name: 'Legal Assistance & Justice Services', icon: '⚖️', color: '#5D4037' },
  { name: 'Documentation & Immigration Services', icon: '🪪', color: '#546E7A' },
  { name: 'Anti-Human Trafficking Services', icon: '🕊️', color: '#7B1FA2', sensitiveDefault: true },
  { name: 'HIV Related Support Services', icon: '🎗️', color: '#AD1457' },
  { name: 'Municipal services', icon: '🏙️', color: '#607D8B' },
  { name: 'Schools', icon: '🎓', color: '#D4A017' },
  { name: 'Emergency Contacts', icon: '🚨', color: '#D84315' }
];

function normalizeProviderCategories(provider) {
  const allowed = new Set(PATHWAY_CATEGORIES.map((category) => category.name));
  const existing = Array.isArray(provider.categories)
    ? provider.categories.filter((name) => allowed.has(name))
    : [];
  const legacyPrimary = allowed.has(provider.category) ? provider.category : '';
  const categories = [...new Set(existing.length ? existing : (legacyPrimary ? [legacyPrimary] : []))];
  return { ...provider, categories, category: categories[0] || provider.category || '' };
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
  editingProviderId: null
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

function setView(targetKey) {
  state.previousView = Object.entries(views).find(([, el]) => !el.hidden)?.[0] || 'role';
  Object.entries(views).forEach(([key, el]) => {
    el.hidden = key !== targetKey;
  });
  backBtn.hidden = targetKey === 'role';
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
          providers: state.providers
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

function renderSettingsView() {
  const panel = document.getElementById('settings-panel');
  const mgrPanel = document.getElementById('manager-panel');
  if (!panel) return;

  panel.innerHTML = `
    <div class="card">
      <h2>Settings &amp; Accessibility</h2>
      <p class="muted">Zero beneficiary data is collected or stored on this device.</p>
      <button id="toggle-theme-btn" type="button" class="btn btn-secondary">
        Appearance: ${state.prefs.theme === 'dark' ? 'Dark Mode' : 'Light Mode'}
        <span>Tap to switch light/dark theme</span>
      </button>
      <button id="toggle-font-btn" type="button" class="btn btn-secondary">
        Text Size: ${state.prefs.fontScale > 1 ? 'Larger Font (115%)' : 'Standard Font (100%)'}
        <span>Tap to adjust readability</span>
      </button>
      <button id="toggle-contrast-btn" type="button" class="btn btn-secondary">
        Contrast: ${state.prefs.contrast === 'high' ? 'High Contrast' : 'Normal'}
        <span>Tap to toggle high contrast borders</span>
      </button>
      <button id="unlock-manager-btn" type="button" class="btn btn-primary">
        ${state.managerUnlocked ? 'Directory Manager Mode (Unlocked)' : 'Unlock Directory Manager Mode'}
        <span>Requires manager password</span>
      </button>
    </div>
    <div class="card">
      <h3>About Pathway</h3>
      <p class="muted">Version ${escapeHtml(state.version)} • Offline-first community resource &amp; referral navigator.</p>
    </div>
  `;

  document.getElementById('toggle-theme-btn')?.addEventListener('click', () => {
    state.prefs.theme = state.prefs.theme === 'dark' ? 'light' : 'dark';
    applyPreferences(state.prefs);
    writeLocalState(state);
    renderSettingsView();
  });

  document.getElementById('toggle-font-btn')?.addEventListener('click', () => {
    state.prefs.fontScale = state.prefs.fontScale > 1 ? 1 : 1.15;
    applyPreferences(state.prefs);
    writeLocalState(state);
    renderSettingsView();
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
          <span>Mark as Sensitive Service (suppresses physical address)</span>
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

  document.getElementById('mgr-provider-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = document.getElementById('mgr-name').value.trim();
    const categories = [...document.querySelectorAll('input[name="mgr-categories"]:checked')].map((input) => input.value);
    const category = categories[0] || '';
    const services = document.getElementById('mgr-services').value.trim();
    if (!name || !services) return;
    if (!categories.length) { showToast('Select at least one service category'); return; }

    const tags = document
      .getElementById('mgr-tags')
      .value.split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    const payload = {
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
    };

    if (editingProvider) {
      state.providers = state.providers.map((item) => (item.id === editingProvider.id ? payload : item));
      state.editingProviderId = null;
      showToast('Provider updated');
    } else {
      state.providers.push(payload);
      showToast('Provider added');
    }

    writeLocalState(state);
    refreshDiscovery();
    renderSettingsView();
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
      writeLocalState(state);
      refreshDiscovery();
      renderSettingsView();
      showToast('Provider status updated');
    });
  });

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
      writeLocalState(state);
      refreshDiscovery();
      renderSettingsView();
      showToast('Directory imported');
    } catch {
      showToast('Could not read JSON file');
    } finally {
      e.target.value = '';
    }
  });
}

function promptManagerAccess() {
  if (state.managerUnlocked) {
    renderSettingsView();
    setView('settings');
    return;
  }
  const entered = window.prompt('Enter Manager password:');
  if (entered === null) return;
  if (entered === getStoredManagerPasscode()) {
    state.managerUnlocked = true;
    showToast('Manager Mode unlocked');
    renderSettingsView();
    setView('settings');
  } else {
    showToast('Incorrect password');
  }
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

async function init() {
  registerServiceWorker();

  try {
    const loaded = await loadInitialDirectory();
    state.version = loaded.version;
    state.categories = PATHWAY_CATEGORIES.map((category) => ({ ...category }));
    state.providers = loaded.providers.map(normalizeProviderCategories);
    state.prefs = { ...state.prefs, ...(loaded.prefs || {}) };
  } catch {
    showToast('Running in fallback mode');
  }

  if (!state.categories.length) state.categories = PATHWAY_CATEGORIES.map((category) => ({ ...category }));
  applyPreferences(state.prefs);

  document.getElementById('role-practitioner-btn')?.addEventListener('click', () => {
    refreshDiscovery();
    setView('discovery');
  });

  document.getElementById('role-manager-btn')?.addEventListener('click', () => {
    promptManagerAccess();
  });

  backBtn?.addEventListener('click', () => {
    const currentView = Object.entries(views).find(([, el]) => !el.hidden)?.[0];
    if (currentView === 'provider') {
      setView('discovery');
    } else if (currentView === 'settings') {
      setView(state.previousView === 'settings' ? 'role' : state.previousView);
    } else {
      setView('role');
    }
  });

  settingsBtn?.addEventListener('click', () => {
    renderSettingsView();
    setView('settings');
  });

  // 3-second long-press on Settings icon to unlock Manager Mode
  let pressTimer = null;
  const startPress = () => {
    clearTimeout(pressTimer);
    pressTimer = setTimeout(() => {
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

  await runSplash();
}

init();
