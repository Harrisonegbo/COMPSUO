(() => {
  const storageKey = 'compsuoProfitLossRecordsV1';
  const numericFields = ['revenue', 'cogs', 'fees', 'shipping', 'ads', 'payroll', 'rent', 'other', 'interest', 'tax'];
  let records = [];
  let storageError = '';

  const byId = id => document.getElementById(id);
  const escapeHtml = value => String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]);
  const entityKey = record => [
    record.entityType.toLowerCase(),
    record.entityName.trim().toLowerCase(),
    record.currency.toUpperCase(),
  ].join('|');
  const validRecord = record => record && typeof record === 'object'
    && typeof record.id === 'string'
    && typeof record.entityType === 'string' && record.entityType.trim().length > 0
    && typeof record.entityName === 'string' && record.entityName.trim().length > 0
    && /^\d{4}-(0[1-9]|1[0-2])$/.test(record.period)
    && /^[A-Z]{3}$/.test(record.currency)
    && numericFields.every(field => Number.isFinite(record[field]) && record[field] >= 0);

  function loadRecords() {
    try {
      const current = localStorage.getItem(storageKey);
      const legacy = current === null ? localStorage.getItem('profitwatchProfitLossRecordsV1') : null;
      const saved = JSON.parse(current ?? legacy ?? '[]');
      if (!Array.isArray(saved) || saved.some(record => !validRecord(record))) {
        if (legacy !== null && Array.isArray(saved) && saved.every(record => record && typeof record === 'object')) {
          const migrated = saved.map((record, index) => ({
            ...record,
            id: typeof record.id === 'string' ? record.id : `legacy-${index}-${Date.now().toString(36)}`,
            entityName: typeof record.entityName === 'string' ? record.entityName : String(record.company || ''),
            currency: String(record.currency || '').toUpperCase(),
          }));
          if (migrated.some(record => !validRecord(record))) throw new Error('Legacy P&L data has an unexpected format.');
          try {
            localStorage.setItem(storageKey, JSON.stringify(migrated));
          } catch (error) {
            storageError = `Could not migrate saved P&L data: ${error.message}`;
          }
          return migrated;
        }
        throw new Error('Saved P&L data has an unexpected format.');
      }
      return saved;
    } catch (error) {
      storageError = `Could not read saved P&L data: ${error.message}`;
      return [];
    }
  }

  function persistRecords(nextRecords) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(nextRecords));
      records = nextRecords;
      storageError = '';
      return true;
    } catch (error) {
      setStatus(`Could not save P&L data in this browser: ${error.message}`, true);
      return false;
    }
  }

  function calculate(record) {
    const gross = record.revenue - record.cogs;
    const operating = gross - record.fees - record.shipping - record.ads - record.payroll - record.rent - record.other;
    const net = operating - record.interest - record.tax;
    const totalCosts = record.cogs + record.fees + record.shipping + record.ads + record.payroll
      + record.rent + record.other + record.interest + record.tax;
    const variableCostRatio = record.revenue > 0
      ? (record.cogs + record.fees + record.shipping + record.ads) / record.revenue
      : 1;
    const fixedCosts = record.payroll + record.rent + record.other + record.interest;
    return {
      gross,
      operating,
      net,
      totalCosts,
      grossMargin: record.revenue > 0 ? gross / record.revenue * 100 : null,
      operatingMargin: record.revenue > 0 ? operating / record.revenue * 100 : null,
      netMargin: record.revenue > 0 ? net / record.revenue * 100 : null,
      costRatio: record.revenue > 0 ? totalCosts / record.revenue * 100 : null,
      breakEven: variableCostRatio < 1 ? fixedCosts / (1 - variableCostRatio) : null,
    };
  }

  function formatMoney(value, currency) {
    try {
      return new Intl.NumberFormat(undefined, {
        style: 'currency',
        currency,
        maximumFractionDigits: 2,
      }).format(value);
    } catch {
      return `${Number(value).toLocaleString(undefined, { maximumFractionDigits: 2 })} ${currency}`;
    }
  }

  function formatPeriod(period) {
    const [year, month] = period.split('-').map(Number);
    return new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short' }).format(new Date(year, month - 1, 1));
  }

  function setStatus(message, isError = false) {
    const status = byId('pwmStatus');
    status.textContent = message;
    status.classList.toggle('is-error', isError);
  }

  function ordered(rows) {
    return [...rows].sort((left, right) => left.period.localeCompare(right.period) || left.createdAt - right.createdAt);
  }

  function renderMetrics(record) {
    const target = byId('pwmMetrics');
    if (!record) {
      target.innerHTML = '<div class="empty pwm-empty">Your P&amp;L summary will appear after you save a reporting period.</div>';
      return;
    }
    const result = calculate(record);
    const marginText = value => value === null ? 'No sales recorded' : `${value.toFixed(1)}% margin`;
    const metrics = [
      ['Gross profit', result.gross, marginText(result.grossMargin)],
      ['Operating profit estimate', result.operating, marginText(result.operatingMargin)],
      ['Net profit estimate', result.net, marginText(result.netMargin)],
      ['Recorded cost ratio', result.costRatio, 'Share of recorded sales', true],
      ['Break-even revenue estimate', result.breakEven, result.breakEven === null ? 'Variable costs are at least 100% of sales' : 'Assumes recorded costs stay stable', true],
    ];
    target.innerHTML = metrics.map(([label, amount, note, isRatio]) => {
      const displayed = amount === null ? 'Not available' : isRatio && label === 'Recorded cost ratio'
        ? `${amount.toFixed(1)}%`
        : amount === null ? 'Not available' : formatMoney(amount, record.currency);
      const tone = typeof amount === 'number' && amount < 0 ? 'is-negative' : '';
      return `<article class="card pwm-metric"><small>${label}</small><strong class="${tone}">${displayed}</strong><span>${note}</span></article>`;
    }).join('');
  }

  function renderAssessment(record) {
    const assessment = byId('pwmAssessment');
    const breakEven = byId('pwmBreakEven');
    if (!record) {
      byId('pwmAssessmentContext').textContent = 'Add a record to see calculations.';
      assessment.textContent = 'No financial records have been added.';
      assessment.className = 'pwm-assessment';
      breakEven.textContent = '';
      return;
    }
    const result = calculate(record);
    byId('pwmAssessmentContext').textContent = `${record.entityName} · ${formatPeriod(record.period)} · ${record.currency}`;
    let heading;
    let summary;
    let actions;
    if (record.revenue <= 0) {
      heading = 'Revenue is not recorded';
      summary = 'Enter positive sales before interpreting profitability or break-even results.';
      actions = ['Confirm the reporting period and sales data', 'Review cost entries against source records'];
    } else if (result.net < 0) {
      heading = 'Net loss estimate';
      summary = 'Recorded expenses exceed net sales for this period. Review cost drivers before increasing spend.';
      actions = ['Identify the largest expense drivers', 'Review product and channel contribution', 'Set a short-term margin recovery target'];
    } else if (result.operating < 0) {
      heading = 'Operating loss estimate';
      summary = 'Core operating costs exceed gross profit before interest and tax.';
      actions = ['Review gross margin and product mix', 'Check fees, fulfilment, payroll, and overhead'];
    } else if (result.netMargin < 5) {
      heading = 'Thin net margin';
      summary = 'Recorded net profit is positive but the margin is below 5%. Small cost changes may materially affect it.';
      actions = ['Check supplier and fulfilment costs', 'Review discounting and payment fees'];
    } else if (result.netMargin < 15) {
      heading = 'Moderate net margin';
      summary = 'Recorded operations are profitable. Monitor cost changes and compare like-for-like periods.';
      actions = ['Track margins by product or channel', 'Review period-over-period cost movements'];
    } else {
      heading = 'Healthier net margin';
      summary = 'Recorded net margin is 15% or higher. Continue validating the inputs and monitor changes.';
      actions = ['Keep a consistent reporting basis', 'Review margins as costs and sales change'];
    }
    assessment.className = `pwm-assessment ${result.net < 0 ? 'is-negative' : 'is-positive'}`;
    assessment.innerHTML = `<b>${heading}</b><p>${summary}</p><ul>${actions.map(action => `<li>${action}</li>`).join('')}</ul>`;
    breakEven.textContent = result.breakEven === null
      ? 'Break-even revenue estimate is unavailable: recorded variable costs are at least equal to sales.'
      : `Estimated break-even revenue: ${formatMoney(result.breakEven, record.currency)}. This assumes the recorded variable-cost ratio and fixed costs remain stable.`;
  }

  function renderChart(record) {
    const target = byId('pwmChart');
    if (!record) {
      byId('pwmChartContext').textContent = 'Comparisons use one entity and currency only.';
      target.innerHTML = '<div class="empty">No records to chart.</div>';
      return;
    }
    const sameEntity = records.filter(candidate => entityKey(candidate) === entityKey(record));
    const rows = ordered(sameEntity).slice(-12);
    byId('pwmChartContext').textContent = `${record.entityName} · ${record.currency} · ${rows.length} period${rows.length === 1 ? '' : 's'}`;
    const width = 620;
    const height = 220;
    const left = 54;
    const right = 18;
    const top = 18;
    const bottom = 34;
    const plotted = rows.map(candidate => ({ record: candidate, result: calculate(candidate) }));
    const values = plotted.flatMap(item => [item.record.revenue, item.result.net]);
    const max = Math.max(1, ...values);
    const min = Math.min(0, ...values);
    const range = max - min || 1;
    const x = index => rows.length === 1 ? (left + width - right) / 2 : left + index * (width - left - right) / (rows.length - 1);
    const y = value => top + (max - value) / range * (height - top - bottom);
    const sales = plotted.map((item, index) => `${x(index)},${y(item.record.revenue)}`).join(' ');
    const profits = plotted.map((item, index) => `${x(index)},${y(item.result.net)}`).join(' ');
    const zeroY = y(0);
    const labels = plotted.map((item, index) => `<text x="${x(index)}" y="${height - 10}" text-anchor="middle">${escapeHtml(item.record.period.slice(2))}</text>`).join('');
    const points = (key, color) => plotted.map((item, index) => {
      const value = key === 'sales' ? item.record.revenue : item.result.net;
      return `<circle cx="${x(index)}" cy="${y(value)}" r="3.5" fill="${color}"><title>${escapeHtml(formatPeriod(item.record.period))}: ${escapeHtml(formatMoney(value, record.currency))}</title></circle>`;
    }).join('');
    target.innerHTML = `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Net sales and net profit estimates over time for ${escapeHtml(record.entityName)} in ${record.currency}"><line x1="${left}" y1="${zeroY}" x2="${width - right}" y2="${zeroY}" stroke="#dce4ee" stroke-dasharray="4 4"/><polyline points="${sales}" fill="none" stroke="#3478df" stroke-width="2.5"/><polyline points="${profits}" fill="none" stroke="#0c9f83" stroke-width="2.5"/>${points('sales', '#3478df')}${points('profit', '#0c9f83')}${labels}</svg>`;
  }

  function renderComparisons(record) {
    const context = byId('pwmComparisonContext');
    const target = byId('pwmComparisonRows');
    if (!record) {
      context.textContent = 'Add records for the same entity and currency to compare periods.';
      target.innerHTML = '<tr><td colspan="7" class="empty">No period comparisons yet.</td></tr>';
      return;
    }
    const rows = ordered(records.filter(candidate => entityKey(candidate) === entityKey(record))).reverse();
    context.textContent = `Only ${record.entityName} records in ${record.currency} are compared; other entities and currencies are kept separate.`;
    target.innerHTML = rows.map((candidate, index) => {
      const result = calculate(candidate);
      const previous = rows[index + 1];
      const previousNet = previous ? calculate(previous).net : null;
      const change = previousNet === null ? '—' : `${result.net - previousNet >= 0 ? '+' : ''}${formatMoney(result.net - previousNet, record.currency)}`;
      return `<tr><td>${escapeHtml(formatPeriod(candidate.period))}</td><td>${formatMoney(candidate.revenue, record.currency)}</td><td>${formatMoney(result.gross, record.currency)}</td><td>${formatMoney(result.operating, record.currency)}</td><td class="${result.net < 0 ? 'red' : 'green'}">${formatMoney(result.net, record.currency)}</td><td>${result.netMargin === null ? '—' : `${result.netMargin.toFixed(1)}%`}</td><td>${change}</td></tr>`;
    }).join('');
  }

  function renderRecords() {
    const latest = ordered(records).slice(-1)[0] || null;
    renderMetrics(latest);
    renderAssessment(latest);
    renderChart(latest);
    renderComparisons(latest);
    byId('pwmRecordCount').textContent = `${records.length} saved record${records.length === 1 ? '' : 's'} · browser-local`;
    const target = byId('pwmRecordRows');
    target.innerHTML = records.length ? ordered(records).reverse().map(record => {
      const result = calculate(record);
      const operatingCosts = record.fees + record.shipping + record.ads + record.payroll + record.rent + record.other;
      return `<tr><td><b>${escapeHtml(formatPeriod(record.period))}</b><small>${escapeHtml(record.entityName)} · ${escapeHtml(record.entityType)}</small></td><td>${formatMoney(record.revenue, record.currency)}</td><td>${formatMoney(record.cogs, record.currency)}</td><td>${formatMoney(operatingCosts, record.currency)}</td><td>${formatMoney(record.interest, record.currency)} / ${formatMoney(record.tax, record.currency)}</td><td class="${result.net < 0 ? 'red' : 'green'}">${formatMoney(result.net, record.currency)}</td><td><button class="btn small" type="button" data-pwm-delete="${escapeHtml(record.id)}" aria-label="Delete ${escapeHtml(formatPeriod(record.period))} record">Delete</button></td></tr>`;
    }).join('') : '<tr><td colspan="7" class="empty">No records yet. Enter your figures above to get started.</td></tr>';
    window.dispatchEvent(new CustomEvent('compsuo:pnl-summary', {
      detail: {
        count: records.length,
        latest: latest ? {
          entityName: latest.entityName,
          period: latest.period,
          currency: latest.currency,
          netProfit: calculate(latest).net,
        } : null,
        error: storageError,
      },
    }));
  }

  function csvCell(value) {
    let text = String(value ?? '');
    if (typeof value === 'string' && /^[\t\r ]*[=+\-@]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  }

  function download(name, content, type) {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  byId('pwmForm').addEventListener('submit', event => {
    event.preventDefault();
    if (storageError) {
      setStatus(storageError, true);
      return;
    }
    const record = {
      id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      entityType: byId('pwmEntityType').value,
      entityName: byId('pwmEntityName').value.trim(),
      period: byId('pwmPeriod').value,
      currency: byId('pwmCurrency').value.trim().toUpperCase(),
      createdAt: Date.now(),
    };
    numericFields.forEach(field => { record[field] = Number(byId(`pwm${field[0].toUpperCase()}${field.slice(1)}`).value || 0); });
    if (!validRecord(record)) {
      setStatus('Check the entity, reporting period, three-letter currency, and non-negative amounts.', true);
      return;
    }
    const duplicate = records.some(saved => entityKey(saved) === entityKey(record) && saved.period === record.period);
    if (duplicate) {
      setStatus('A record already exists for this entity, period, and currency. Delete it before replacing it.', true);
      return;
    }
    if (!persistRecords([...records, record])) return;
    event.currentTarget.reset();
    byId('pwmCurrency').value = 'USD';
    renderRecords();
    setStatus('P&L record saved in this browser.');
  });

  byId('pwmRecordRows').addEventListener('click', event => {
    const button = event.target.closest('[data-pwm-delete]');
    if (!button) return;
    const nextRecords = records.filter(record => record.id !== button.dataset.pwmDelete);
    if (nextRecords.length === records.length) return;
    if (persistRecords(nextRecords)) {
      renderRecords();
      setStatus('P&L record deleted.');
    }
  });

  byId('pwmExportCsv').addEventListener('click', () => {
    if (!records.length) {
      setStatus('Add a P&L record before exporting.', true);
      return;
    }
    const headers = ['Entity type', 'Entity name', 'Period', 'Currency', ...numericFields, 'Gross profit', 'Operating profit estimate', 'Net profit estimate', 'Gross margin %', 'Operating margin %', 'Net margin %', 'Recorded cost ratio %', 'Break-even revenue estimate'];
    const rows = ordered(records).map(record => {
      const result = calculate(record);
      return [record.entityType, record.entityName, record.period, record.currency, ...numericFields.map(field => record[field]), result.gross, result.operating, result.net, result.grossMargin, result.operatingMargin, result.netMargin, result.costRatio, result.breakEven];
    });
    download('compsuo-profit-loss.csv', `\uFEFF${[headers, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n')}`, 'text/csv;charset=utf-8');
  });

  byId('pwmExportJson').addEventListener('click', () => {
    if (!records.length) {
      setStatus('Add a P&L record before exporting a backup.', true);
      return;
    }
    download('compsuo-profit-loss-backup.json', JSON.stringify({ schemaVersion: 1, exportedAt: new Date().toISOString(), records }, null, 2), 'application/json');
  });

  byId('nav').addEventListener('click', event => {
    if (event.target.closest('[data-page="profitloss"]')) document.title = 'COMPSUO — Profit & Loss Monitor';
  });

  records = loadRecords();
  renderRecords();
  if (storageError) setStatus(storageError, true);
})();
