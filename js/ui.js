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
    if (activeCategory && p.category !== activeCategory) return false;
    if (!q) return true;

    const haystack = [
      p.name,
      p.category,
      ...(Array.isArray(p.tags) ? p.tags : []),
      p.services,
      p.contactPerson,
      p.coverageArea
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();

    return haystack.includes(q);
  });
}

export function renderCategories(container, categories, activeCategory, onSelect) {
  container.innerHTML = categories
    .map((cat) => {
      const selected = activeCategory === cat.name;
      return `
        <button
          type="button"
          class="cat-card"
          style="border-top-color:${escapeHtml(cat.color || '#1E3A5F')};${selected ? 'outline:2px solid #1E3A5F;' : ''}"
          data-category="${escapeHtml(cat.name)}"
        >
          <div>${escapeHtml(cat.icon || '📌')} ${escapeHtml(cat.name)}</div>
        </button>
      `;
    })
    .join('');

  container.querySelectorAll('.cat-card').forEach((btn) => {
    btn.addEventListener('click', () => onSelect(btn.dataset.category));
  });
}

export function renderProviderList(container, providers, onOpenProvider) {
  if (!providers.length) {
    container.innerHTML = `<div class="card"><p class="muted">No matching service providers found. Try another keyword or clear your filter.</p></div>`;
    return;
  }

  container.innerHTML = providers
    .map((p) => `
      <article class="card">
        <div class="muted" style="font-size:0.8rem;font-weight:700;">${escapeHtml(p.category)}${p.sensitiveService ? ' • Sensitive Service' : ''}</div>
        <h3 style="margin:4px 0 6px;">${escapeHtml(p.name)}</h3>
        <p style="margin:0 0 10px;">${escapeHtml(p.services || '')}</p>
        <div class="muted" style="font-size:0.85rem;margin-bottom:10px;">
          ${p.coverageArea ? `Coverage: ${escapeHtml(p.coverageArea)}` : ''}
        </div>
        <button type="button" class="btn btn-primary" data-id="${escapeHtml(p.id)}">
          View Referral Details
          <span>Call, email, copy, or share</span>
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
  const subject = encodeURIComponent(`Referral Enquiry - ${provider.category || 'Service'}`);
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
    `Category: ${provider.category}`,
    provider.telephone ? `Tel: ${provider.telephone}` : null,
    provider.email ? `Email: ${provider.email}` : null,
    isSensitive ? 'Location restricted — coordinate via approved intake/social worker.' : (provider.address ? `Address: ${provider.address}` : null)
  ]
    .filter(Boolean)
    .join('\n');

  container.innerHTML = `
    <div class="card">
      <div class="muted" style="font-size:0.8rem;font-weight:700;">${escapeHtml(provider.category)}</div>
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