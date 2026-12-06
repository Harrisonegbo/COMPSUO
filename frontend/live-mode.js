(() => {
  const style = document.createElement('style');
  style.textContent = `
    body:not(.pw-authenticated) .app { visibility: hidden; }
    #pwAuthGate { position: fixed; inset: 0; z-index: 10000; display: grid; place-items: center; padding: 20px; background: #f3f6fa; }
    #pwAuthGate[hidden] { display: none; }
    #pwAuthGate .pw-auth-card { width: min(440px, 100%); padding: 26px; border: 1px solid #dfe6ef; border-radius: 14px; background: #fff; box-shadow: 0 18px 55px #18304a1c; }
    #pwAuthGate h1 { margin: 0 0 8px; font-size: 23px; }
    #pwAuthGate p { color: #64748b; font-size: 13px; }
    #pwAuthGate label { display: block; margin: 14px 0 6px; font-size: 12px; font-weight: 650; }
    #pwAuthGate input { width: 100%; padding: 10px 12px; border: 1px solid #d6deea; border-radius: 8px; }
    #pwApiControls { display: flex; flex-wrap: wrap; gap: 7px; margin-top: 8px; }
    #pwApiMessage { min-height: 18px; margin: 5px 0 10px; font-size: 11px !important; }
    #pwAuthGate .pw-auth-switch { display: flex; justify-content: center; gap: 6px; align-items: center; }
    #pwAuthGate .pw-auth-switch button { border: 0; background: none; color: #2676ee; font-weight: 700; }
    #pwAuthMessage { min-height: 20px; color: #9a5a00 !important; }
  `;
  document.head.append(style);

  document.body.insertAdjacentHTML('beforeend', `
    <section id="pwAuthGate" aria-labelledby="pwAuthTitle">
      <form class="pw-auth-card" id="pwAuthForm">
        <h1 id="pwAuthTitle">Sign in to COMPSUO</h1>
        <p id="pwAuthDescription">Sign in with your account to access this workspace.</p>
        <label for="pwApiUrl">Backend API URL</label>
        <input id="pwApiUrl" type="url" autocomplete="url" required>
        <div id="pwApiControls">
          <button class="btn small" type="button" id="pwCheckApi">Check API connection</button>
          <button class="btn small" type="button" id="pwUseDefaultApi">Use default API URL</button>
        </div>
        <p id="pwApiMessage" role="status" aria-live="polite"></p>
        <label for="pwEmail">Email</label>
        <input id="pwEmail" type="email" autocomplete="username" required>
        <label for="pwPassword">Password</label>
        <input id="pwPassword" type="password" autocomplete="current-password" minlength="12" required>
        <div id="pwBootstrapField" hidden>
          <label for="pwBootstrapToken">Initial administrator setup token</label>
          <input id="pwBootstrapToken" type="password" autocomplete="off">
        </div>
        <p id="pwAuthMessage" role="status"></p>
        <button class="btn primary" type="submit" style="width:100%">Sign in</button>
        <p class="pw-auth-switch"><span id="pwAuthSwitchText">Need an account?</span><button type="button" id="pwAuthSwitch">Create account</button></p>
      </form>
    </section>
  `);

  let quickBooksStatus = null;
  let currentUser = null;
  let authMode = 'login';
  let quickBooksData = null;
  let quickBooksItems = [];
  let competitorHistory = new Map();
  let profitWatchDecisions = new Map();
  let profitWatchActions = [];
  let profitWatchLayerError = '';
  let selectedProfitCompetitorId = '';
  let selectedInvoiceCostCandidate = null;
  let providerHealth = null;
  let lastClientRefreshAt = 0;
  let localProfitLossSummary = { count: 0, latest: null, error: '' };
  let clientRefreshInProgress = false;
  let backendLoadLiveData = pwLoadLiveData;
  let originalRenderAll = renderAll;
  let originalEditNegotiation = editNegotiation;
  let originalReadAlert = readAlert;

  function loadNegotiations() {
    try {
      const saved = JSON.parse(localStorage.getItem('compsuoNegotiations') || '[]');
      return Array.isArray(saved) ? saved : [];
    } catch (error) {
      console.warn('Could not load locally saved negotiation drafts.', error);
      return [];
    }
  }

  function setEmptyWorkspace() {
    competitors = [];
    competitorHistory.clear();
    invoices = [];
    alerts = [];
    savings = [];
    suppliers = [];
    negotiations = loadNegotiations();
    quickBooksItems = [];
    quickBooksData = null;
  }

  function showGate(message) {
    document.body.classList.remove('pw-authenticated');
    $('#pwAuthGate').hidden = false;
    $('#pwApiUrl').value = PW_API_BASE;
    $('#pwAuthMessage').textContent = message || 'Sign in to continue.';
  }

  function setAuthMode(mode) {
    authMode = mode;
    const registering = mode === 'register';
    $('#pwAuthTitle').textContent = registering ? 'Create a COMPSUO account' : 'Sign in to COMPSUO';
    $('#pwAuthDescription').textContent = registering
      ? 'New accounts need administrator approval. The first account requires the setup token.'
      : 'Sign in with your account to access this workspace.';
    $('#pwPassword').autocomplete = registering ? 'new-password' : 'current-password';
    $('#pwPassword').minLength = registering ? 12 : 1;
    $('#pwBootstrapField').hidden = !registering;
    $('#pwAuthForm button[type="submit"]').textContent = registering ? 'Create account' : 'Sign in';
    $('#pwAuthSwitchText').textContent = registering ? 'Already have an account?' : 'Need an account?';
    $('#pwAuthSwitch').textContent = registering ? 'Sign in' : 'Create account';
    $('#pwAuthMessage').textContent = '';
  }

  function hideGate() {
    document.body.classList.add('pw-authenticated');
    $('#pwAuthGate').hidden = true;
    $('#pwPassword').value = '';
  }

  function setIdentity() {
    const label = $('.user-label');
    const avatar = $('.avatar');
    if (!currentUser || !label || !avatar) return;
    label.querySelector('b').textContent = currentUser.email;
    label.querySelector('div').textContent = `${currentUser.role} account`;
    avatar.textContent = currentUser.email.slice(0, 2).toUpperCase();
    avatar.setAttribute('aria-label', currentUser.email);
    installAccountControls();
  }

  function installAccountControls() {
    const saveButton = $('#saveSettings');
    if (!saveButton || $('#pwAccountControls')) return;
    const section = document.createElement('section');
    section.id = 'pwAccountControls';
    section.style.cssText = 'margin-top:20px;padding-top:16px;border-top:1px solid var(--line)';
    section.innerHTML = `
      <h3>Account security</h3>
      <div class="form-grid">
        <div class="field"><label for="pwCurrentPassword">Current password</label><input id="pwCurrentPassword" type="password" autocomplete="current-password"></div>
        <div class="field"><label for="pwNewPassword">New password (at least 12 characters)</label><input id="pwNewPassword" type="password" autocomplete="new-password" minlength="12"></div>
      </div>
      <p id="pwPasswordMessage" role="status"></p>
      <button class="btn" type="button" id="pwChangePassword">Change password</button>
    `;
    saveButton.parentElement.insertAdjacentElement('afterend', section);
    $('#pwChangePassword').addEventListener('click', async () => {
      const current = $('#pwCurrentPassword').value;
      const next = $('#pwNewPassword').value;
      const message = $('#pwPasswordMessage');
      if (!current || next.length < 12) {
        message.textContent = 'Enter your current password and a new password of at least 12 characters.';
        return;
      }
      try {
        await pwApi('/api/auth/change-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ current_password: current, new_password: next }),
        });

        $('#pwCurrentPassword').value = '';
        $('#pwNewPassword').value = '';
        message.textContent = 'Password changed. Other active sessions have been signed out.';
      } catch (error) {
        message.textContent = `Could not change password: ${error.message}`;
      }
    });
  }

  async function renderAdminPanel() {
    const settings = $('#page-settings .card');
    if (!settings || currentUser?.role !== 'admin') return;
    let panel = $('#pwAdminPanel');
    if (!panel) {
      panel = document.createElement('section');
      panel.id = 'pwAdminPanel';
      panel.style.cssText = 'margin-top:24px;padding-top:18px;border-top:1px solid var(--line)';
      settings.append(panel);
    }
    panel.innerHTML = '<h2>Workspace access & audit</h2><p>Approve registrations, assign roles, disable accounts, and review recent write activity.</p><div id="pwUserList">Loading accounts…</div><h3 style="margin-top:18px">Recent audit events</h3><div id="pwAuditList">Loading audit events…</div>';
    try {
      const [users, events] = await Promise.all([pwApi('/api/admin/users'), pwApi('/api/admin/audit?limit=50')]);
      $('#pwUserList').innerHTML = users.map(user => `
        <div class="mini-row" data-user-id="${user.id}">
          <div class="mini-info"><b>${esc(user.email)}</b><small>${user.approved ? 'Approved' : 'Awaiting approval'} · ${user.active ? 'Active' : 'Disabled'}</small></div>
          <select class="pw-role" aria-label="Role for ${esc(user.email)}">
            ${['admin','editor','viewer'].map(role => `<option value="${role}" ${role === user.role ? 'selected' : ''}>${role}</option>`).join('')}
          </select>
          ${user.approved ? '' : '<button class="btn small pw-approve">Approve</button>'}
          <button class="btn small pw-toggle">${user.active ? 'Disable' : 'Enable'}</button>
        </div>
      `).join('') || '<p>No accounts found.</p>';
      $('#pwAuditList').innerHTML = events.map(event => `
        <div class="mini-row"><div class="mini-info"><b>${esc(event.actor_email)} · ${esc(event.action)} ${esc(event.path)}</b><small>HTTP ${event.status_code} · ${esc(pwFmtDate(event.created_at))}</small></div></div>
      `).join('') || '<p>No audit events recorded.</p>';
      $('#pwUserList').querySelectorAll('.mini-row[data-user-id]').forEach(row => {
        row.querySelector('.pw-approve')?.addEventListener('click', async () => {
          try { await pwApi(`/api/admin/users/${row.dataset.userId}/approve`, { method: 'POST' }); await renderAdminPanel(); }
          catch (error) { toast(`Could not approve account: ${error.message}`); }
        });
        row.querySelector('.pw-toggle')?.addEventListener('click', async () => {
          const user = users.find(item => String(item.id) === row.dataset.userId);
          try { await pwApi(`/api/admin/users/${row.dataset.userId}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ active: !user.active }) }); await renderAdminPanel(); }
          catch (error) { toast(`Could not update account: ${error.message}`); }
        });
        row.querySelector('.pw-role')?.addEventListener('change', async event => {
          try { await pwApi(`/api/admin/users/${row.dataset.userId}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role: event.target.value }) }); await renderAdminPanel(); }
          catch (error) { toast(`Could not update role: ${error.message}`); }
        });
      });
    } catch (error) {
      panel.insertAdjacentHTML('beforeend', `<p role="status">Could not load access controls: ${esc(error.message)}</p>`);
    }
  }

  async function request(url, options = {}) {
    let response;
    try {
      response = await fetch(url, { credentials: 'include', ...options });
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
      const apiOrigin = String(url).match(/^https?:\/\/[^/]+/i)?.[0] || 'the configured API';
      throw new Error(`Could not reach ${apiOrigin}. Confirm the API is online and allows requests from ${location.origin}.`);
    }
    const body = await response.json().catch(() => ({}));
    if (response.status === 404) {
      throw new Error('Backend API route not found (404). Verify that this URL points to the deployed COMPSUO API service and that its latest backend deployment succeeded.');
    }
    if (!response.ok) throw new Error(body.detail || `Request failed (${response.status}).`);
    return body;
  }

  $('#pwUseDefaultApi').addEventListener('click', () => {
    PW_API_BASE = pwSecureApiBase(PW_DEFAULT_API_BASE);
    $('#pwApiUrl').value = PW_API_BASE;
    localStorage.setItem('compsuoApiBase', PW_API_BASE);
    $('#pwApiMessage').textContent = `Using ${PW_API_BASE}. Check the connection before signing in.`;
  });
  $('#pwCheckApi').addEventListener('click', async () => {
    const enteredBase = pwSecureApiBase($('#pwApiUrl').value);
    const message = $('#pwApiMessage');
    const button = $('#pwCheckApi');
    if (!enteredBase) {
      message.textContent = 'Enter a valid backend API URL first.';
      return;
    }
    PW_API_BASE = enteredBase;
    $('#pwApiUrl').value = enteredBase;
    localStorage.setItem('compsuoApiBase', enteredBase);
    button.disabled = true;
    message.textContent = 'Checking API and database…';
    try {
      const health = await request(`${PW_API_BASE}/api/health`);
      if (health.status !== 'ok' || health.database !== 'ok') {
        throw new Error(`API responded, but health is ${health.status || 'unknown'} and database is ${health.database || 'unknown'}.`);
      }
      message.textContent = `API and database are ready at ${PW_API_BASE}.`;
    } catch (error) {
      message.textContent = `Connection check failed: ${error.message}`;
    } finally {
      button.disabled = false;
    }
  });

  async function signIn(event) {
    event.preventDefault();
    const message = $('#pwAuthMessage');
    const button = $('#pwAuthForm button[type="submit"]');
    const enteredBase = pwSecureApiBase($('#pwApiUrl').value);
    if (!enteredBase) {
      message.textContent = 'Enter the backend API URL.';
      return;
    }
    PW_API_BASE = enteredBase;
    localStorage.setItem('compsuoApiBase', PW_API_BASE);
    button.disabled = true;
    message.textContent = 'Connecting…';
    try {
      const payload = {
        email: $('#pwEmail').value.trim(),
        password: $('#pwPassword').value,
      };
      if (authMode === 'register') payload.bootstrap_token = $('#pwBootstrapToken').value;
      const result = await request(`${PW_API_BASE}/api/auth/${authMode}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (authMode === 'register' && !result.approved) {
        message.textContent = result.message;
        return;
      }
      currentUser = result.user || currentUser;
      await boot();
      if (!document.body.classList.contains('pw-authenticated')) {
        message.textContent = 'The API accepted the login, but COMPSUO could not establish a session. Check browser cookie settings and the API session response.';
      }
    } catch (error) {
      message.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  }

  function mapQuickBooksData() {
    if (!quickBooksData) {
      suppliers = [];
      quickBooksItems = [];
      return;
    }
    if (quickBooksData.company_name && $('#businessSelect')?.options[0]) {
      $('#businessSelect').options[0].text = quickBooksData.company_name;
      $('#settingBusiness').value = quickBooksData.company_name;
    }
    suppliers = quickBooksData.vendors.map(vendor => ({
      id: vendor.id,
      name: vendor.name,
      category: 'QuickBooks vendor',
      date: 'Live from QuickBooks',
      trend: '—',
      status: vendor.active ? 'Active' : 'Inactive',
    }));
    quickBooksItems = quickBooksData.items;
    const uploadedInvoices = invoices;
    const qboInvoices = quickBooksData.bills.map(bill => ({
      id: `qbo-${bill.id}`,
      supplier: bill.supplier,
      date: bill.date || 'Date unavailable',
      category: (bill.line_items || []).map(line => line.description).filter(Boolean).slice(0, 2).join(', ') || 'QuickBooks bill',
      amount: Number(bill.total || 0),
      status: 'QuickBooks bill',
      file: `Bill ${bill.document_number || bill.id}`,
      currency: bill.currency,
      lineItems: bill.line_items || [],
    }));
    invoices = [...qboInvoices, ...uploadedInvoices];
    const sourceAlerts = quickBooksData.price_changes.map((change, index) => ({
      id: `qbo-observation-${index}`,
      type: 'supplier',
      title: `${change.supplier}: ${change.item} price changed`,
      detail: `${change.previous_unit_price} → ${change.unit_price} ${change.currency} (${change.change_percent > 0 ? '+' : ''}${change.change_percent}%). ${change.evidence}.`,
      time: change.date || 'QuickBooks history',
      read: true,
      apiKind: 'quickbooks_observation',
    }));
    alerts = [...alerts.filter(alert => alert.apiKind !== 'quickbooks_observation'), ...sourceAlerts];
  }

  async function refreshBackendRecords() {
    await pwLoadLiveData();
    negotiations = loadNegotiations();
    lastClientRefreshAt = Date.now();
  }

  async function loadProfitWatchLayers() {
    const [decisionsResult, actionsResult] = await Promise.all([
      pwApi('/api/profitwatch/decisions').then(data => ({ data })).catch(error => ({ error })),
      pwApi('/api/profitwatch/actions').then(data => ({ data })).catch(error => ({ error })),
    ]);
    profitWatchLayerError = [decisionsResult.error, actionsResult.error]
      .filter(Boolean)
      .map(error => error.message)
      .join(' · ');
    profitWatchDecisions = new Map(
      (decisionsResult.data?.items || []).map(item => [Number(item.competitor_id), item]),
    );
    profitWatchActions = actionsResult.data?.actions || [];
  }

  pwLoadLiveData = async function () {
    const [, status, health] = await Promise.all([
      backendLoadLiveData(),
      pwApi('/api/integrations/quickbooks/status'),
      pwApi('/api/health'),
    ]);
    negotiations = loadNegotiations();
    lastClientRefreshAt = Date.now();
    quickBooksStatus = status;
    providerHealth = health;
    quickBooksData = status.connected ? await pwApi('/api/integrations/quickbooks/dashboard') : null;
    mapQuickBooksData();
    const historyResults = await Promise.all(competitors.map(async item => {
      try {
        return [item.id, { rows: await pwApi(`/api/competitors/${item.id}/history`), error: null }];
      } catch (error) {
        console.warn(`Could not load price history for competitor ${item.id}.`, error);
        return [item.id, { rows: [], error: error.message }];
      }
    }));
    competitorHistory = new Map(historyResults);
    await loadProfitWatchLayers();
    renderAll();
  };

  const mapsPriceLevelLabel = level => ({
    PRICE_LEVEL_FREE: 'Free',
    PRICE_LEVEL_INEXPENSIVE: 'Inexpensive',
    PRICE_LEVEL_MODERATE: 'Moderate',
    PRICE_LEVEL_EXPENSIVE: 'Expensive',
    PRICE_LEVEL_VERY_EXPENSIVE: 'Very expensive',
  })[level] || '';

  const watchCurrencyMatches = item => (item.currency || '').toUpperCase() === (item.lastPriceCurrency || item.currency || '').toUpperCase();
  const watchHasPrice = item => item.lastPrice !== null && item.lastPrice !== undefined && Number.isFinite(Number(item.lastPrice));
  const watchPosition = item => {
    if (!watchHasPrice(item)) return 'unobserved';
    if (!watchCurrencyMatches(item) || !(item.mine > 0)) return 'uncomparable';
    const difference = (Number(item.lastPrice) - item.mine) / item.mine;
    return difference < -0.03 ? 'lower' : difference > 0.03 ? 'higher' : 'same';
  };
  const watchPositionLabel = position => ({
    lower: 'Competitor lower',
    higher: 'You are lower',
    same: 'Similar',
    unobserved: 'Not scanned',
    uncomparable: 'Not comparable',
  })[position] || 'Unknown';
  const watchMoney = (value, currency) => {
    if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—';
    try {
      return new Intl.NumberFormat(selectedLocale, {
        style: 'currency',
        currency: /^[A-Z]{3}$/.test(currency || '') ? currency : 'USD',
        maximumFractionDigits: 2,
      }).format(Number(value));
    } catch {
      return `${Number(value).toFixed(2)} ${currency || ''}`.trim();
    }
  };
  const safePublicUrl = value => {
    try {
      const url = new URL(value);
      return ['https:', 'http:'].includes(url.protocol) ? url.href : null;
    } catch {
      return null;
    }
  };
  const watchGap = item => (Number(item.lastPrice) - item.mine) / item.mine;
  const watchFreshness = item => {
    if (!watchHasPrice(item)) return 'missing';
    const history = competitorHistory.get(item.id)?.rows || [];
    const timestamps = [item.lastCheckedAt, ...history.map(row => row.captured_at)]
      .map(value => Date.parse(value || ''))
      .filter(Number.isFinite);
    if (!timestamps.length) return 'missing';
    const ageHours = Math.max(0, (Date.now() - Math.max(...timestamps)) / 3600000);
    return ageHours <= 24 ? 'fresh' : ageHours <= 168 ? 'recent' : 'stale';
  };
  const watchRecentChanges = item => {
    const rows = competitorHistory.get(item.id)?.rows || [];
    const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
    return rows.slice(0, -1).reduce((count, current, index) => {
      const previous = rows[index + 1];
      const currentAt = Date.parse(current.captured_at);
      if (!Number.isFinite(currentAt) || currentAt < cutoff) return count;
      return count + (current.currency === previous.currency && Number(current.price) !== Number(previous.price) ? 1 : 0);
    }, 0);
  };

  function profitWatchInvoiceCandidate(item) {
    if (!item) return null;
    const normalize = value => String(value || '').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
    const productName = normalize(item.item);
    const itemCurrency = String(item.currency || '').toUpperCase();
    for (const invoice of invoices) {
      const invoiceCurrency = String(invoice.currency || '').toUpperCase();
      for (const line of invoice.lineItems || []) {
        if (normalize(line.description) !== productName) continue;
        const currency = String(line.currency || invoiceCurrency).toUpperCase();
        if (!itemCurrency || currency !== itemCurrency) continue;
        const quantity = Number(line.quantity);
        const explicitUnitPrice = line.unit_price !== null
          && line.unit_price !== undefined
          && String(line.unit_price).trim() !== '';
        const totalInput = line.line_total ?? line.amount;
        const hasLineTotal = totalInput !== null
          && totalInput !== undefined
          && String(totalInput).trim() !== '';
        const lineTotal = Number(totalInput);
        const unitPrice = explicitUnitPrice
          ? Number(line.unit_price)
          : hasLineTotal && Number.isFinite(quantity) && quantity > 0 && Number.isFinite(lineTotal)
            ? lineTotal / quantity
            : NaN;
        if (!Number.isFinite(unitPrice) || unitPrice < 0) continue;
        const reference = `${invoice.supplier || 'Supplier'} · ${invoice.file || 'Invoice'} · ${invoice.date || 'Date unavailable'}`.slice(0, 200);
        return { unitPrice, currency, reference };
      }
    }
    return null;
  }

  function renderProfitWatchActionLog() {
    const container = $('#pwActionLog');
    if (!container) return;
    $('#pwActionLogCount').textContent = `${profitWatchActions.length} review${profitWatchActions.length === 1 ? '' : 's'}`;
    if (profitWatchLayerError && !profitWatchActions.length) {
      container.innerHTML = `<div class="empty">Action log unavailable: ${esc(profitWatchLayerError)}</div>`;
      return;
    }
    container.innerHTML = profitWatchActions.slice(0, 8).map(action => `
      <div class="mini-row">
        <div class="mini-info"><b>${esc(action.item)} · ${esc(action.competitor)} · ${esc(action.action_code.replace(/_/g, ' '))}</b>
          <small>${esc(action.note)} · Logged by ${esc(action.actor)} · ${esc(pwFmtDate(action.created_at))}${action.scenario_price !== null && action.scenario_price !== undefined ? ` · Scenario ${watchMoney(action.scenario_price, action.currency)}` : ''}</small>
        </div>
      </div>`).join('') || '<div class="empty">No action reviews recorded.</div>';
  }

  function renderProfitWorkbench(forceSelection = false) {
    const select = $('#pwProfileCompetitor');
    if (!select) return;
    const previousSelection = select.value || selectedProfitCompetitorId;
    select.innerHTML = `<option value="">Select a monitored item</option>${competitors.map(item =>
      `<option value="${esc(item.id)}">${esc(item.item)} · ${esc(item.competitor)} (${esc(item.currency)})</option>`,
    ).join('')}`;
    const selectedItem = competitors.find(item => String(item.id) === String(previousSelection)) || competitors[0] || null;
    const selectedId = selectedItem ? String(selectedItem.id) : '';
    const selectionChanged = forceSelection || selectedProfitCompetitorId !== selectedId;
    selectedProfitCompetitorId = selectedId;
    select.value = selectedId;

    const decision = selectedItem ? profitWatchDecisions.get(Number(selectedItem.id)) : null;
    const profile = decision?.profile || null;
    const canWrite = Boolean(PW_LIVE && currentUser && currentUser.role !== 'viewer' && selectedItem);
    const costFields = ['pwUnitCost', 'pwMonthlyUnits', 'pwMinimumMargin', 'pwSourceReference'];
    costFields.forEach(id => { $(`#${id}`).disabled = !canWrite; });
    $('#pwSaveCostProfile').disabled = !canWrite;
    $('#pwRunSimulation').disabled = !canWrite;
    $('#pwScenarioPrice').disabled = !selectedItem;
    $('#pwUseMarketPrice').disabled = !selectedItem || !decision?.market
      || decision.market.currency.toUpperCase() !== selectedItem.currency.toUpperCase();
    $('#pwScenarioCurrency').textContent = selectedItem ? `· ${selectedItem.currency}` : '';
    $('#pwCostTruthState').textContent = profile
      ? `Saved · ${pwFmtDate(profile.updated_at)}`
      : selectedItem ? 'No cost profile' : 'No monitored item';
    $('#pwCostTruthState').className = `tag ${profile ? '' : 'blue'}`;
    $('#pwCostStatus').textContent = !selectedItem
      ? 'Add a monitored item before recording its cost and monthly volume.'
      : currentUser?.role === 'viewer'
        ? 'Viewer access is read-only. Ask an editor or administrator to record cost truth.'
        : profitWatchLayerError
          ? `Decision layer API unavailable: ${profitWatchLayerError}`
          : 'Amounts use the monitored item’s reference currency. Add the source and period used for cost and volume.';

    if (selectionChanged) {
      $('#pwUnitCost').value = profile?.unit_cost ?? '';
      $('#pwMonthlyUnits').value = profile?.monthly_units ?? '';
      $('#pwMinimumMargin').value = profile?.minimum_margin_percent ?? '';
      $('#pwSourceReference').value = profile?.source_reference ?? '';
      const market = decision?.market;
      $('#pwScenarioPrice').value = market
        && market.currency.toUpperCase() === selectedItem?.currency.toUpperCase()
        ? market.price
        : '';
      $('#pwSimulationResults').textContent = profile
        ? `Cost profile loaded from ${profile.source_reference}. Enter a positive scenario price or use a currency-matched market observation.`
        : 'Save a source-backed unit cost, monthly volume, and minimum margin before simulating a price.';
    }

    selectedInvoiceCostCandidate = profitWatchInvoiceCandidate(selectedItem);
    const candidateBox = $('#pwInvoiceCostCandidate');
    if (candidateBox) {
      candidateBox.hidden = !selectedInvoiceCostCandidate;
      candidateBox.innerHTML = selectedInvoiceCostCandidate
        ? `<span>Possible exact-name invoice match: ${watchMoney(selectedInvoiceCostCandidate.unitPrice, selectedInvoiceCostCandidate.currency)} · ${esc(selectedInvoiceCostCandidate.reference)}. Review the original before using it.</span><button class="btn small" id="pwUseInvoiceCost" type="button" ${canWrite ? '' : 'disabled'}>Use as cost candidate</button>`
        : '';
      $('#pwUseInvoiceCost')?.addEventListener('click', () => {
        if (!selectedInvoiceCostCandidate) return;
        $('#pwUnitCost').value = String(selectedInvoiceCostCandidate.unitPrice);
        $('#pwSourceReference').value = selectedInvoiceCostCandidate.reference;
        $('#pwCostStatus').textContent = 'Invoice match copied as a candidate. Verify the source and enter the monthly volume before saving.';
      });
    }
    renderProfitWatchActionLog();
  }

  async function saveProfitWatchProfile() {
    const competitorId = Number($('#pwProfileCompetitor').value);
    const unitCostInput = $('#pwUnitCost').value.trim();
    const monthlyUnitsInput = $('#pwMonthlyUnits').value.trim();
    const minimumMarginInput = $('#pwMinimumMargin').value.trim();
    const unitCost = Number(unitCostInput);
    const monthlyUnits = Number(monthlyUnitsInput);
    const minimumMargin = Number(minimumMarginInput);
    const sourceReference = $('#pwSourceReference').value.trim();
    if (!competitorId || !unitCostInput || !monthlyUnitsInput || !minimumMarginInput
      || !Number.isFinite(unitCost) || unitCost < 0 || unitCost > 1000000000
      || !Number.isFinite(monthlyUnits) || monthlyUnits < 0
      || monthlyUnits > 1000000000
      || !Number.isFinite(minimumMargin) || minimumMargin < 0 || minimumMargin >= 100
      || sourceReference.length < 3) {
      throw new Error('Enter a non-negative unit cost and monthly volume, a margin from 0 to under 100%, and a source reference.');
    }
    await pwApi(`/api/profitwatch/profiles/${competitorId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        unit_cost: unitCost,
        monthly_units: monthlyUnits,
        minimum_margin_percent: minimumMargin,
        source_reference: sourceReference,
      }),
    });
    return competitorId;
  }

  function renderProfitWatchSimulation(simulation) {
    const change = Number(simulation.monthly_contribution_change);
    const sign = change > 0 ? '+' : '';
    $('#pwSimulationResults').textContent = `At ${watchMoney(simulation.scenario_price, simulation.currency)}, estimated monthly contribution is ${watchMoney(simulation.scenario_monthly_contribution, simulation.currency)} (${sign}${watchMoney(change, simulation.currency)} versus the ${watchMoney(simulation.reference_price, simulation.currency)} reference at ${simulation.monthly_units} units/month). Gross margin: ${simulation.scenario_gross_margin_percent.toFixed(2)}%; minimum: ${simulation.minimum_margin_percent.toFixed(2)}%; price floor: ${watchMoney(simulation.minimum_price_for_margin, simulation.currency)}. ${simulation.meets_minimum_margin ? 'Meets' : 'Below'} the saved margin floor. ${simulation.assumption}`;
  }

  async function recordProfitWatchAction(competitorId, button) {
    const decision = profitWatchDecisions.get(Number(competitorId));
    const recommendation = decision?.recommendation;
    if (!recommendation) {
      toast('No current recommendation is available to review.');
      return;
    }
    const previousLabel = button.textContent;
    button.disabled = true;
    button.textContent = 'Logging…';
    try {
      await pwApi('/api/profitwatch/actions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          competitor_id: Number(competitorId),
          action_code: recommendation.code,
          note: `Reviewed; no price change applied. ${recommendation.label}: ${recommendation.reason}`.slice(0, 500),
          scenario_price: recommendation.scenario_price ?? null,
        }),
      });
      await loadProfitWatchLayers();
      renderLiveCompetitors();
      toast('Recommendation review logged. No market price was changed.');
    } catch (error) {
      toast(`Could not log recommendation review: ${error.message}`);
    } finally {
      button.disabled = false;
      button.textContent = previousLabel;
    }
  }

  function renderDecisionReview() {
    const readiness = $('#pwReviewReadiness');
    if (!readiness) return;
    const groups = new Map();
    competitors.filter(watchHasPrice).forEach(item => {
      const key = `${item.item.trim().toLowerCase()}|${(item.lastPriceCurrency || item.currency || '').toUpperCase()}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(item);
    });
    const matching = [...groups.values()].sort((left, right) => right.length - left.length)[0] || [];
    const evidenceSources = new Set(matching.filter(item => item.lastEvidence).map(item => item.competitor.trim().toLowerCase()).filter(Boolean));
    const observationsBySource = matching.map(item => {
      const snapshots = (competitorHistory.get(item.id)?.rows || [])
        .filter(row => row.evidence && String(row.evidence).trim()
          && (row.currency || '').toUpperCase() === (item.lastPriceCurrency || item.currency || '').toUpperCase()
          && Number.isFinite(Date.parse(row.captured_at || ''))
          && Number.isFinite(Number(row.price)))
        .map(row => ({ at: Date.parse(row.captured_at), price: Number(row.price), source: item.competitor }));
      if (!snapshots.length && item.lastEvidence && item.lastCheckedAt && watchHasPrice(item)) {
        const capturedAt = Date.parse(item.lastCheckedAt);
        if (Number.isFinite(capturedAt)) snapshots.push({ at: capturedAt, price: Number(item.lastPrice), source: item.competitor });
      }
      return snapshots.sort((left, right) => left.at - right.at);
    });
    const datedObservations = observationsBySource.reduce((total, rows) => total + rows.length, 0);
    const hasFreshEvidence = matching.some(item => item.lastEvidence && watchFreshness(item) === 'fresh');
    const score = (datedObservations ? 40 : 0)
      + (hasFreshEvidence ? 20 : 0)
      + (datedObservations >= 2 ? 20 : 0)
      + (evidenceSources.size >= 2 ? 20 : 0);
    const movementSource = observationsBySource
      .filter(rows => rows.length >= 2)
      .sort((left, right) => right[right.length - 1].at - left[left.length - 1].at)[0];
    let movement = 'Not assessed';
    let movementDetail = 'Needs two dated observations from one source';
    let movementDirection = null;
    if (movementSource) {
      const previous = movementSource[movementSource.length - 2];
      const latest = movementSource[movementSource.length - 1];
      const delta = latest.price - previous.price;
      movementDirection = delta < 0 ? 'down' : delta > 0 ? 'up' : 'stable';
      movement = delta < 0 ? 'Observed decline' : delta > 0 ? 'Observed increase' : 'Observed stability';
      movementDetail = `${previous.source} · ${formatMoney(previous.price, matching[0]?.lastPriceCurrency || matching[0]?.currency)} → ${formatMoney(latest.price, matching[0]?.lastPriceCurrency || matching[0]?.currency)}`;
    }

    readiness.textContent = `${score} / 100`;
    $('#pwReviewReadinessLabel').textContent = datedObservations
      ? `${datedObservations} dated observation${datedObservations === 1 ? '' : 's'} · heuristic, not probability`
      : 'No submitted evidence observations';
    $('#pwReviewMovement').textContent = movement;
    $('#pwReviewMovementDetail').textContent = movementDetail;
    $('#pwReviewSources').textContent = String(evidenceSources.size);
    $('#pwReviewSourceDetail').textContent = matching.length
      ? `For ${matching[0].item} · same currency`
      : 'No matching product and currency group';
    const savedSimulation = matching
      .map(item => profitWatchDecisions.get(Number(item.id))?.market_price_simulation)
      .find(Boolean);
    $('#pwReviewScenario').textContent = savedSimulation
      ? `${savedSimulation.monthly_contribution_change > 0 ? '+' : ''}${watchMoney(savedSimulation.monthly_contribution_change, savedSimulation.currency)} / mo`
      : 'Not ready';
    $('#pwReviewScenarioDetail').textContent = savedSimulation
      ? `At market price · fixed ${savedSimulation.monthly_units} units/month · demand response excluded`
      : 'Add source-backed cost and monthly units, then use a same-currency market price.';

    let path = 'Hold & verify';
    let guidance = 'Confirm product equivalence, currency, evidence date, and landed cost before considering a price change.';
    if (score >= 60 && movementDirection === 'down') {
      path = 'Protect margin';
      guidance = 'Comparable prices show a decline. Check landed cost and your minimum margin before considering a response; do not match an unverified price.';
    } else if (score >= 60 && evidenceSources.size >= 2) {
      path = 'Controlled, reversible test';
      guidance = 'Multiple sources have dated evidence. If product and offer conditions match, consider a limited test and review the measured outcome before scaling.';
    } else if (score >= 40) {
      path = 'Verify before acting';
      guidance = 'Some dated evidence exists, but corroboration is limited. Refresh the source and verify the exact item, unit, currency, and promotion first.';
    }
    $('#pwReviewPath').textContent = path;
    $('#pwReviewGuidance').textContent = guidance;
  }

  function renderLiveCompetitors() {
    const body = $('#competitorRows');
    if (!body) return;
    const scanAvailable = PW_LIVE && providerHealth?.openai_configured !== false;
    const query = ($('#competitorSearch')?.value || '').trim().toLowerCase();
    const industryFilter = $('#competitorIndustryFilter')?.value || 'all';
    const filter = $('#competitorFilter')?.value || 'all';
    const evidenceFilter = $('#competitorEvidenceFilter')?.value || 'all';
    const filtered = competitors.filter(item => {
      const industry = item.industry || 'General business';
      const matchesQuery = `${item.item} ${item.competitor} ${industry}`.toLowerCase().includes(query);
      const position = watchPosition(item);
      const freshness = watchFreshness(item);
      return matchesQuery && (industryFilter === 'all' || industry === industryFilter)
        && (filter === 'all' || filter === position)
        && (evidenceFilter === 'all' || evidenceFilter === freshness);
    });
    body.innerHTML = filtered.map(item => {
      const priceCurrency = item.lastPriceCurrency || item.currency;
      const hasPrice = watchHasPrice(item);
      const comparable = watchPosition(item) !== 'uncomparable' && hasPrice;
      const history = competitorHistory.get(item.id);
      const layer = profitWatchDecisions.get(Number(item.id));
      const changeCount = watchRecentChanges(item);
      const freshness = watchFreshness(item);
      const freshnessLabel = freshness === 'fresh' ? 'Fresh' : freshness === 'recent' ? 'Recent' : freshness === 'stale' ? 'Stale' : 'Not verified';
      const freshnessClass = freshness === 'fresh' ? '' : freshness === 'recent' ? 'warn' : freshness === 'stale' ? 'danger' : 'blue';
      const sourceUrl = safePublicUrl(item.url);
      const position = watchPosition(item);
      const positionClass = position === 'lower' ? 'warn' : position === 'uncomparable' || position === 'unobserved' ? 'blue' : '';
      const locationLabel = item.googlePlaceId ? 'Maps profile linked · location detail unavailable' : 'Location not supplied';
      const behavior = history?.error ? 'History unavailable' : `${changeCount} price change${changeCount === 1 ? '' : 's'} · 30 days`;
      const evidence = item.lastEvidence
        ? `<small title="${esc(item.lastEvidence)}">${esc(item.lastEvidence.length > 64 ? `${item.lastEvidence.slice(0, 61)}…` : item.lastEvidence)}</small>`
        : '<small>No source evidence saved</small>';
      const evidenceContext = item.lastEvidence ? 'Evidence submitted' : 'No evidence submitted · confidence not scored';
      const gapAmount = comparable ? Number(item.lastPrice) - item.mine : null;
      const gapLabel = comparable
        ? `${gapAmount > 0 ? '+' : ''}${watchMoney(gapAmount, item.currency)} · ${(watchGap(item) * 100 > 0 ? '+' : '') + (watchGap(item) * 100).toFixed(1)}% vs your price`
        : '';
      const behaviorData = layer?.behavior;
      const directionLabel = behaviorData?.direction === 'up' ? 'up'
        : behaviorData?.direction === 'down' ? 'down'
          : behaviorData?.direction === 'stable' ? 'stable'
            : 'insufficient history';
      const movementLabel = behaviorData?.movement_percent === null || behaviorData?.movement_percent === undefined
        ? ''
        : ` · ${behaviorData.movement_percent > 0 ? '+' : ''}${behaviorData.movement_percent}%`;
      const trust = layer?.trust;
      const trustLabel = trust?.score === null || trust?.score === undefined
        ? 'Trust unscored'
        : `Evidence ${trust.score}/100 · ${trust.label}`;
      const simulation = layer?.market_price_simulation;
      const scenarioChange = simulation
        ? `${simulation.monthly_contribution_change > 0 ? '+' : ''}${watchMoney(simulation.monthly_contribution_change, simulation.currency)} / mo`
        : '—';
      const scenarioBasis = simulation
        ? `At market price · fixed ${simulation.monthly_units} units/month`
        : layer?.profile ? 'No same-currency market price' : 'Needs cost + volume profile';
      const recommendation = layer?.recommendation;
      const canLogAction = Boolean(PW_LIVE && currentUser && currentUser.role !== 'viewer' && recommendation);
      return `
        <tr>
          <td><b>${esc(item.item)}</b><small>${esc(item.industry || 'General business')} · ${esc(item.competitor)}</small><small>${locationLabel} · SKU / GTIN not captured</small></td>
          <td>${watchMoney(item.mine, item.currency)}<small>${esc(item.currency)}</small></td>
          <td>${hasPrice ? watchMoney(item.lastPrice, priceCurrency) : '—'}<small>${hasPrice ? esc(priceCurrency) : esc(item.checked || 'Not scanned')}</small></td>
          <td>${tag(watchPositionLabel(position), positionClass)}${gapLabel ? `<small>${gapLabel}</small>` : ''}</td>
          <td title="${esc(simulation?.assumption || 'Save a source-backed cost and monthly volume to calculate a fixed-volume scenario.')}">${esc(scenarioChange)}<small>${esc(scenarioBasis)}</small></td>
          <td title="${esc(`${behaviorData?.basis || history?.error || ''} ${trust?.basis || ''}`.trim())}">${esc(behavior)}<small>${esc(directionLabel)}${esc(movementLabel)} · ${behaviorData?.observations_30d ?? 0} scans in 30d</small><small>${tag(freshnessLabel, freshnessClass)} · ${esc(item.checked || 'No scan time')}</small><small>${esc(trustLabel)} · ${esc(evidenceContext)}</small></td>
          <td><div class="pw-table-recommendation"><b>${esc(recommendation?.label || 'Waiting for evidence')}</b><small>${esc(recommendation?.reason || 'Run a market scan to generate a reviewable next step.')}</small></div>${canLogAction ? `<button class="btn small" type="button" data-record-action="${item.id}">Log review</button>` : ''}${sourceUrl ? `<a class="pw-evidence-link" href="${esc(sourceUrl)}" target="_blank" rel="noopener noreferrer">Review source ↗</a><br>` : ''}<button class="btn small" type="button" data-scan-competitor="${item.id}" ${scanAvailable ? '' : 'disabled title="Website scans require OPENAI_API_KEY on the backend."'}>${hasPrice ? 'Verify now' : 'Run first scan'}</button>${evidence}</td>
        </tr>`;
    }).join('') || '<tr><td colspan="7" class="empty">No monitored competitors match this filter.</td></tr>';
    const count = $('#competitorCount');
    if (count) count.textContent = `${competitors.length} tracked item${competitors.length === 1 ? '' : 's'}`;
    renderDecisionReview();

    const observed = competitors.filter(watchHasPrice);
    const comparable = observed.filter(item => watchPosition(item) !== 'uncomparable' && item.mine > 0);
    const lowerItems = comparable.filter(item => watchPosition(item) === 'lower');
    const unscanned = competitors.filter(item => !watchHasPrice(item));
    const gapAverage = comparable.length
      ? comparable.reduce((sum, item) => sum + watchGap(item), 0) / comparable.length * 100
      : null;
    const latestScan = competitors
      .map(item => item.lastCheckedAt ? Date.parse(item.lastCheckedAt) : NaN)
      .filter(Number.isFinite)
      .sort((left, right) => right - left)[0];
    const priority = lowerItems
      .sort((left, right) => watchGap(left) - watchGap(right))[0]
      || comparable.slice().sort((left, right) => Math.abs(watchGap(right)) - Math.abs(watchGap(left)))[0];
    const actionItem = priority || competitors[0] || null;
    const dateText = new Intl.DateTimeFormat(selectedLocale, {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(new Date());
    const hour = new Date().getHours();
    const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
    $('#pwMorningDate').textContent = dateText;
    $('#pwMorningGreeting').textContent = `${greeting} · Decision Engine`;
    $('#pwMorningPriority').textContent = priority
      ? `Priority 1: Verify ${priority.competitor}'s ${priority.item} listing at ${watchMoney(priority.lastPrice, priority.lastPriceCurrency || priority.currency)} (${Math.abs(watchGap(priority) * 100).toFixed(1)}% ${watchPosition(priority) === 'lower' ? 'below' : 'from'} your reference).`
      : unscanned.length
        ? `Priority 1: Scan ${unscanned[0].item} at ${unscanned[0].competitor}; no saved public price is available yet.`
        : 'No comparable saved competitor price needs review.';
    $('#pwMorningFollowup').textContent = 'Price position is not profit exposure. Simulations use saved cost and volume inputs and hold demand constant.';

    const prioritySimulation = actionItem
      ? profitWatchDecisions.get(Number(actionItem.id))?.market_price_simulation
      : null;
    $('#pwProfitRisk').textContent = prioritySimulation
      ? `${prioritySimulation.monthly_contribution_change > 0 ? '+' : ''}${watchMoney(prioritySimulation.monthly_contribution_change, prioritySimulation.currency)} / mo`
      : '—';
    $('#pwProfitRiskNote').textContent = prioritySimulation
      ? `Market-price scenario for ${actionItem.item} · fixed volume`
      : 'Needs same-currency market data and saved cost + volume';
    $('#pwRecoverable').textContent = '—';
    $('#pwRecoverableNote').textContent = 'No verified action outcomes recorded';
    $('#pwPriceGap').textContent = gapAverage === null ? '—' : `${gapAverage > 0 ? '+' : ''}${gapAverage.toFixed(1)}%`;
    $('#pwPriceGapNote').textContent = comparable.length
      ? `Average market gap · ${comparable.length} same-currency observation${comparable.length === 1 ? '' : 's'}`
      : 'No comparable live prices yet';
    const layerReadiness = [
      competitors.some(item => profitWatchDecisions.get(Number(item.id))?.profile),
      competitors.some(item => profitWatchDecisions.get(Number(item.id))?.market),
      competitors.some(item => (profitWatchDecisions.get(Number(item.id))?.behavior?.observations_30d || 0) >= 2),
      competitors.some(item => profitWatchDecisions.get(Number(item.id))?.trust?.score !== null
        && profitWatchDecisions.get(Number(item.id))?.trust?.score !== undefined),
      competitors.some(item => profitWatchDecisions.get(Number(item.id))?.market_price_simulation),
      competitors.some(item => profitWatchDecisions.get(Number(item.id))?.recommendation),
    ];
    const readyLayerCount = layerReadiness.filter(Boolean).length;
    $('#pwTwinScore').textContent = `${readyLayerCount} / 6`;
    $('#pwTwinScoreNote').textContent = `${layerReadiness.map((ready, index) => `${['Cost', 'Market', 'Behaviour', 'Trust', 'Simulation', 'Action'][index]} ${ready ? 'ready' : 'waiting'}`).join(' · ')}`;
    $('#pwCoachScore').textContent = `Layer readiness: ${readyLayerCount} / 6`;
    $('#pwCoachTiming').textContent = latestScan
      ? `Latest scan: ${new Date(latestScan).toLocaleString(selectedLocale)}`
      : 'Timing: no saved scan';
    $('#pwCoachSummary').textContent = priority
      ? `Observed ${watchMoney(priority.lastPrice, priority.lastPriceCurrency || priority.currency)} at ${priority.competitor} versus your ${watchMoney(priority.mine, priority.currency)} reference. ${profitWatchDecisions.get(Number(priority.id))?.recommendation?.reason || 'Verify product equivalence, currency, and source evidence.'}`
      : 'Connect a monitored product page and record a price to compare your reference against a live observation.';
    $('#pwEngineStatus').textContent = !PW_LIVE
      ? 'Sign in to load workspace price records.'
      : profitWatchLayerError
        ? `Decision layer API error: ${profitWatchLayerError}`
      : providerHealth?.openai_configured === false
        ? 'Live records connected; price scans need OPENAI_API_KEY configured on the backend.'
        : `${competitors.length} monitor${competitors.length === 1 ? '' : 's'} · ${observed.length} saved price${observed.length === 1 ? '' : 's'}${latestScan ? ` · refreshed ${new Date(latestScan).toLocaleTimeString(selectedLocale)}` : ''}`;

    const mapsItems = competitors.filter(item => safePublicUrl(item.googleMapsUri));
    $('#pwMapCoverage').textContent = mapsItems.length ? `${mapsItems.length} Maps profile${mapsItems.length === 1 ? '' : 's'}` : 'No location data';
    $('#pwMapSummary').textContent = mapsItems.length
      ? 'Linked business profiles provide approximate business-level price context only; exact shop distances and product prices are unavailable.'
      : 'Exact micro-location prices and your shop location are not connected.';
    $('#pwMapSources').innerHTML = mapsItems.slice(0, 3).map(item => {
      const link = safePublicUrl(item.googleMapsUri);
      const level = mapsPriceLevelLabel(item.googlePriceLevel);
      return `<a href="${esc(link)}" target="_blank" rel="noopener noreferrer">${esc(item.competitor)}${level ? ` · approximate ${esc(level)} level` : ' · open Maps profile'} ↗</a>`;
    }).join('');

    const totalChanges = observed.reduce((sum, item) => sum + (profitWatchDecisions.get(Number(item.id))?.behavior?.price_changes_30d ?? watchRecentChanges(item)), 0);
    const historyCount = observed.filter(item => (profitWatchDecisions.get(Number(item.id))?.behavior?.observations_30d || 0) > 1).length;
    $('#pwBehaviorCoverage').textContent = historyCount ? `${historyCount} with history` : 'Learning';
    $('#pwBehaviorSummary').textContent = historyCount
      ? `${totalChanges} saved market-price change${totalChanges === 1 ? '' : 's'} in the last 30 days across ${historyCount} items with repeat observations. This describes listings only; it does not infer competitor intent.`
      : 'Behaviour layer is live, but needs at least two dated scans in a currency to describe a price movement.';

    const freshCount = observed.filter(item => watchFreshness(item) === 'fresh').length;
    const recentCount = observed.filter(item => watchFreshness(item) === 'recent').length;
    const staleCount = observed.filter(item => watchFreshness(item) === 'stale').length;
    const notVerifiedCount = observed.filter(item => watchFreshness(item) === 'missing').length;
    const scoredCount = observed.filter(item => profitWatchDecisions.get(Number(item.id))?.trust?.score !== null
      && profitWatchDecisions.get(Number(item.id))?.trust?.score !== undefined).length;
    $('#pwTrustCoverage').textContent = observed.length ? `${scoredCount}/${observed.length} scored` : 'No scans';
    $('#pwTrustSummary').textContent = observed.length
      ? `${freshCount} fresh · ${recentCount} recent · ${staleCount} stale · ${notVerifiedCount} not verified. ${scoredCount} evidence-quality score${scoredCount === 1 ? '' : 's'} use documented factors; scores are not probabilities.`
      : 'Trust awaits a saved observation; the score is a transparent evidence-quality heuristic, not a probability.';

    const actionProduct = $('#pwActionProduct');
    const actionSubtitle = $('#pwActionSubtitle');
    const actionWhy = $('#pwActionWhy');
    const actionConfidence = $('#pwActionConfidence');
    const decisionOptions = $('#pwDecisionOptions');
    if (actionItem) {
      const layer = profitWatchDecisions.get(Number(actionItem.id));
      const recommendation = layer?.recommendation;
      const trust = layer?.trust;
      const sourceUrl = safePublicUrl(actionItem.url);
      const canLogAction = Boolean(PW_LIVE && currentUser && currentUser.role !== 'viewer' && recommendation);
      const marketPriceUsable = layer?.market
        && layer.market.currency.toUpperCase() === actionItem.currency.toUpperCase();
      actionProduct.textContent = `· ${actionItem.item} · ${actionItem.competitor}`;
      actionSubtitle.textContent = recommendation
        ? `${recommendation.label} · review only; the engine does not change prices automatically.`
        : 'No recommendation loaded. Check the decision-layer API status.';
      actionWhy.textContent = recommendation?.reason || 'The latest evidence does not support a recommendation.';
      actionConfidence.textContent = trust?.score !== null && trust?.score !== undefined
        ? `${trust.score}/100 evidence quality · ${trust.freshness}`
        : 'Evidence quality not scored';
      decisionOptions.innerHTML = `
        <article class="pw-option-card"><span class="pw-eyebrow">A · ACTION</span><h3>${esc(recommendation?.label || 'Review evidence')}</h3><p>${esc(recommendation?.reason || 'Refresh the decision layer before choosing a next step.')}</p><div class="pw-option-buttons">${canLogAction ? `<button class="btn small" type="button" data-record-action="${actionItem.id}">Log recommendation review</button>` : '<span class="pw-muted">Review is read-only for this account</span>'}</div></article>
        <article class="pw-option-card"><span class="pw-eyebrow">B · SIMULATE</span><h3>Test a scenario</h3><p>${marketPriceUsable ? `Use the latest ${esc(layer.market.currency)} market price as a scenario, then review margin and fixed-volume contribution.` : 'Save a source-backed cost profile and same-currency market price before simulating.'}</p><div class="pw-option-buttons"><button class="btn small" type="button" data-use-market-price="${actionItem.id}" ${marketPriceUsable ? '' : 'disabled'}>Load market price</button></div></article>
        <article class="pw-option-card"><span class="pw-eyebrow">C · VERIFY</span><h3>Check the source again</h3><p>Confirm the exact product, unit, tax, promotion, and capture time before considering action.</p><div class="pw-option-buttons">${sourceUrl ? `<a class="btn small" href="${esc(sourceUrl)}" target="_blank" rel="noopener noreferrer">Open source</a>` : '<span class="pw-muted">Source URL unavailable</span>'}<button class="btn small" type="button" data-scan-competitor="${actionItem.id}" ${scanAvailable ? '' : 'disabled title="Website scans require OPENAI_API_KEY on the backend."'}>Scan again</button></div></article>`;
    } else {
      actionProduct.textContent = '';
      actionSubtitle.textContent = 'No monitored item is available for a recommendation.';
      actionWhy.textContent = 'Add a public price monitor to activate market evidence, cost profiles, and action review.';
      actionConfidence.textContent = 'Waiting for a monitored item';
      decisionOptions.innerHTML = '<div class="empty pw-action-empty">Add a monitored item to start the six decision layers.</div>';
    }

    renderProfitWorkbench();
    const checkButton = $('#pwCheckPrices');
    checkButton.disabled = !competitors.length || !scanAvailable;
    if (!checkButton.dataset.bound) {
      checkButton.dataset.bound = 'true';
      checkButton.addEventListener('click', async () => {
        if (!PW_LIVE || providerHealth?.openai_configured === false) {
          toast('Price scans are unavailable until the live backend and OpenAI provider are connected.');
          return;
        }
        if (!competitors.length) {
          toast('Add a competitor URL before checking prices.');
          return;
        }
        if (!window.confirm(`Scan ${competitors.length} monitored website${competitors.length === 1 ? '' : 's'}? This sends one request per site to the configured AI provider and uses its quota.`)) return;
        checkButton.disabled = true;
        let scanned = 0;
        let scanError = null;
        for (const item of competitors) {
          $('#pwEngineStatus').textContent = `Scanning ${scanned + 1} of ${competitors.length}: ${item.competitor} · ${item.item}`;
          try {
            await pwApi(`/api/competitors/${item.id}/scan`, { method: 'POST' });
            scanned += 1;
          } catch (error) {
            scanError = `Scan stopped at ${item.competitor}: ${error.message}`;
            break;
          }
        }
        try {
          await refreshBackendRecords();
        } catch (error) {
          scanError = `Scans completed, but refreshing saved data failed: ${error.message}`;
        } finally {
          checkButton.disabled = !competitors.length || providerHealth?.openai_configured === false;
        }
        $('#pwEngineStatus').textContent = scanError || `Completed ${scanned} of ${competitors.length} website scans.`;
        if (scanError) toast(scanError);
        else toast(`Completed ${scanned} competitor scan${scanned === 1 ? '' : 's'}. Review each source before acting.`);
      });
    }
    const viewActionsButton = $('#pwViewActions');
    if (!viewActionsButton.dataset.bound) {
      viewActionsButton.dataset.bound = 'true';
      viewActionsButton.addEventListener('click', () => $('#pwDecisionOptions').scrollIntoView({ behavior: 'smooth', block: 'center' }));
    }
    const askButton = $('#pwAskEngine');
    if (!askButton.dataset.bound) {
      askButton.dataset.bound = 'true';
      askButton.addEventListener('click', openDecisionQuestion);
    }
    const exportButton = $('#pwExportCompetitors');
    if (!exportButton.dataset.bound) {
      exportButton.dataset.bound = 'true';
      exportButton.addEventListener('click', exportCompetitorReport);
    }

    document.querySelectorAll('#competitorRows [data-scan-competitor], #pwDecisionOptions [data-scan-competitor]').forEach(button => {
      button.addEventListener('click', async () => {
        const id = button.getAttribute('data-scan-competitor');
        button.disabled = true;
        try {
          const result = await pwApi(`/api/competitors/${id}/scan`, { method: 'POST' });
          await refreshBackendRecords();
          toast(result.status === 'price_found'
            ? `Website price scanned: ${formatMoney(result.price, result.currency)}.`
            : result.message || 'No reliable website price was found.');
          if (result.google_maps_warning) toast(`Google Maps refresh failed: ${result.google_maps_warning}`);
        } catch (error) {
          toast(`Price scan failed: ${error.message}`);
        } finally {
          button.disabled = false;
        }
      });
    });
    document.querySelectorAll('#competitorRows [data-record-action], #pwDecisionOptions [data-record-action]').forEach(button => {
      button.addEventListener('click', () => recordProfitWatchAction(button.getAttribute('data-record-action'), button));
    });
    document.querySelectorAll('#pwDecisionOptions [data-use-market-price]').forEach(button => {
      button.addEventListener('click', () => {
        const competitorId = button.getAttribute('data-use-market-price');
        $('#pwProfileCompetitor').value = competitorId;
        selectedProfitCompetitorId = competitorId;
        renderProfitWorkbench(true);
        $('#pwScenarioPrice').focus();
        $('#pwProfitConsole').scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    });
    document.querySelectorAll('#pwDecisionOptions [data-copy-note]').forEach(button => {
      button.addEventListener('click', async () => {
        const item = competitors.find(candidate => String(candidate.id) === button.getAttribute('data-copy-note'));
        if (!item) return;
        const note = `Please verify the public listing for ${item.item} at ${item.competitor}: observed ${watchMoney(item.lastPrice, item.lastPriceCurrency || item.currency)} on ${item.checked || 'the latest saved scan'}. Our reference is ${watchMoney(item.mine, item.currency)}. Confirm the exact product, pack size, tax, and delivery before considering a price change.`;
        try {
          if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable in this browser.');
          await navigator.clipboard.writeText(note);
          toast('Price review note copied. Verify it before sharing.');
        } catch (error) {
          toast(`Could not copy review note: ${error.message}`);
        }
      });
    });
    const refreshButton = $('#pwRefreshCompetitors');
    if (refreshButton && !refreshButton.dataset.bound) {
      refreshButton.dataset.bound = 'true';
      refreshButton.addEventListener('click', async () => {
        refreshButton.disabled = true;
        refreshButton.textContent = 'Refreshing…';
        try {
          await pwLoadLiveData();
          toast('Competitor observations refreshed from the backend.');
        } catch (error) {
          toast(`Could not refresh competitor data: ${error.message}`);
        } finally {
          refreshButton.disabled = false;
          refreshButton.textContent = '↻ Refresh live data';
        }
      });
    }
  }

  function answerDecisionQuestion(question) {
    const query = question.trim().toLowerCase();
    if (!query) return 'Enter a product, competitor, or question to search saved price observations.';
    const namedMatch = competitors.find(item =>
      query.includes(item.item.toLowerCase()) || query.includes(item.competitor.toLowerCase()),
    );
    if (/profit|risk|recover|margin|customer|sales/.test(query)) {
      const layer = namedMatch
        ? profitWatchDecisions.get(Number(namedMatch.id))
        : [...profitWatchDecisions.values()].find(item => item.market_price_simulation);
      if (layer?.market_price_simulation) {
        const simulation = layer.market_price_simulation;
        const change = Number(simulation.monthly_contribution_change);
        return `At ${watchMoney(simulation.scenario_price, simulation.currency)}, estimated monthly contribution changes by ${change > 0 ? '+' : ''}${watchMoney(change, simulation.currency)} versus the reference, assuming ${simulation.monthly_units} units stay constant. This is a scenario, not a demand forecast; it excludes fixed overhead, taxes, and unrecorded costs.`;
      }
      return layer?.profile
        ? 'A cost profile is saved, but there is no same-currency market scenario. Enter a scenario price in Cost Truth & Profit Simulation.'
        : 'No cost and volume profile is saved for this item. Enter source-backed unit cost and monthly units in Cost Truth & Profit Simulation to run a fixed-volume scenario; customer loss and recovery are not inferred.';
    }
    if (/copycat|follower|weekend|aggress/.test(query)) {
      const behavior = namedMatch ? profitWatchDecisions.get(Number(namedMatch.id))?.behavior : null;
      return behavior
        ? `${behavior.observations_30d} saved price observations and ${behavior.price_changes_30d} observed price changes in the last 30 days; direction is ${behavior.direction}${behavior.movement_percent === null ? '' : ` (${behavior.movement_percent > 0 ? '+' : ''}${behavior.movement_percent}%)`}. This describes listing prices only; competitor intent and customer behaviour are not inferred.`
        : 'Behaviour summaries count dated public-price scans only. Copycat, follower, weekend, and aggression labels are not inferred.';
    }
    const match = namedMatch;
    if (match) {
      if (!watchHasPrice(match)) {
        return `No website price is saved for ${match.item} at ${match.competitor}. The last scan status is ${match.checked || 'not scanned'}.`;
      }
      const layer = profitWatchDecisions.get(Number(match.id));
      const currentPrice = watchMoney(match.lastPrice, match.lastPriceCurrency || match.currency);
      const gapText = watchPosition(match) === 'uncomparable'
        ? 'Currencies differ, so no direct price comparison is available.'
        : `${Math.abs(watchGap(match) * 100).toFixed(1)}% ${watchPosition(match) === 'lower' ? 'below' : watchPosition(match) === 'higher' ? 'above' : 'within 3% of'} your reference ${watchMoney(match.mine, match.currency)}.`;
      const evidence = match.lastEvidence ? ` Saved evidence: ${match.lastEvidence}.` : ' No source evidence was saved.';
      const trust = layer?.trust;
      const trustSummary = trust?.score === null || trust?.score === undefined
        ? ' Evidence quality is unscored.'
        : ` Evidence quality is ${trust.score}/100 (${trust.label}), a heuristic rather than a probability.`;
      const recommendation = layer?.recommendation?.reason || 'No recommendation is currently available.';
      return `${match.competitor} listed ${match.item} at ${currentPrice}; scanned ${match.checked || 'at an unknown time'}. ${gapText}${evidence}${trustSummary} Next step: ${recommendation}`;
    }
    const lower = competitors.filter(item => watchPosition(item) === 'lower');
    return `The workspace has ${competitors.length} monitored URL${competitors.length === 1 ? '' : 's'}, ${watchHasPriceCount()} saved website price${watchHasPriceCount() === 1 ? '' : 's'}, and ${lower.length} same-currency observation${lower.length === 1 ? '' : 's'} below your reference. Ask about a named product or competitor for its saved evidence.`;
  }

  function watchHasPriceCount() {
    return competitors.filter(watchHasPrice).length;
  }

  function openDecisionQuestion() {
    openModal(
      'Ask the Decision Engine',
      `<p style="font-size:12px;color:var(--muted)">Answers use saved competitor observations only. This is not an AI profit forecast or recommendation.</p><div class="field"><label for="pwDecisionQuestion">Question</label><input id="pwDecisionQuestion" placeholder="e.g. What is the latest rice price at North Market?"></div><div class="pw-voice-row"><button class="btn small" id="pwDecisionVoice" type="button">Use voice input</button><small id="pwDecisionVoiceStatus">Voice support depends on this browser.</small></div><p id="pwDecisionAnswer" class="pw-answer" role="status" aria-live="polite">Ask about a monitored product, competitor, or available evidence.</p>`,
      '<button class="btn" onclick="closeModal()">Close</button><button class="btn primary" id="pwDecisionAsk" type="button">Ask</button>',
    );
    const input = $('#pwDecisionQuestion');
    const answer = $('#pwDecisionAnswer');
    $('#pwDecisionAsk').addEventListener('click', () => {
      answer.textContent = answerDecisionQuestion(input.value);
    });
    $('#pwDecisionVoice').addEventListener('click', () => {
      const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
      const status = $('#pwDecisionVoiceStatus');
      if (!SpeechRecognition) {
        status.textContent = 'Voice input is not supported in this browser.';
        return;
      }
      const recognition = new SpeechRecognition();
      recognition.lang = selectedLocale || 'en-US';
      recognition.onresult = event => {
        input.value = event.results[0][0].transcript;
        status.textContent = 'Voice captured. Press Ask to search saved observations.';
      };
      recognition.onerror = event => {
        status.textContent = `Voice input failed: ${event.error}.`;
      };
      try {
        status.textContent = 'Listening…';
        recognition.start();
      } catch (error) {
        status.textContent = `Voice input could not start: ${error.message}`;
      }
    });
  }

  async function exportCompetitorReport() {
    const csvField = value => {
      const text = String(value ?? '');
      const safe = /^[\s]*[=+\-@]/.test(text) ? `'${text}` : text;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const rows = [
      ['Product / service', 'Business sector', 'Competitor', 'Your reference', 'Reference currency', 'Last observed price', 'Observed currency', 'Position', 'Price gap percent', 'Last checked', 'Market evidence', 'Extraction confidence', 'Product match', '30-day observations', '30-day price changes', 'Observed movement percent', 'Evidence trust score', 'Trust freshness', 'Unit cost', 'Monthly units', 'Minimum margin percent', 'Market scenario monthly contribution change', 'Recommended action', 'Recommendation reason', 'Last action review', 'Public URL'],
      ...competitors.map(item => {
        const layer = profitWatchDecisions.get(Number(item.id));
        const behaviorData = layer?.behavior;
        const trust = layer?.trust;
        const simulation = layer?.market_price_simulation;
        const lastAction = profitWatchActions.find(action => Number(action.competitor_id) === Number(item.id));
        return [
          item.item,
          item.industry || 'General business',
          item.competitor,
          item.mine,
          item.currency,
          item.lastPrice ?? '',
          item.lastPriceCurrency || item.currency,
          watchPositionLabel(watchPosition(item)),
          watchPosition(item) === 'uncomparable' || !watchHasPrice(item) ? '' : (watchGap(item) * 100).toFixed(2),
          item.lastCheckedAt || '',
          item.lastEvidence || '',
          layer?.market?.confidence ?? '',
          layer?.market?.product_match || '',
          behaviorData?.observations_30d ?? 0,
          behaviorData?.price_changes_30d ?? 0,
          behaviorData?.movement_percent ?? '',
          trust?.score ?? '',
          trust?.freshness || '',
          layer?.profile?.unit_cost ?? '',
          layer?.profile?.monthly_units ?? '',
          layer?.profile?.minimum_margin_percent ?? '',
          simulation?.monthly_contribution_change ?? '',
          layer?.recommendation?.label || '',
          layer?.recommendation?.reason || '',
          lastAction ? `${lastAction.note} · ${lastAction.actor} · ${lastAction.created_at}` : '',
          item.url || '',
        ];
      }),
    ];
    try {
      const file = new File([`\uFEFF${rows.map(row => row.map(csvField).join(',')).join('\r\n')}`], 'profitwatch-decision-engine.csv', { type: 'text/csv;charset=utf-8' });
      if (navigator.share && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ title: 'Competitor Price Decision Engine', text: 'Saved competitor price observations for review.', files: [file] });
        toast('Decision Engine report shared.');
        return;
      }
      const url = URL.createObjectURL(file);
      const link = document.createElement('a');
      link.href = url;
      link.download = file.name;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast('Decision Engine CSV exported.');
    } catch (error) {
      if (error.name !== 'AbortError') toast(`Could not export/share report: ${error.message}`);
    }
  }

  renderCompetitors = renderLiveCompetitors;
  $('#competitorIndustryFilter')?.addEventListener('change', renderLiveCompetitors);
  $('#competitorEvidenceFilter')?.addEventListener('change', renderLiveCompetitors);
  $('#pwRefreshDecisionReview')?.addEventListener('click', renderDecisionReview);
  $('#pwProfileCompetitor')?.addEventListener('change', () => renderProfitWorkbench(true));
  $('#pwSaveCostProfile')?.addEventListener('click', async () => {
    const button = $('#pwSaveCostProfile');
    button.disabled = true;
    try {
      await saveProfitWatchProfile();
      await loadProfitWatchLayers();
      renderLiveCompetitors();
      $('#pwCostStatus').textContent = 'Cost profile saved. Verify the source and assumptions before relying on its scenarios.';
      toast('Cost truth saved to the shared workspace.');
    } catch (error) {
      $('#pwCostStatus').textContent = `Could not save cost truth: ${error.message}`;
      toast(`Could not save cost truth: ${error.message}`);
    } finally {
      button.disabled = false;
    }
  });
  $('#pwRunSimulation')?.addEventListener('click', async () => {
    const button = $('#pwRunSimulation');
    const competitorId = Number($('#pwProfileCompetitor').value);
    const scenarioPrice = Number($('#pwScenarioPrice').value);
    if (!competitorId || !Number.isFinite(scenarioPrice) || scenarioPrice <= 0) {
      $('#pwCostStatus').textContent = 'Select a monitored item and enter a positive scenario price.';
      return;
    }
    button.disabled = true;
    try {
      await saveProfitWatchProfile();
      const result = await pwApi('/api/profitwatch/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ competitor_id: competitorId, scenario_price: scenarioPrice }),
      });
      await loadProfitWatchLayers();
      renderLiveCompetitors();
      renderProfitWatchSimulation(result.simulation);
      $('#pwCostStatus').textContent = 'Inputs saved. This is a fixed-volume scenario, not a demand forecast or price change.';
    } catch (error) {
      $('#pwCostStatus').textContent = `Simulation failed: ${error.message}`;
      toast(`Simulation failed: ${error.message}`);
    } finally {
      button.disabled = false;
    }
  });
  $('#pwUseMarketPrice')?.addEventListener('click', () => {
    const item = competitors.find(candidate => String(candidate.id) === $('#pwProfileCompetitor').value);
    const market = item ? profitWatchDecisions.get(Number(item.id))?.market : null;
    if (!item || !market || market.currency.toUpperCase() !== item.currency.toUpperCase()) {
      $('#pwCostStatus').textContent = 'No same-currency market price is available for this item.';
      return;
    }
    $('#pwScenarioPrice').value = String(market.price);
    $('#pwCostStatus').textContent = `Loaded saved market price ${watchMoney(market.price, market.currency)} as a scenario only; no price was changed.`;
  });

  function formatMoney(value, currency) {
    if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—';
    try {
      return new Intl.NumberFormat(selectedLocale, {
        style: 'currency',
        currency: /^[A-Z]{3}$/.test(currency || '') ? currency : 'USD',
        maximumFractionDigits: 0,
      }).format(Number(value));
    } catch {
      return `${Number(value).toFixed(2)} ${currency || ''}`.trim();
    }
  }

  function renderSupplierRows() {
    const body = $('#supplierRows');
    if (!body) return;
    body.innerHTML = suppliers.map(vendor => `
      <tr>
        <td><b>${esc(vendor.name)}</b></td><td>QuickBooks vendor</td>
        <td>Live source</td><td>—</td><td>${tag(vendor.status, vendor.status === 'Active' ? '' : 'warn')}</td>
        <td><span class="tag">Read only</span></td>
      </tr>
    `).join('') || `<tr><td colspan="6"><div class="empty">${quickBooksStatus?.connected ? 'No vendors were returned by QuickBooks.' : 'Connect QuickBooks to load the live supplier directory.'}</div></td></tr>`;
  }

  function renderProductRows() {
    const body = $('#productRows');
    if (!body) return;
    body.innerHTML = quickBooksItems.map(item => `
      <tr>
        <td><div class="product"><span class="product-emoji">▣</span><div><b>${esc(item.name)}</b><small>${esc(item.description || '')}</small></div></div></td>
        <td>${esc(item.type || 'QuickBooks item')}</td>
        <td>${formatMoney(item.unit_price, item.currency)}</td>
        <td>Not monitored</td><td>—</td><td><span class="tag">QuickBooks catalog</span></td>
      </tr>
    `).join('') || `<tr><td colspan="6"><div class="empty">${quickBooksStatus?.connected ? 'No active items were returned by QuickBooks.' : 'Connect QuickBooks to load live products and services.'}</div></td></tr>`;
  }

  function renderAnalyticsRows() {
    const page = $('#page-analytics');
    const note = page?.querySelector('.notice');
    if (note) note.textContent = 'Live QuickBooks financial report and bill history. Savings are not estimated; only recorded, verified outcomes are shown.';
    const charts = page?.querySelectorAll('.chart-area') || [];
    if (!quickBooksData) {
      if (charts[0]) charts[0].innerHTML = '<div class="empty">Connect QuickBooks to load live financial and bill-history data.</div>';
      if (charts[1]) charts[1].innerHTML = '<div class="empty">No verified savings are available.</div>';
      return;
    }
    if (charts[0]) {
      charts[0].innerHTML = quickBooksData.price_changes.length
        ? `<div class="mini-list">${quickBooksData.price_changes.slice(0, 12).map(change => `<div class="mini-row"><div class="mini-info"><b>${esc(change.supplier)} · ${esc(change.item)}</b><small>${esc(change.evidence)} · ${esc(change.date || '')}</small></div><div class="mini-value">${Number(change.change_percent) > 0 ? '+' : ''}${esc(change.change_percent)}%</div></div>`).join('')}</div>`
        : '<div class="empty">No comparable QuickBooks bill line items are available yet. Price movements require matching supplier and item descriptions across bills.</div>';
    }
    if (charts[1]) charts[1].innerHTML = '<div class="empty">No verified savings have been recorded. COMPSUO will not estimate savings from incomplete purchasing data.</div>';
  }

  function renderFinancialSummary() {
    const kpis = $('#page-dashboard .grid.kpis');
    if (!kpis) return;
    let summary = $('#pwQboFinancialSummary');
    if (!summary) {
      summary = document.createElement('section');
      summary.id = 'pwQboFinancialSummary';
      summary.className = 'card';
      summary.style.cssText = 'margin:0 0 18px;padding:18px';
      kpis.insertAdjacentElement('afterend', summary);
    }
    if (!quickBooksData) {
      summary.innerHTML = '<div class="card-head"><div><h2>QuickBooks financial summary</h2><p>Connect QuickBooks to load live report data.</p></div></div>';
      return;
    }
    const figures = [
      ['Income', quickBooksData.kpis.income],
      ['Expenses', quickBooksData.kpis.expenses],
      ['Net income', quickBooksData.kpis.net_income],
    ];
    summary.innerHTML = `
      <div class="card-head"><div><h2>QuickBooks financial summary</h2><p>${esc(quickBooksData.period.start)} to ${esc(quickBooksData.period.end)} · ${esc(quickBooksData.company_name || quickBooksData.company_id)}</p></div></div>
      <div class="grid kpis">${figures.map(([label, amount]) => `<div class="card kpi"><div><div class="kpi-label">${label}</div><div class="kpi-value">${formatMoney(amount, quickBooksData.kpis.currency)}</div><div class="kpi-note">QuickBooks Profit & Loss</div></div></div>`).join('')}</div>
    `;
  }

  function renderConnectedOverview() {
    const page = $('#page-dashboard');
    const kpis = page?.querySelector('.grid.kpis');
    if (!page || !kpis) return;
    page.querySelectorAll('.layout-main, .section-grid, .briefing').forEach(section => {
      section.style.display = 'none';
    });

    let overview = $('#pwConnectedOverview');
    if (!overview) {
      overview = document.createElement('section');
      overview.id = 'pwConnectedOverview';
      overview.className = 'pw-connected-overview';
    }
    const financialSummary = $('#pwQboFinancialSummary');
    (financialSummary || kpis).insertAdjacentElement('afterend', overview);

    const observed = competitors.filter(watchHasPrice);
    const qboConnected = Boolean(quickBooksStatus?.connected);
    const profiles = competitors.filter(item => profitWatchDecisions.get(Number(item.id))?.profile);
    const simulations = competitors.filter(item => profitWatchDecisions.get(Number(item.id))?.market_price_simulation);
    const fresh = observed.filter(item => watchFreshness(item) === 'fresh').length;
    const qboChanges = quickBooksData?.price_changes || [];
    const qboBills = quickBooksData?.bills || [];
    const invoiceCostCandidates = competitors
      .map(item => ({ item, candidate: profitWatchInvoiceCandidate(item) }))
      .filter(entry => entry.candidate);
    const normalize = value => String(value || '').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
    const exactSupplierMatches = qboChanges.map(change => ({
      change,
      item: competitors.find(item => normalize(item.item) === normalize(change.item)
        && String(item.currency || '').toUpperCase() === String(change.currency || '').toUpperCase()),
    }));

    const signals = [];
    invoiceCostCandidates.slice(0, 2).forEach(({ item, candidate }) => {
      signals.push({
        title: `Invoice cost candidate · ${item.item}`,
        detail: `${watchMoney(candidate.unitPrice, candidate.currency)} from ${candidate.reference}. Verify the invoice and unit basis before saving.`,
        action: 'Review cost input',
        competitorId: item.id,
      });
    });
    exactSupplierMatches.slice(0, 3).forEach(({ change, item }) => {
      const direction = Number(change.change_percent) > 0 ? 'up' : Number(change.change_percent) < 0 ? 'down' : 'unchanged';
      signals.push({
        title: `Supplier price ${direction} · ${change.supplier} · ${change.item}`,
        detail: `${Number(change.change_percent) > 0 ? '+' : ''}${change.change_percent}% in QuickBooks bill history · ${change.evidence || 'bill history'}${change.date ? ` · ${change.date}` : ''}.${item ? ' Exact-description match to a monitored item; verify unit and pack size.' : ' No exact-description match to a monitored item.'}`,
        action: item ? 'Review linked item' : 'Review supplier history',
        competitorId: item?.id,
        page: 'analytics',
      });
    });
    observed.slice(0, 3).forEach(item => {
      const layer = profitWatchDecisions.get(Number(item.id));
      const hasProfile = Boolean(layer?.profile);
      const simulation = layer?.market_price_simulation;
      const position = watchPosition(item);
      const positionText = position === 'uncomparable'
        ? 'Currencies differ; comparison unavailable.'
        : position === 'lower'
          ? 'Competitor is below your reference price.'
          : position === 'higher'
            ? 'Your reference price is below the competitor.'
            : 'Prices are within the similar-price range.';
      signals.push({
        title: `Market observation · ${item.item} · ${item.competitor}`,
        detail: `${watchMoney(item.lastPrice, item.lastPriceCurrency || item.currency)} · ${positionText} ${simulation
          ? `Fixed-volume scenario: ${simulation.monthly_contribution_change > 0 ? '+' : ''}${watchMoney(simulation.monthly_contribution_change, simulation.currency)} / month.`
          : hasProfile ? 'No saved scenario for this observation.' : 'Add verified cost and monthly volume to review a profit scenario.'}`,
        action: hasProfile ? 'Review profit scenario' : 'Add cost and volume',
        competitorId: item.id,
        page: 'competitors',
      });
    });

    const unreadAlerts = alerts.filter(alert => !alert.read && alert.apiKind !== 'quickbooks_observation');
    unreadAlerts.slice(0, 2).forEach(alert => {
      signals.push({
        title: alert.title,
        detail: alert.detail || 'Open the alert to review its saved evidence.',
        action: 'Review alert',
        page: 'alerts',
      });
    });

    const sourceCard = (title, status, detail, action, pageName, className = '') => `
      <article class="pw-source-card">
        <div class="pw-source-card-head"><h3>${esc(title)}</h3><span class="pw-source-state ${className}">${esc(status)}</span></div>
        <p>${esc(detail)}</p>
        <button class="link" type="button" data-go="${esc(pageName)}">${esc(action)} →</button>
      </article>`;
    const financeStatus = quickBooksStatus?.connected
      ? 'QuickBooks live'
      : localProfitLossSummary.count ? 'Browser-local only' : 'No financial data';
    const supplierDetail = quickBooksStatus?.connected
      ? `${qboBills.length} QuickBooks bills · ${qboChanges.length} comparable supplier price movement${qboChanges.length === 1 ? '' : 's'} · read-only`
      : `${invoices.length} saved invoice/bill record${invoices.length === 1 ? '' : 's'} · connect QuickBooks for synced bills and financial reports`;
    const localPnlDetail = localProfitLossSummary.error
      ? `Browser-local P&L unavailable: ${localProfitLossSummary.error}`
      : localProfitLossSummary.latest
        ? `${localProfitLossSummary.count} browser-local P&L record${localProfitLossSummary.count === 1 ? '' : 's'} · latest ${localProfitLossSummary.latest.entityName} · ${localProfitLossSummary.latest.period} · estimated net ${formatMoney(localProfitLossSummary.latest.netProfit, localProfitLossSummary.latest.currency)}`
        : 'No manually entered browser-local P&L records';
    const financeDetail = `${quickBooksData
      ? `QuickBooks net income ${formatMoney(quickBooksData.kpis.net_income, quickBooksData.kpis.currency)} · ${quickBooksData.period.start} to ${quickBooksData.period.end}`
      : 'QuickBooks report not connected'} · ${localPnlDetail}`;
    const profitDetail = profiles.length
      ? `${profiles.length} of ${competitors.length} monitored items have saved cost profiles · ${simulations.length} fixed-volume scenario${simulations.length === 1 ? '' : 's'}`
      : 'No cost profiles saved yet. Invoice matches remain candidates until a user reviews and saves them.';
    const signalRows = signals.slice(0, 7).map(signal => `
      <article class="pw-connected-signal">
        <div><b>${esc(signal.title)}</b><p>${esc(signal.detail)}</p></div>
        ${signal.competitorId
          ? `<button class="btn small" type="button" data-open-profitwatch="${esc(signal.competitorId)}">${esc(signal.action)}</button>`
          : `<button class="btn small" type="button" data-go="${esc(signal.page || 'alerts')}">${esc(signal.action)}</button>`}
      </article>`).join('');

    overview.innerHTML = `
      <div class="pw-connected-heading">
        <div><span class="pw-eyebrow">CONNECTED BUSINESS OVERVIEW</span><h2>One view. Evidence from each source.</h2>
          <p>Market observations, supplier records, and financial data stay linked to their source. A price comparison is not a profit forecast.</p></div>
        <span class="pw-connected-updated">${lastClientRefreshAt ? `Refreshed ${new Date(lastClientRefreshAt).toLocaleTimeString(selectedLocale)}` : 'Waiting for live records'}</span>
      </div>
      <div class="pw-source-grid">
        ${sourceCard('Market prices', `${observed.length} observed`, `${competitors.length} monitored URLs · ${fresh} fresh observation${fresh === 1 ? '' : 's'} · public-page scans`, 'Open Price Watch', 'competitors', observed.length ? 'is-ready' : '')}
        ${sourceCard('Supplier costs', quickBooksStatus?.connected ? 'QuickBooks live' : 'QuickBooks off', supplierDetail, quickBooksStatus?.connected ? 'Review supplier changes' : 'Connect a source', quickBooksStatus?.connected ? 'analytics' : 'settings', quickBooksStatus?.connected ? 'is-ready' : 'is-pending')}
        ${sourceCard('Profit review', `${profiles.length} cost profile${profiles.length === 1 ? '' : 's'}`, profitDetail, 'Review scenarios', 'competitors', profiles.length ? 'is-ready' : '')}
        ${sourceCard('Financials', financeStatus, financeDetail, 'Open P&L monitor', 'profitloss', qboConnected ? 'is-ready' : localProfitLossSummary.count ? '' : 'is-pending')}
      </div>
      <div class="pw-connected-flow" aria-label="How COMPSUO connects data">
        <div><span>1</span><b>Connect sources</b><small>QuickBooks bills and public price pages</small></div>
        <i aria-hidden="true">→</i>
        <div><span>2</span><b>Verify evidence</b><small>Check item, currency, source, and unit</small></div>
        <i aria-hidden="true">→</i>
        <div><span>3</span><b>Review profit</b><small>Save cost and volume; scenarios hold volume constant</small></div>
        <i aria-hidden="true">→</i>
        <div><span>4</span><b>Record a decision</b><small>Human review only; no automatic price changes</small></div>
      </div>
      <section class="pw-connected-queue card">
        <div class="card-head"><div><h2>Signals to review</h2><p>Cross-source matches are suggestions to verify, not automatic conclusions.</p></div><button class="link" type="button" data-go="competitors">Open decision workspace →</button></div>
        <div class="pw-connected-signals">${signalRows || '<div class="empty">No cross-source signals yet. Add a public price monitor or connect QuickBooks to start linking market and business records.</div>'}</div>
      </section>
    `;
  }

  document.addEventListener('click', event => {
    const button = event.target.closest('[data-open-profitwatch]');
    if (!button) return;
    const competitorId = button.getAttribute('data-open-profitwatch');
    showPage('competitors');
    window.setTimeout(() => {
      const select = $('#pwProfileCompetitor');
      if (!select || ![...select.options].some(option => option.value === competitorId)) return;
      select.value = competitorId;
      select.dispatchEvent(new Event('change'));
      $('#pwProfitConsole')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 100);
  });

  window.addEventListener('compsuo:pnl-summary', event => {
    const summary = event.detail;
    if (!summary || !Number.isInteger(summary.count)) {
      console.warn('Received an invalid local P&L summary event.');
      return;
    }
    localProfitLossSummary = summary;
    if ($('#pwConnectedOverview')) renderConnectedOverview();
  });

  function renderPurchaseOrders() {
    const page = $('#page-suppliers');
    if (!page) return;
    let card = $('#pwPurchaseOrders');
    if (!card) {
      card = document.createElement('section');
      card.id = 'pwPurchaseOrders';
      card.className = 'card';
      card.style.cssText = 'margin-top:18px';
      page.append(card);
    }
    const orders = quickBooksData?.purchase_orders || [];
    card.innerHTML = `
      <div class="card-head"><div><h2>QuickBooks purchase orders</h2><p>Read-only records from the connected company · latest ${quickBooksData?.data_limit || 0}</p></div></div>
      <div class="table-wrap"><table class="table"><thead><tr><th>PO</th><th>Supplier</th><th>Date</th><th>Total</th><th>Status</th></tr></thead><tbody>
      ${orders.map(order => `<tr><td>${esc(order.document_number || order.id)}</td><td>${esc(order.supplier)}</td><td>${esc(order.date || '—')}</td><td>${formatMoney(order.total, order.currency)}</td><td>${esc(order.status)}</td></tr>`).join('') || `<tr><td colspan="5"><div class="empty">${quickBooksStatus?.connected ? 'No purchase orders were returned by QuickBooks.' : 'Connect QuickBooks to load purchase orders.'}</div></td></tr>`}
      </tbody></table></div>
    `;
  }

  function renderLiveSurface() {
    const connected = Boolean(PW_LIVE);
    const qboConnected = Boolean(quickBooksStatus?.connected);
    const observed = competitors.filter(watchHasPrice);
    const supplierMovementCount = quickBooksData?.price_changes?.length;
    $('#page-suppliers [data-action="addSupplier"]')?.remove();
    $('#page-products [data-action="addProduct"]')?.remove();
    const count = (selector, value) => { const el = $(selector); if (el) el.textContent = String(value); };
    count('#kpiCompetitors', connected ? competitors.length : 0);
    count('#kpiChanges', connected ? observed.length : 0);
    count('#kpiSavings', qboConnected ? supplierMovementCount : '—');
    count('#kpiActions', connected ? alerts.filter(alert => !alert.read).length : 0);
    const dashboardLabels = $('#page-dashboard .grid.kpis')?.querySelectorAll('.kpi-label') || [];
    if (dashboardLabels[0]) dashboardLabels[0].textContent = 'Competitor URLs tracked';
    if (dashboardLabels[1]) dashboardLabels[1].textContent = 'Competitor prices observed';
    if (dashboardLabels[2]) dashboardLabels[2].textContent = 'Supplier price movements';
    if (dashboardLabels[3]) dashboardLabels[3].textContent = 'Unread alerts';
    const kpiNotes = $('#page-dashboard .grid.kpis')?.querySelectorAll('.kpi-note') || [];
    if (kpiNotes[0]) kpiNotes[0].textContent = 'Saved workspace monitors';
    if (kpiNotes[1]) kpiNotes[1].textContent = 'Saved public-page observations';
    if (kpiNotes[2]) kpiNotes[2].textContent = qboConnected
      ? 'Comparable QuickBooks bill history'
      : 'Connect QuickBooks to load bill history';
    if (kpiNotes[3]) kpiNotes[3].textContent = 'Unread live alerts';

    const analyticsValues = $('#page-analytics .grid.kpis')?.querySelectorAll('.kpi-value') || [];
    if (analyticsValues.length >= 4) {
      analyticsValues[0].textContent = '—';
      analyticsValues[1].textContent = quickBooksData
        ? formatMoney(quickBooksData.kpis.expenses, quickBooksData.kpis.currency)
        : '—';
      analyticsValues[2].textContent = String((quickBooksData?.price_changes?.length || 0) + (connected ? alerts.filter(a => a.apiKind !== 'quickbooks_observation').length : 0));
      analyticsValues[3].textContent = 'Not recorded';
      const labels = $('#page-analytics .grid.kpis')?.querySelectorAll('.kpi-label') || [];
      const notes = $('#page-analytics .grid.kpis')?.querySelectorAll('.kpi-note') || [];
      if (labels[0]) labels[0].textContent = 'Verified savings';
      if (labels[1]) labels[1].textContent = 'Month expenses';
      if (labels[2]) labels[2].textContent = 'Recorded price changes';
      if (labels[3]) labels[3].textContent = 'Savings confirmed';
      if (notes[1]) notes[1].textContent = quickBooksData ? `QuickBooks Profit & Loss · ${quickBooksData.period.start} to ${quickBooksData.period.end}` : 'Connect QuickBooks to load real financial data';
      if (notes[0]) notes[0].textContent = 'No estimated values';
      if (notes[3]) notes[3].textContent = 'No confirmed outcomes recorded';
    }

    const dashboardCharts = $('#page-dashboard')?.querySelectorAll('.chart-card .chart-area') || [];
    dashboardCharts.forEach((chart, index) => {
      chart.innerHTML = `<div class="empty">${index === 0
        ? 'Price history will appear after competitor website scans record verified prices.'
        : 'Supplier price movements will appear when comparable live invoice records are available.'}</div>`;
    });
    const dashboardChartHeadings = $('#page-dashboard')?.querySelectorAll('.chart-card .card-head h2') || [];
    if (dashboardChartHeadings[0]) dashboardChartHeadings[0].textContent = 'Price position overview';
    if (dashboardChartHeadings[1]) dashboardChartHeadings[1].textContent = 'Competitor price history';
    const dashboardChartDescriptions = $('#page-dashboard')?.querySelectorAll('.chart-card .card-head p') || [];
    if (dashboardChartDescriptions[1]) dashboardChartDescriptions[1].textContent = 'Recorded website prices only.';
    const position = $('#page-dashboard .donut-row');
    if (position) {
      const cheaper = observed.filter(item => watchPosition(item) === 'lower').length;
      const similar = observed.filter(item => watchPosition(item) === 'same').length;
      const moreExpensive = observed.filter(item => watchPosition(item) === 'higher').length;
      position.innerHTML = `<div class="donut"><div class="donut-center">${observed.length}<small>Observed</small></div></div><div class="legend"><div>Competitor cheaper <b>${cheaper}</b></div><div>Similar <b>${similar}</b></div><div>You are cheaper <b>${moreExpensive}</b></div></div>`;
    }
    const supplierAlerts = $('#dashSupplierAlerts');
    if (supplierAlerts) {
      const movements = quickBooksData?.price_changes?.filter(change => Number(change.change_percent) > 0) || [];
      const backendAlerts = alerts.filter(alert => alert.apiKind !== 'quickbooks_observation' && alert.type === 'supplier');
      supplierAlerts.innerHTML = [...backendAlerts.map(alert => `<div class="mini-row"><div class="mini-info"><b>${esc(alert.title)}</b><small>${esc(alert.detail)}</small></div></div>`), ...movements.slice(0, 5).map(change => `<div class="mini-row"><div class="mini-info"><b>${esc(change.supplier)} · ${esc(change.item)}</b><small>${esc(change.evidence)}</small></div><div class="mini-value red">+${esc(change.change_percent)}%</div></div>`)].join('') || '<div class="empty">No verified supplier price increases were found in live records.</div>';
    }
    const savingRows = $('#dashSavings');
    if (savingRows) savingRows.innerHTML = '<div class="empty">No verified savings recorded. Estimates are intentionally disabled.</div>';

    const briefing = $('#page-dashboard .briefing');
    if (briefing) {
      briefing.innerHTML = `<h2>Live data status</h2><p>${connected ? `${competitors.length} monitored competitor(s), ${invoices.length} supplier bill/invoice record(s), and ${alerts.length} alert(s) loaded from the backend.` : 'No backend data is available.'} ${qboConnected ? `QuickBooks ${quickBooksData.environment} report period: ${quickBooksData.period.start}–${quickBooksData.period.end}.` : 'Connect QuickBooks to load financial reports, vendors, items, bills, and purchase orders.'}</p>`;
    }
    const settingsNote = $('#page-settings .notice');
    if (settingsNote) settingsNote.textContent = 'Live mode only. Individual accounts and roles protect this shared workspace; provider tokens remain server-side and encrypted.';
    const settingsTitle = $('#page-settings .pagehead p');
    if (settingsTitle) settingsTitle.textContent = 'Connect live business data sources and manage this shared company workspace.';
    const statusRows = $('#page-settings .card')?.querySelectorAll('.mini-row') || [];
    if (statusRows[0]) statusRows[0].querySelector('.tag').textContent = connected ? 'Live' : 'Unavailable';
    if (statusRows[1]) statusRows[1].querySelector('.tag').textContent = connected ? 'Live' : 'Unavailable';
    if (statusRows[2]) {
      statusRows[2].querySelector('b').textContent = 'QuickBooks Online';
      statusRows[2].querySelector('small').textContent = qboConnected ? `Connected in ${quickBooksData.environment} mode · read-only API calls.` : 'Not connected. Configure OAuth in Render, then connect a company.';
      statusRows[2].querySelector('.tag').textContent = qboConnected ? 'Live' : 'Not connected';
    }
    renderSupplierRows();
    renderProductRows();
    renderAnalyticsRows();
    renderFinancialSummary();
    renderConnectedOverview();
    renderPurchaseOrders();
    const productNote = $('#page-products .card-head p');
    if (productNote) productNote.textContent = qboConnected ? 'Read-only active products and services from QuickBooks Online.' : 'Connect QuickBooks to load live products and services.';
  }

  originalRenderAll = renderAll;
  renderAll = function () {
    originalRenderAll();
    renderLiveSurface();
  };

  function ensureQuickBooksControls() {
    const card = $('#page-settings .card');
    if (!card || $('#pwQuickBooksControls')) return;
    card.insertAdjacentHTML('beforeend', `
      <hr style="border:0;border-top:1px solid var(--line);margin:22px 0">
      <section id="pwQuickBooksControls">
        <h3>QuickBooks Online</h3>
        <p id="pwQuickBooksStatus" style="font-size:12px;color:var(--muted)">Checking connection…</p>
        <button class="btn primary" id="pwQuickBooksConnect">Connect QuickBooks</button>
        <button class="btn" id="pwQuickBooksDisconnect" hidden>Disconnect</button>
        <p style="font-size:11px;color:var(--muted)">COMPSUO reads financial reports, vendors, items, bills, and purchase orders. It does not write to QuickBooks.</p>
      </section>
    `);
    $('#pwQuickBooksConnect').onclick = async () => {
      try {
        const result = await pwApi('/api/integrations/quickbooks/connect');
        location.assign(result.authorization_url);
      } catch (error) {
        toast(`QuickBooks connection could not start: ${error.message}`);
      }
    };
    $('#pwQuickBooksDisconnect').onclick = async () => {
      if (!confirm('Disconnect the QuickBooks company?')) return;
      try {
        await pwApi('/api/integrations/quickbooks/connection', { method: 'DELETE' });
        await pwLoadLiveData();
      } catch (error) {
        toast(`QuickBooks disconnect failed: ${error.message}`);
      }
    };
  }

  function updateQuickBooksControls() {
    ensureQuickBooksControls();
    const status = $('#pwQuickBooksStatus');
    const connect = $('#pwQuickBooksConnect');
    const disconnect = $('#pwQuickBooksDisconnect');
    if (!status || !connect || !disconnect) return;
    status.textContent = quickBooksStatus?.connected
      ? `Connected to company ${quickBooksStatus.company_id} · ${quickBooksStatus.environment}`
      : quickBooksStatus?.configured
        ? `Not connected · OAuth configured for ${quickBooksStatus.environment}`
        : 'OAuth client credentials are not configured on the backend.';
    connect.hidden = Boolean(quickBooksStatus?.connected);
    disconnect.hidden = !quickBooksStatus?.connected;
  }

  function ensureGoogleMapsControls() {
    const card = $('#page-settings .card');
    if (!card || $('#pwGoogleMapsControls')) return;
    const section = document.createElement('section');
    section.id = 'pwGoogleMapsControls';
    section.style.cssText = 'margin-top:20px;padding-top:16px;border-top:1px solid var(--line)';
    section.innerHTML = `
      <h3>Google Maps price levels</h3>
      <p id="pwGoogleMapsStatus" style="font-size:12px;color:var(--muted)">Checking provider configuration…</p>
      <p style="font-size:11px;color:var(--muted)">Google Maps provides an approximate business-level price category, not exact product prices. Exact product prices are scanned from the public website URL you monitor.</p>
    `;
    card.append(section);
  }

  function updateGoogleMapsControls() {
    ensureGoogleMapsControls();
    const status = $('#pwGoogleMapsStatus');
    if (!status) return;
    status.textContent = providerHealth?.google_places_configured
      ? 'Google Places is configured. Saved place details and website prices refresh every 15 minutes.'
      : 'Google Places is not configured. Add GOOGLE_MAPS_API_KEY to the backend environment, enable Places API (New), and restart the API.';
  }

  const oldRender = renderAll;
  renderAll = function () {
    oldRender();
    updateQuickBooksControls();
    updateGoogleMapsControls();
  };

  originalEditNegotiation = editNegotiation;
  editNegotiation = function (id) {
    originalEditNegotiation(id);
    const saveButton = $('#pwSaveNegotiation');
    if (!saveButton) return;
    saveButton.onclick = () => {
      const existing = negotiations.find(item => item.id === id) || {};
      const draft = {
        ...existing,
        id: existing.id || `local-${Date.now()}`,
        supplier: $('#negSupplier').value.trim(),
        topic: $('#negTopic').value.trim(),
        body: $('#negBody').value,
        status: existing.status || 'Draft',
        benefit: existing.benefit || 0,
      };
      negotiations = [...negotiations.filter(item => item.id !== existing.id), draft];
      localStorage.setItem('compsuoNegotiations', JSON.stringify(negotiations));
      closeModal();
      renderAll();
      toast('Negotiation draft saved in this browser only.');
    };
  };

  originalReadAlert = readAlert;
  readAlert = async function (id) {
    if (String(id).startsWith('qbo-observation-')) {
      toast('Price observation is read-only and sourced from QuickBooks bill history.');
      return;
    }
    if (!PW_LIVE) {
      toast('Connect to the live backend to update alert status.');
      return;
    }
    return originalReadAlert(id);
  };

  reviewCompetitor = function (id) {
    if (!PW_LIVE) return toast('Connect to the live backend before scanning a competitor.');
    const scanButton = document.querySelector(`[data-scan-competitor="${id}"]`);
    if (scanButton) return scanButton.click();
    return toast('Open the competitor list to scan this website.');
  };
  const competitorIndustries = [
    'All business sectors',
    'General business',
    'Small business',
    'Large enterprise',
    'Enterprise',
    'Retail / FMCG',
    'Pharmacy',
    'Small shops',
    'Food / bakery',
    'Professional services',
    'Distribution / wholesale',
    'Manufacturers / manufacturing',
    'Hospitals',
  ];
  const competitorIndustryOptions = selected => competitorIndustries
    .map(industry => `<option value="${esc(industry)}" ${industry === selected ? 'selected' : ''}>${esc(industry)}</option>`)
    .join('');
  addCompetitor = function () {
    if (!PW_LIVE) return toast('Connect to the live backend before adding a competitor.');
    openModal('Add monitored competitor', `
      <form id="pwAddCompetitorForm" class="form-grid">
        <div class="field" style="grid-column:1/-1">
          <label for="pwPlaceQuery">Find a business in Google Maps</label>
          <div style="display:flex;gap:8px">
            <input id="pwPlaceQuery" placeholder="Business name and location" maxlength="250">
            <button class="btn" type="button" id="pwPlaceSearch">Search</button>
          </div>
          <p id="pwMapsSearchMessage" role="status" style="font-size:11px;color:var(--muted)"></p>
          <div id="pwPlaceResults" class="mini-list"></div>
        </div>
        <div class="field"><label for="pwCompetitorName">Competitor name</label><input id="pwCompetitorName" required maxlength="200"></div>
        <div class="field"><label for="pwProductName">Product or service</label><input id="pwProductName" required maxlength="300" placeholder="Exact product or service"></div>
        <div class="field"><label for="pwCompetitorIndustry">Business sector</label><select id="pwCompetitorIndustry" required>${competitorIndustryOptions('General business')}</select></div>
        <div class="field" style="grid-column:1/-1"><label for="pwCompetitorUrl">Public page with the exact price</label><input id="pwCompetitorUrl" type="url" required placeholder="https://example.com/product"></div>
        <div class="field"><label for="pwTargetPrice">Your reference price</label><input id="pwTargetPrice" type="number" min="0" step="any" required></div>
        <div class="field"><label for="pwCurrency">Currency code</label><input id="pwCurrency" value="USD" maxlength="8" required></div>
      </form>
      <p style="font-size:11px;color:var(--muted)">Works across business sizes and sectors. Google Maps price levels are approximate business-level estimates; exact item prices come only from the supplied public price page.</p>
    `, `
      <button class="btn" type="button" onclick="closeModal()">Cancel</button>
      <button class="btn primary" type="button" id="pwSaveCompetitor">Add competitor</button>
    `);
    const form = $('#pwAddCompetitorForm');
    const resultContainer = $('#pwPlaceResults');
    $('#pwPlaceSearch').addEventListener('click', async () => {
      const query = $('#pwPlaceQuery').value.trim();
      const message = $('#pwMapsSearchMessage');
      if (query.length < 2) {
        message.textContent = 'Enter a business name and location.';
        return;
      }
      form.dataset.googlePlaceId = '';
      message.textContent = 'Searching Google Maps…';
      resultContainer.innerHTML = '';
      try {
        const response = await pwApi('/api/places/search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query }),
        });
        const places = response.places || [];
        message.textContent = places.length
          ? 'Choose a business. Maps price levels are estimates, not product prices.'
          : 'No matching places were found.';
        resultContainer.innerHTML = places.map((place, index) => {
          const name = place.displayName?.text || 'Unnamed place';
          const level = mapsPriceLevelLabel(place.priceLevel) || 'Not provided';
          return `
            <button class="mini-row" type="button" data-place-index="${index}" style="width:100%;border:0;background:#fff;text-align:left">
              <span class="mini-info"><b>${esc(name)}</b><small>${esc(place.formattedAddress || '')} · Maps price level: ${esc(level)} (estimate)</small></span>
            </button>`;
        }).join('');
        resultContainer.querySelectorAll('[data-place-index]').forEach(button => {
          button.addEventListener('click', () => {
            const place = places[Number(button.getAttribute('data-place-index'))];
            form.dataset.googlePlaceId = place.id;
            $('#pwCompetitorName').value = place.displayName?.text || '';
            if (place.websiteUri) $('#pwCompetitorUrl').value = place.websiteUri;
            message.textContent = place.websiteUri
              ? `Selected ${place.displayName?.text || 'place'}. Use a specific product or service URL for exact price scans.`
              : 'Selected place has no website. Enter a public product or service price page manually.';
          });
        });
      } catch (error) {
        message.textContent = `Google Maps search failed: ${error.message}`;
      }
    });
    $('#pwSaveCompetitor').addEventListener('click', saveNewCompetitor);
  };
  const previousUploadInvoice = uploadInvoice;
  uploadInvoice = function () {
    if (!PW_LIVE) return toast('Connect to the live backend before uploading an invoice.');
    return previousUploadInvoice();
  };
  saveNewCompetitor = async function () {
    if (!PW_LIVE) return toast('Connect to the live backend before saving a competitor.');
    const name = $('#pwCompetitorName')?.value.trim();
    const product = $('#pwProductName')?.value.trim();
    const url = $('#pwCompetitorUrl')?.value.trim();
    const price = Number($('#pwTargetPrice')?.value);
    const currency = $('#pwCurrency')?.value.trim().toUpperCase();
    const industry = $('#pwCompetitorIndustry')?.value;
    if (!name || !product || !url || !Number.isFinite(price) || price < 0 || !currency) {
      toast('Enter a competitor, product or service, public price page, reference price, and currency.');
      return;
    }
    try {
      new URL(url);
    } catch {
      toast('Enter a valid public website URL.');
      return;
    }
    const form = $('#pwAddCompetitorForm');
    const selectedPlaceId = form?.dataset.googlePlaceId || null;
    const saveButton = $('#pwSaveCompetitor');
    saveButton.disabled = true;
    try {
      await pwApi('/api/competitors', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          product_or_service: product,
          industry,
          url,
          target_price: price,
          currency,
          google_place_id: selectedPlaceId,
        }),
      });
      closeModal();
      await pwLoadLiveData();
      toast('Competitor added. Run a website scan or wait for the next automatic refresh.');
    } catch (error) {
      toast(`Could not add competitor: ${error.message}`);
    } finally {
      saveButton.disabled = false;
    }
  };

  function installCsvExport() {
    const button = $('#exportReport');
    if (!button) return;
    button.onclick = () => {
      if (!quickBooksData) {
        toast('Connect QuickBooks to export live financial reports.');
        return;
      }
      const rows = [
        ['Metric', 'Value', 'Currency', 'Period'],
        ['Income', quickBooksData.kpis.income ?? '', quickBooksData.kpis.currency, `${quickBooksData.period.start} to ${quickBooksData.period.end}`],
        ['Expenses', quickBooksData.kpis.expenses ?? '', quickBooksData.kpis.currency, `${quickBooksData.period.start} to ${quickBooksData.period.end}`],
        ['Net income', quickBooksData.kpis.net_income ?? '', quickBooksData.kpis.currency, `${quickBooksData.period.start} to ${quickBooksData.period.end}`],
        ['Verified savings', '', quickBooksData.kpis.currency, 'No verified savings recorded'],
      ];
      const csv = rows.map(row => row.map(value => `"${String(value).replace(/"/g, '""')}"`).join(',')).join('\r\n');
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `compsuo-${quickBooksData.period.end}.csv`;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    };
  }

  $('#pwAuthForm').addEventListener('submit', signIn);
  $('#pwAuthSwitch').addEventListener('click', () => setAuthMode(authMode === 'login' ? 'register' : 'login'));
  const signOutButton = document.createElement('button');
  signOutButton.className = 'btn';
  signOutButton.type = 'button';
  signOutButton.textContent = 'Sign out';
  signOutButton.addEventListener('click', async () => {
    try {
      await pwApi('/api/auth/logout', { method: 'POST' });
      currentUser = null;
      setEmptyWorkspace();
      PW_LIVE = false;
      showGate('You have signed out.');
      renderAll();
    } catch (error) {
      toast(`Could not sign out: ${error.message}`);
    }
  });
  $('.top-right')?.append(signOutButton);
  $('#saveSettings').onclick = async () => {
    const name = $('#settingBusiness').value.trim();
    const base = pwSecureApiBase($('#settingApiBase').value);
    if (!base) return toast('Enter a backend API URL.');
    if (name) $('#businessSelect').options[0].text = name;
    PW_API_BASE = base;
    localStorage.setItem('compsuoApiBase', base);
    $('#settingApiBase').value = base;
    await boot();
  };
  $('#dateButton').onclick = () => toast(quickBooksData
    ? `Live QuickBooks and backend data loaded for ${quickBooksData.period.start} to ${quickBooksData.period.end}.`
    : 'Dashboard is showing only live backend records; connect QuickBooks for financial reports.');
  installCsvExport();

  async function boot() {
    $('#settingApiBase').value = PW_API_BASE;
    try {
      const session = await pwApi('/api/auth/session');
      if (!session.authenticated) {
        currentUser = null;
        setEmptyWorkspace();
        PW_LIVE = false;
        showGate('Sign in with your account, or create one if you are new to this workspace.');
        renderAll();
        return;
      }
      currentUser = session.user;
      setIdentity();
      hideGate();
      await pwLoadLiveData();
      pwStatus('Live backend connected. Figures come from saved records and configured data providers; verify source documents before acting.', true);
      updateQuickBooksControls();
      renderAll();
      refreshLocalePreferences();
      await renderAdminPanel();
    } catch (error) {
      PW_LIVE = false;
      setEmptyWorkspace();
      setAuthMode('login');
      pwStatus(`Live backend unavailable: ${error.message}`, false);
      showGate(`Backend unavailable: ${error.message}. Check its deployment and API URL.`);
      renderAll();
    }
  }

  const query = new URLSearchParams(location.search);
  if (query.has('quickbooks')) {
    const result = query.get('quickbooks');
    if (result === 'connected') toast('QuickBooks connected. Loading live data…');
    else if (result === 'company_mismatch') toast('A different QuickBooks company is already connected. Disconnect it before switching companies.');
    else if (result === 'denied') toast('QuickBooks connection was cancelled.');
    history.replaceState(null, '', location.pathname);
  }

  setEmptyWorkspace();
  renderAll();
  boot();
  async function automaticRefresh() {
    if (!document.body.classList.contains('pw-authenticated') || clientRefreshInProgress) return;
    clientRefreshInProgress = true;
    try {
      await refreshBackendRecords();
      pwStatus(`Live records refreshed at ${new Date(lastClientRefreshAt).toLocaleTimeString()}.`, true);
    } catch (error) {
      pwStatus(`Automatic refresh failed: ${error.message}`, false);
    } finally {
      clientRefreshInProgress = false;
    }
  }
  setInterval(automaticRefresh, 15 * 60 * 1000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - lastClientRefreshAt >= 15 * 60 * 1000) {
      automaticRefresh();
    }
  });
  setInterval(() => {
    if (document.body.classList.contains('pw-authenticated')) refreshLocalePreferences();
  }, 6 * 60 * 60 * 1000);
})();
