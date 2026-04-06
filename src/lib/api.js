const BASE = '/api';

async function request(path, options = {}) {
  const res = await fetch(`${BASE}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || res.statusText);
  }
  return res.json();
}

export const api = {
  getUnits: () => request('/units'),
  getTenants: () => request('/tenants'),
  getPayments: (month) => request(`/payments${month ? `?month=${month}` : ''}`),
  getElectricity: (month) => request(`/electricity${month ? `?month=${month}` : ''}`),
  getSettings: () => request('/settings'),

  createTenant: (data) => request('/tenants', { method: 'POST', body: JSON.stringify(data) }),
  recordPayment: (data) => request('/payments', { method: 'POST', body: JSON.stringify(data) }),
  saveElectricity: (rows) => request('/electricity', { method: 'POST', body: JSON.stringify(rows) }),
  updateTenant: (id, data) => request(`/tenants/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  getTenantDues: (id) => request(`/tenant-dues/${id}`),
  updateSetting: (key, value) => request(`/settings/${key}`, { method: 'PUT', body: JSON.stringify({ value }) }),
  initTabs: () => request('/init-tabs', { method: 'POST' }),
  fixTabHeaders: () => request('/fix-tab-headers', { method: 'POST' }),
  seedUnits: () => request('/seed-units', { method: 'POST' }),
  seedDemo: () => request('/seed-demo', { method: 'POST' }),
  migrateElecDates: () => request('/electricity/migrate-dates', { method: 'POST' }),
  getDocuments: (tenantId, params) =>
    request(`/drive/documents/${tenantId}?${new URLSearchParams(params)}`),
  uploadDocument: async (formData) => {
    const res = await fetch('/api/drive/upload', { method: 'POST', body: formData });
    if (!res.ok) { const e = await res.json().catch(() => ({ error: res.statusText })); throw new Error(e.error || res.statusText); }
    return res.json();
  },
};

export function currentMonth() {
  return new Date().toISOString().slice(0, 7);
}

export function formatCurrency(n) {
  const num = parseFloat(n) || 0;
  return `₹${num.toLocaleString('en-IN', { minimumFractionDigits: 0 })}`;
}

export function formatDate(d) {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('en-IN');
}

export function genId(prefix) {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

// Google Sheets returns booleans as true/false (not string 'TRUE'/'FALSE')
// when written with USER_ENTERED. This handles both.
export function isTrue(val) {
  return val === true || val === 'TRUE' || val === 'true';
}
