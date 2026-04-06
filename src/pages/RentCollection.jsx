import { useState, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import PageHeader from '../components/PageHeader';
import { api, currentMonth, formatCurrency, genId, isTrue } from '../lib/api';

const MODES = ['Cash', 'GPay', 'Paytm', 'Other'];

// Given total paid so far + new amount, show how it splits across rent then electricity
function calcAllocation(paidSoFar, newAmount, rentAmount, unpaidElec) {
  const totalAfter = paidSoFar + newAmount;
  const rentCovered   = Math.min(totalAfter, rentAmount);
  const rentFromNew   = Math.max(0, rentCovered - paidSoFar);
  const excessForElec = Math.max(0, totalAfter - rentAmount);
  const elecCovered   = Math.min(excessForElec, unpaidElec);
  const elecFromNew   = Math.max(0, elecCovered - Math.max(0, paidSoFar - rentAmount));
  return { rentFromNew, elecFromNew };
}

export default function RentCollection() {
  const location = useLocation();
  const preselected = location.state?.tenantId || '';

  const [tenants, setTenants] = useState([]);
  const [units, setUnits] = useState([]);
  const [payments, setPayments] = useState([]);
  const [electricity, setElectricity] = useState([]);
  const [selectedId, setSelectedId] = useState(preselected);
  const [amount, setAmount] = useState('');
  const [mode, setMode] = useState('Cash');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState('');

  const month = currentMonth();

  useEffect(() => {
    Promise.all([
      api.getTenants(), api.getUnits(), api.getPayments(month), api.getElectricity()
    ]).then(([t, u, p, e]) => { setTenants(t); setUnits(u); setPayments(p); setElectricity(e); });
  }, []);

  const unitMap = Object.fromEntries(units.map(u => [u.unit_id, u]));

  const tenant = tenants.find(t => t.tenant_id === selectedId);
  const rentAmount = parseFloat(tenant?.rent_amount) || 0;

  const paidThisMonth = payments
    .filter(p => p.tenant_id === selectedId)
    .reduce((s, p) => s + (parseFloat(p.amount_paid) || 0), 0);

  const unpaidElec = electricity
    .filter(e => e.unit_id === tenant?.unit_id && !isTrue(e.is_paid))
    .reduce((s, e) => s + (parseFloat(e.bill_amount) || 0), 0);

  const totalDue = rentAmount + unpaidElec;
  const balance  = Math.max(0, totalDue - paidThisMonth);

  const newAmount = parseFloat(amount) || 0;
  const allocation = tenant && newAmount > 0
    ? calcAllocation(paidThisMonth, newAmount, rentAmount, unpaidElec)
    : null;

  async function handleSave() {
    if (!tenant || !amount) return;
    setSaving(true);
    setError('');
    try {
      const amtNum = parseFloat(amount);
      await api.recordPayment({
        payment_id: genId('pay'),
        tenant_id: tenant.tenant_id,
        unit_label: unitMap[tenant.unit_id]?.label || '',
        tenant_name: tenant.name,
        payment_date: new Date().toISOString().slice(0, 10),
        amount_paid: amtNum,
        total_due: totalDue,
        balance: Math.max(0, balance - amtNum),
        payment_mode: mode,
        is_partial: amtNum < balance ? 'TRUE' : 'FALSE',
        notes,
      });
      // Refresh payments and electricity to reflect updated state
      const [newP, newE] = await Promise.all([api.getPayments(month), api.getElectricity()]);
      setPayments(newP);
      setElectricity(newE);
      setSuccess(true);
      setAmount('');
      setNotes('');
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="page">
      <PageHeader title="Record Payment" />

      <div className="form-card">
        <label className="field-label">Select Tenant</label>
        <select className="input" value={selectedId} onChange={e => { setSelectedId(e.target.value); setSuccess(false); setAmount(''); }}>
          <option value="">-- Choose tenant --</option>
          {tenants.map(t => (
            <option key={t.tenant_id} value={t.tenant_id}>
              {t.name} ({unitMap[t.unit_id]?.label || t.unit_id})
            </option>
          ))}
        </select>

        {tenant && (
          <>
            {/* ── Dues breakdown ── */}
            <div className="dues-box">
              <div className="sheet-row">
                <span>Rent</span>
                <span>{formatCurrency(rentAmount)}</span>
              </div>
              {unpaidElec > 0 && (
                <div className="sheet-row">
                  <span>Electricity</span>
                  <span>{formatCurrency(unpaidElec)}</span>
                </div>
              )}
              <div className="sheet-row bold">
                <span>Total due</span>
                <span>{formatCurrency(totalDue)}</span>
              </div>
              <div className="sheet-row" style={{ color: '#22c55e' }}>
                <span>Already paid</span>
                <span>{formatCurrency(paidThisMonth)}</span>
              </div>
              <div className="sheet-row bold" style={{ color: balance > 0 ? '#ef4444' : '#22c55e' }}>
                <span>Balance</span>
                <span>{balance > 0 ? formatCurrency(balance) : 'Cleared ✓'}</span>
              </div>
            </div>

            {success && <div className="success-banner">Payment recorded!</div>}

            {balance > 0 && (
              <>
                <label className="field-label">Amount Paying Now (₹)</label>
                <input
                  className="input"
                  type="number"
                  value={amount}
                  onChange={e => { setAmount(e.target.value); setSuccess(false); }}
                  placeholder={`Up to ${formatCurrency(balance)}`}
                />

                {/* ── Live allocation preview ── */}
                {allocation && (
                  <div className="allocation-box">
                    <div className="alloc-title">How this payment is applied</div>
                    <div className="sheet-row">
                      <span>→ Towards rent</span>
                      <span>{formatCurrency(allocation.rentFromNew)}</span>
                    </div>
                    {unpaidElec > 0 && (
                      <div className="sheet-row">
                        <span>→ Towards electricity</span>
                        <span>{formatCurrency(allocation.elecFromNew)}</span>
                      </div>
                    )}
                    {newAmount > balance && (
                      <p className="hint" style={{ color: '#f59e0b', marginTop: 4 }}>
                        Amount exceeds balance — only {formatCurrency(balance)} will be applied
                      </p>
                    )}
                  </div>
                )}

                <label className="field-label">Payment Mode</label>
                <div className="mode-pills">
                  {MODES.map(m => (
                    <button key={m} className={`pill${mode === m ? ' active' : ''}`} onClick={() => setMode(m)}>
                      {m}
                    </button>
                  ))}
                </div>

                <label className="field-label">Notes</label>
                <textarea className="input textarea" value={notes} onChange={e => setNotes(e.target.value)} rows={2} placeholder="Optional" />

                {error && <div className="error-banner">{error}</div>}

                <button className="btn btn-primary" style={{ marginTop: 12 }} onClick={handleSave} disabled={saving || !amount}>
                  {saving ? 'Saving…' : 'Save Payment'}
                </button>
              </>
            )}

            {balance <= 0 && !success && (
              <div className="success-banner">All dues cleared for this month! ✓</div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
