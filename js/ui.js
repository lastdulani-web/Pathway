export function escapeHtml(str = '') {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function applyPreferences(prefs = {}) {
  document.documentElement.dataset.theme = prefs.theme === 'dark' ? 'dark' : 'light';
  document.documentElement.dataset.contrast = prefs.contrast === 'high' ? 'high' : 'normal';
  const scale = Number(prefs.fontScale) || 1;
  document.documentElement.style.setProperty('--font-scale', String(scale));
}

export function showToast(message) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => el.classList.remove('show'), 2200);
}

export function searchProviders(providers, query, activeCategory) {
  const q = (query || '').trim().toLowerCase();

  return providers.filter((p) => {
    if (p.status && p.status.toUpperCase() !== 'ACTIVE') return false;

    // Backward-compatible category membership:
    // supports the existing single category and a future categories array.
    const providerCategories = Array.isArray(p.categories) ? p.categories : [];
    const belongsToCategory =
      p.category === activeCategory || providerCategories.includes(activeCategory);

    if (activeCategory && !belongsToCategory) return false;
    if (!q) return true;

    const haystack = (p.sensitiveService
      ? [p.name, p.category, ...providerCategories]
      : [
      p.name,
      p.category,
      ...providerCategories,
      ...(Array.isArray(p.tags) ? p.tags : []),
      p.services,
      p.contactPerson,
      p.coverageArea
    ])
      .filter(Boolean)
      .join(' ')
      .toLowerCase();

    return haystack.includes(q);
  });
}

export function renderCategories(
  container,
  categories,
  activeCategory,
  providers,
  query,
  onSelect,
  onOpenProvider
) {
  if (!container) return;

  container.innerHTML = categories
    .map((cat) => {
      const selected = activeCategory === cat.name;
      const matches = selected
        ? searchProviders(providers, query, cat.name)
        : [];

      return `
        <section class="category-item ${selected ? 'is-expanded' : ''}" style="--category-accent:${escapeHtml(cat.color || '#1E3A5F')}">
          <button
            type="button"
            class="cat-card ${selected ? 'is-selected' : ''}"
            data-category="${escapeHtml(cat.name)}"
            aria-expanded="${selected}"
          >
            <span class="cat-icon" aria-hidden="true">
              ${escapeHtml(cat.icon || '📌')}
            </span>
            <span class="cat-card-content">
              <span class="cat-card-title">${escapeHtml(cat.name)}</span>
              <span class="cat-card-meta">
                ${selected ? 'Hide service providers' : 'Explore available services'}
              </span>
            </span>
            <span class="cat-chevron" aria-hidden="true">
              ${selected ? '⌃' : '⌄'}
            </span>
          </button>

          <div class="category-providers" ${selected ? '' : 'hidden'}>
            <div class="category-providers-heading">
              <span>AVAILABLE SERVICE PROVIDERS</span>
              <span class="provider-count">${matches.length}</span>
            </div>
            <div class="category-provider-list"></div>
          </div>
        </section>
      `;
    })
    .join('');

  container.querySelectorAll('.cat-card').forEach((btn) => {
    btn.addEventListener('click', () => onSelect(btn.dataset.category));
  });

  container.querySelectorAll('.category-item.is-expanded').forEach((item) => {
    const list = item.querySelector('.category-provider-list');
    const category = item.querySelector('.cat-card')?.dataset.category;
    const matches = searchProviders(providers, query, category);
    renderProviderList(list, matches, onOpenProvider);
  });
}

export function renderProviderList(container, providers, onOpenProvider) {
  if (!container) return;

  if (!providers.length) {
    container.innerHTML = `<div class="card"><p class="muted">No matching service providers found. Try another keyword or clear your filter.</p></div>`;
    return;
  }

  container.innerHTML = providers
    .map((p) => `
      <article class="card">
        <div class="provider-category-label">${escapeHtml((Array.isArray(p.categories) && p.categories.length ? p.categories : [p.category]).filter(Boolean).join(' · ') || 'Service Provider')}${p.sensitiveService ? ' • Sensitive Service' : ''}</div>
        <h3 style="margin:4px 0 6px;">${escapeHtml(p.name)}</h3>
        ${p.sensitiveService ? '' : `<p style="margin:0 0 10px;">${escapeHtml(p.services || '')}</p>`}
        <div class="muted" style="font-size:0.85rem;margin-bottom:10px;">
          ${p.coverageArea && !p.sensitiveService ? `Coverage: ${escapeHtml(p.coverageArea)}` : ''}
        </div>
        <button type="button" class="btn btn-primary" data-id="${escapeHtml(p.id)}">
          View Referral Details
          <span>${p.sensitiveService ? 'How to arrange access' : 'Call, email, copy, or share'}</span>
        </button>
      </article>
    `)
    .join('');

  container.querySelectorAll('button[data-id]').forEach((btn) => {
    btn.addEventListener('click', () => onOpenProvider(btn.dataset.id));
  });
}

export function renderProviderDetail(container, provider) {
  if (!provider) return;

  const isSensitive = Boolean(provider.sensitiveService);
  const providerCategories = Array.isArray(provider.categories) && provider.categories.length
    ? provider.categories
    : (provider.category ? [provider.category] : []);
  const categorySummary = providerCategories.join(' · ') || 'Service';
  if (isSensitive) {
    container.innerHTML = `
      <div class="card">
        <div class="provider-category-label">${escapeHtml(categorySummary)} • Sensitive Service</div>
        <h2 style="margin:4px 0 12px;">${escapeHtml(provider.name)}</h2>
        <div class="sensitive-banner">
          <strong>Sensitive Service</strong><br>
          Details for this service are intentionally not kept in PATHWAY. To arrange access or placement, please contact:<br>
          • SAPS<br>
          • Your social worker<br>
          • Johannesburg Child Welfare
        </div>
      </div>
    `;
    return;
  }

  const subject = encodeURIComponent(`Referral Enquiry - ${categorySummary}`);
  const mailHref = provider.email ? `mailto:${encodeURIComponent(provider.email)}?subject=${subject}` : '';
  const telHref = provider.telephone ? `tel:${encodeURIComponent(provider.telephone)}` : '';

  const locationBlock = isSensitive
    ? `
      <div class="sensitive-banner">
        <strong>Sensitive Service</strong><br>
        For placement assistance contact:<br>
        • Designated Social Worker<br>
        • SAPS<br>
        • Department of Social Development<br>
        • Approved Intake Agency<br>
        <small class="muted">Location information intentionally restricted.</small>
      </div>
    `
    : `
      <p><strong>Address:</strong> ${escapeHtml(provider.address || 'Not listed')}</p>
      <p><strong>Coverage Area:</strong> ${escapeHtml(provider.coverageArea || 'Not listed')}</p>
    `;

  const shareText = [
    provider.name,
    `Categories: ${categorySummary}`,
    provider.telephone ? `Tel: ${provider.telephone}` : null,
    provider.email ? `Email: ${provider.email}` : null,
    isSensitive ? 'Location restricted — coordinate via approved intake/social worker.' : (provider.address ? `Address: ${provider.address}` : null)
  ]
    .filter(Boolean)
    .join('\n');

  container.innerHTML = `
    <div class="card">
      <div class="provider-category-label">${escapeHtml(categorySummary)}</div>
      <h2 style="margin:4px 0 8px;">${escapeHtml(provider.name)}</h2>
      <p>${escapeHtml(provider.services || '')}</p>
      <hr style="border:0;border-top:1px solid var(--line);margin:12px 0;">
      <p><strong>Contact Person / Desk:</strong> ${escapeHtml(provider.contactPerson || 'Not listed')}</p>
      <p><strong>Telephone:</strong> ${escapeHtml(provider.telephone || 'Not listed')}</p>
      <p><strong>Email:</strong> ${escapeHtml(provider.email || 'Not listed')}</p>
      <p><strong>Operating Hours:</strong> ${escapeHtml(provider.operatingHours || 'Not listed')}</p>
      ${locationBlock}
      ${provider.referralRequirements ? `<p><strong>Referral Requirements:</strong> ${escapeHtml(provider.referralRequirements)}</p>` : ''}
      ${provider.notes ? `<p class="muted"><strong>Notes:</strong> ${escapeHtml(provider.notes)}</p>` : ''}

      ${telHref ? `<a class="btn btn-action" href="${telHref}">📞 Call Organisation<span>${escapeHtml(provider.telephone)}</span></a>` : ''}
      ${mailHref ? `<a class="btn btn-secondary" href="${mailHref}">✉ Send Referral Email<span>${escapeHtml(provider.email)}</span></a>` : ''}
      <button id="copy-provider-btn" type="button" class="btn btn-success">📋 Copy Details<span>Copy summary to clipboard</span></button>
      <button id="share-provider-btn" type="button" class="btn btn-secondary">🔗 Share Details<span>Share via WhatsApp, SMS, or other apps</span></button>
    </div>
  `;

  document.getElementById('copy-provider-btn')?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(shareText);
      showToast('Referral details copied');
    } catch {
      showToast('Unable to copy automatically');
    }
  });

  document.getElementById('share-provider-btn')?.addEventListener('click', async () => {
    if (navigator.share) {
      try {
        await navigator.share({ title: provider.name, text: shareText });
      } catch {
        // User cancelled share sheet
      }
    } else {
      try {
        await navigator.clipboard.writeText(shareText);
        showToast('Details copied for sharing');
      } catch {
        showToast('Sharing not supported on this browser');
      }
    }
  });
}
