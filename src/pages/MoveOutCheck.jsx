import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import PageHeader from '../components/PageHeader';
import { api, formatCurrency, formatDate } from '../lib/api';

export default function MoveOutCheck() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [tenant, setTenant] = useState(null);
  const [dues, setDues] = useState(null);
  const [loading, setLoading] = useState(true);
  const [moving, setMoving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([api.getTenants(), api.getTenantDues(id)])
      .then(([tenants, d]) => {
        setTenant(tenants.find(t => t.tenant_id === id) || null);
        setDues(d);
      })
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  }, [id]);

  async function handleConfirmMoveOut() {
    setMoving(true);
    setError('');
    try {
      await api.updateTenant(id, {
        is_active: 'FALSE',
        move_out_date: new Date().toISOString().slice(0, 10),
      });
      navigate('/tenants');
    } catch (e) {
      setError(e.message);
    } finally {
      setMoving(false);
    }
  }

  if (loading) return <div className="loading">Checking dues…</div>;

  const cleared = dues?.cleared === true;

  return (
    <div className="page">
      <PageHeader title="Move-out Check" subtitle={tenant?.name || ''} />

      {error && <div className="error-banner">{error}</div>}

      {dues && (
        <>
          {/* ── Rent balance ── */}
          <div className="form-card">
            <h3 className="section-title">Rent Summary (All-time)</h3>
            <div className="sheet-row">
              <span>Rent/month</span>
              <span>{formatCurrency(dues.rentAmount)}</span>
            </div>
            <div className="sheet-row">
              <span>Months active</span>
              <span>{dues.monthsActive}</span>
            </div>
            <div className="sheet-row bold">
              <span>Total rent owed</span>
              <span>{formatCurrency(dues.totalRentOwed)}</span>
            </div>
            <div className="sheet-row" style={{ color: '#22c55e' }}>
              <span>Total paid</span>
              <span>{formatCurrency(dues.totalPaid)}</span>
            </div>
            <div className="sheet-row bold" style={{ color: dues.rentBalance > 0 ? '#ef4444' : '#22c55e' }}>
              <span>Rent balance</span>
              <span>{dues.rentBalance > 0 ? formatCurrency(dues.rentBalance) : 'Cleared ✓'}</span>
            </div>
          </div>

          {/* ── Unpaid electricity rows ── */}
          {dues.unpaidElecRows?.length > 0 && (
            <div className="form-card">
              <h3 className="section-title">Unpaid Electricity Bills</h3>
              {dues.unpaidElecRows.map(e => (
                <div key={e.reading_id} className="sheet-row">
                  <span>{formatDate(e.reading_date)}</span>
                  <span style={{ color: '#ef4444' }}>{formatCurrency(e.bill_amount)}</span>
                </div>
              ))}
              <div className="sheet-row bold" style={{ marginTop: 4, borderTop: '1px solid #e5e7eb', paddingTop: 8 }}>
                <span>Total electricity due</span>
                <span style={{ color: '#ef4444' }}>{formatCurrency(dues.totalElecDue)}</span>
              </div>
            </div>
          )}

          {/* ── Status card ── */}
          {cleared ? (
            <div className="form-card" style={{ borderColor: '#22c55e', borderWidth: 2, textAlign: 'center' }}>
              <div style={{ fontSize: 32, marginBottom: 8 }}>✓</div>
              <div style={{ fontWeight: 700, fontSize: 18, color: '#22c55e', marginBottom: 4 }}>All dues cleared</div>
              <p className="hint">You can proceed with move-out.</p>
              <button
                className="btn btn-danger full-width"
                style={{ marginTop: 16 }}
                onClick={handleConfirmMoveOut}
                disabled={moving}
              >
                {moving ? 'Processing…' : 'Confirm Move-out'}
              </button>
            </div>
          ) : (
            <div className="form-card" style={{ borderColor: '#ef4444', borderWidth: 2 }}>
              <h3 className="section-title" style={{ color: '#ef4444' }}>Clear dues before move-out</h3>
              <p className="hint" style={{ marginBottom: 12 }}>
                Outstanding balance of <strong>{formatCurrency(dues.totalBalance)}</strong> must be cleared first.
              </p>
              <button
                className="btn btn-primary full-width"
                onClick={() => navigate('/rent', { state: { tenantId: id } })}
              >
                Go to Rent Collection
              </button>
            </div>
          )}
        </>
      )}

      <div style={{ padding: '0 16px 16px' }}>
        <button className="btn btn-ghost full-width" onClick={() => navigate('/tenants')}>
          Back
        </button>
      </div>
    </div>
  );
}
