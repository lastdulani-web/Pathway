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

const state = {
  version: '2.1.0',
  categories: [],
  providers: [],
  prefs: { theme: 'light', contrast: 'normal', fontScale: 1 },
  activeCategory: '',
  searchQuery: '',
  previousView: 'view-role',
  managerUnlocked: false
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

function refreshDiscovery() {
  renderCategories(
    document.getElementById('category-grid'),
    state.categories,
    state.activeCategory,
    (catName) => {
      state.activeCategory = state.activeCategory === catName ? '' : catName;
      refreshDiscovery();
    }
  );

  const matches = searchProviders(state.providers, state.searchQuery, state.activeCategory);
  renderProviderList(document.getElementById('results-section'), matches, (providerId) => {
    const found = state.providers.find((p) => p.id === providerId);
    if (found) {
      renderProviderDetail(document.getElementById('provider-detail'), found);
      setView('provider');
    }
  });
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

  if (mgrPanel) {
    mgrPanel.hidden = !state.managerUnlocked;
    if (state.managerUnlocked) {
      mgrPanel.innerHTML = `
        <div class="card">
          <h3>Directory Manager Mode</h3>
          <p class="muted">Active providers loaded: ${state.providers.length} across ${state.categories.length} categories.</p>
          <button id="export-json-btn" type="button" class="btn btn-success">
            Export Directory Backup (JSON)
            <span>Download a local copy of categories &amp; providers</span>
          </button>
        </div>
      `;
      document.getElementById('export-json-btn')?.addEventListener('click', () => {
        const blob = new Blob(
          [JSON.stringify({ version: state.version, categories: state.categories, providers: state.providers }, null, 2)],
          { type: 'application/json' }
        );
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'pathway-directory-backup.json';
        a.click();
        URL.revokeObjectURL(url);
        showToast('Directory exported');
      });
    }
  }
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
    state.categories = loaded.categories;
    state.providers = loaded.providers;
    state.prefs = { ...state.prefs, ...(loaded.prefs || {}) };
  } catch {
    showToast('Running in fallback mode');
  }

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