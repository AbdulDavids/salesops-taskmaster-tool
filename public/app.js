const listEl = document.getElementById('request-list');
const countEl = document.getElementById('request-count');
const statusEl = document.getElementById('request-status');
const metricsEl = document.getElementById('metrics');
const lastUpdatedEl = document.getElementById('last-updated');

function renderPayload(payload, type) {
  const fields = [];

  if (payload.accountId) fields.push(`<strong>Account ID:</strong> ${payload.accountId}`);
  if (payload.newPlan) fields.push(`<strong>New Plan:</strong> ${payload.newPlan}`);
  if (payload.seatDelta !== undefined) fields.push(`<strong>Seat Delta:</strong> ${payload.seatDelta}`);
  if (payload.effectiveDate) fields.push(`<strong>Effective Date:</strong> ${payload.effectiveDate}`);
  if (payload.days) fields.push(`<strong>Days:</strong> ${payload.days}`);
  if (payload.featureCode) fields.push(`<strong>Feature Code:</strong> ${payload.featureCode}`);
  if (payload.expiresAt) fields.push(`<strong>Expires At:</strong> ${new Date(payload.expiresAt).toLocaleString()}`);
  if (payload.hubspotId) fields.push(`<strong>HubSpot ID:</strong> ${payload.hubspotId}`);
  if (payload.slackThreadUrl) fields.push(`<strong>Slack Thread:</strong> <a href="${payload.slackThreadUrl}" target="_blank" style="color: #667eea;">View</a>`);

  return fields.length ? `<div style="display: grid; gap: 0.5rem; margin-top: 0.5rem;">${fields.join('<br>')}</div>` : '';
}

function renderRow(item) {
  const li = document.createElement('li');
  const createdBy = item.createdBy ? `<span style="color: var(--color-text-tertiary);"> by ${item.createdBy}</span>` : '';

  li.innerHTML = `
    <article>
      <header>
        <strong>${item.id}</strong>
        <span class="tag">${item.type.replace(/_/g, ' ')}</span>
        <span class="tag status">${item.status}</span>
      </header>
      <p>Created: <time datetime="${item.createdAt}">${new Date(item.createdAt).toLocaleString()}</time>${createdBy}</p>
      ${renderPayload(item.payload || {}, item.type)}
    </article>
  `;
  return li;
}

function renderMetrics(items) {
  if (!items.length) {
    metricsEl.innerHTML = '<div class="empty-state"><p>No requests yet.</p></div>';
    return;
  }

  const byStatus = items.reduce((acc, item) => {
    acc[item.status] = (acc[item.status] || 0) + 1;
    return acc;
  }, {});
  const byType = items.reduce((acc, item) => {
    acc[item.type] = (acc[item.type] || 0) + 1;
    return acc;
  }, {});

  const statusMetrics = Object.entries(byStatus)
    .map(([status, value]) => `<div class="metric"><span>${status}</span><strong>${value}</strong></div>`)
    .join('');
  const typeMetrics = Object.entries(byType)
    .map(([type, value]) => `<div class="metric"><span>${type.replace('_', ' ')}</span><strong>${value}</strong></div>`)
    .join('');

  metricsEl.innerHTML = `
    <div class="metric-grid">
      <div class="metric"><span>Total Requests</span><strong>${items.length}</strong></div>
      ${statusMetrics}
      ${typeMetrics}
    </div>
  `;
}

async function loadRequests(showStatus = true) {
  if (showStatus) {
    statusEl.innerHTML = 'Loading… <span class="loading">⏳</span>';
  }

  try {
    const response = await fetch('/requests');

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`${response.status} ${response.statusText}: ${errorText}`);
    }

    const data = await response.json();
    const items = (data.data || []).slice().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    countEl.textContent = items.length;
    lastUpdatedEl.textContent = items.length ? new Date().toLocaleTimeString() : 'just now';
    renderMetrics(items);

    listEl.innerHTML = '';
    if (!items.length) {
      listEl.innerHTML = '<div class="empty-state"><p>No requests yet. Create one via the API or Claude.</p></div>';
      statusEl.textContent = 'SalesOps Bridge • Live data from GET /requests';
      return;
    }

    const fragment = document.createDocumentFragment();
    items.forEach((item) => fragment.appendChild(renderRow(item)));
    listEl.appendChild(fragment);
    statusEl.textContent = 'SalesOps Bridge • Live data from GET /requests';
  } catch (error) {
    console.error(error);
    statusEl.innerHTML = `<span style="color: #ef4444;">Failed to load requests: ${error.message}</span>`;
  }
}

loadRequests();
setInterval(() => loadRequests(false), 10000);
