import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import PageHeader from '../components/PageHeader';
import { api, formatDate, formatCurrency } from '../lib/api';

export default function Tenants() {
  const navigate = useNavigate();
  const [tenants, setTenants] = useState([]);
  const [units, setUnits] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(null);
  const [dues, setDues] = useState(null);
  const [duesLoading, setDuesLoading] = useState(false);
  const [docs, setDocs] = useState([]);
  const [docsLoading, setDocsLoading] = useState(false);

  useEffect(() => {
    Promise.all([api.getTenants(), api.getUnits()])
      .then(([t, u]) => { setTenants(t); setUnits(u); })
      .finally(() => setLoading(false));
  }, []);

  const unitMap = Object.fromEntries(units.map(u => [u.unit_id, u]));

  const filtered = tenants.filter(t =>
    t.name?.toLowerCase().includes(search.toLowerCase()) ||
    unitMap[t.unit_id]?.label?.toLowerCase().includes(search.toLowerCase())
  );

  function openSheet(tenant) {
    setSelected(tenant);
    setDues(null);
    setDocs([]);
    setDuesLoading(true);
    setDocsLoading(true);

    api.getTenantDues(tenant.tenant_id)
      .then(setDues)
      .catch(() => setDues(null))
      .finally(() => setDuesLoading(false));

    const unit = unitMap[tenant.unit_id];
    if (unit) {
      api.getDocuments(tenant.tenant_id, {
        building: unit.building,
        unitLabel: unit.label,
        tenantName: tenant.name,
        year: new Date().getFullYear().toString(),
      })
        .then(r => setDocs(r.files || []))
        .catch(() => setDocs([]))
        .finally(() => setDocsLoading(false));
    } else {
      setDocsLoading(false);
    }
  }

  function closeSheet() {
    setSelected(null);
    setDues(null);
    setDocs([]);
  }

  if (loading) return <div className="loading">Loading...</div>;

  return (
    <div className="page">
      <PageHeader title="Tenants" subtitle={`${tenants.length} active`} />
      <div className="search-bar">
        <input
          className="input"
          placeholder="Search by name or unit…"
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
      </div>
      <button className="btn btn-primary fab" onClick={() => navigate('/tenants/new')}>
        + Add Tenant
      </button>

      <div className="card-list">
        {filtered.map(t => {
          const unit = unitMap[t.unit_id];
          return (
            <div key={t.tenant_id} className="tenant-card" onClick={() => openSheet(t)}>
              <div className="tenant-card-header">
                <span className="tenant-name">{t.name}</span>
                <span className="unit-badge">{unit?.label || t.unit_id}</span>
              </div>
              <div className="tenant-card-meta">
                <span>{t.phone}</span>
                <span>{formatCurrency(t.rent_amount)}/mo</span>
                <span>Since {formatDate(t.move_in_date)}</span>
              </div>
            </div>
          );
        })}
        {filtered.length === 0 && <div className="empty">No tenants found.</div>}
      </div>

      {selected && (
        <div className="sheet-overlay" onClick={closeSheet}>
          <div className="bottom-sheet" onClick={e => e.stopPropagation()}>
            <div className="sheet-handle" />
            <h3>{selected.name}</h3>
            <div className="sheet-row"><span>Unit</span><span>{unitMap[selected.unit_id]?.label}</span></div>
            <div className="sheet-row"><span>Phone</span><span>{selected.phone}</span></div>
            <div className="sheet-row"><span>Email</span><span>{selected.email || '—'}</span></div>
            <div className="sheet-row"><span>Rent</span><span>{formatCurrency(selected.rent_amount)}</span></div>
            <div className="sheet-row"><span>Occupants</span><span>{selected.num_occupants}</span></div>
            <div className="sheet-row"><span>Move-in</span><span>{formatDate(selected.move_in_date)}</span></div>

            {/* ── Dues summary (current month) ── */}
            {duesLoading && <p className="hint" style={{ marginTop: 12 }}>Checking dues…</p>}
            {dues && (
              <div className="dues-box" style={{ marginTop: 12 }}>
                <div className="sheet-row">
                  <span>Rent this month</span>
                  <span>{formatCurrency(dues.rentAmount)}</span>
                </div>
                {dues.unpaidElec > 0 && (
                  <div className="sheet-row">
                    <span>Electricity due</span>
                    <span>{formatCurrency(dues.unpaidElec)}</span>
                  </div>
                )}
                <div className="sheet-row">
                  <span>Paid this month</span>
                  <span style={{ color: '#22c55e' }}>{formatCurrency(dues.totalPaidThisMonth)}</span>
                </div>
                <div className="sheet-row bold">
                  <span>Outstanding</span>
                  <span style={{ color: dues.balance <= 0 ? '#22c55e' : '#ef4444' }}>
                    {dues.balance <= 0 ? 'All cleared ✓' : formatCurrency(dues.balance)}
                  </span>
                </div>
              </div>
            )}

            {/* ── Documents ── */}
            <div style={{ marginTop: 16 }}>
              <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 6, color: '#374151' }}>Documents</div>
              {docsLoading && <p className="hint">Loading documents…</p>}
              {!docsLoading && docs.length === 0 && (
                <p className="hint">No documents uploaded yet.</p>
              )}
              {docs.map(f => (
                <div key={f.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 0', borderBottom: '1px solid #f3f4f6' }}>
                  <span style={{ fontSize: 13, color: '#374151', flex: 1, marginRight: 8, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.name}</span>
                  <a href={f.webViewLink} target="_blank" rel="noreferrer" style={{ fontSize: 13, color: '#3b82f6', flexShrink: 0 }}>View ↗</a>
                </div>
              ))}
            </div>

            <div className="sheet-actions">
              <button
                className="btn btn-danger"
                onClick={() => { closeSheet(); navigate(`/tenants/${selected.tenant_id}/move-out`); }}
              >
                Mark Move-out
              </button>
              <button className="btn btn-ghost" onClick={closeSheet}>Close</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
