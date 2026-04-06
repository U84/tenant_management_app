import { useState, useEffect } from 'react';
import PageHeader from '../components/PageHeader';
import { api, currentMonth, formatCurrency, isTrue } from '../lib/api';

export default function Reports() {
  const [month, setMonth] = useState(currentMonth());
  const [tenants, setTenants] = useState([]);
  const [units, setUnits] = useState([]);
  const [payments, setPayments] = useState([]);
  const [electricity, setElectricity] = useState([]);
  const [settings, setSettings] = useState({});
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    api.getSettings().then(setSettings);
    api.getUnits().then(setUnits);
    api.getTenants().then(setTenants);
  }, []);

  useEffect(() => {
    setLoading(true);
    Promise.all([api.getPayments(month), api.getElectricity(month)])
      .then(([p, e]) => { setPayments(p); setElectricity(e); })
      .finally(() => setLoading(false));
  }, [month]);

  const unitMap = Object.fromEntries(units.map(u => [u.unit_id, u]));
  const tenantMap = Object.fromEntries(tenants.map(t => [t.tenant_id, t]));

  const totalRentCollected = payments.reduce((s, p) => s + (parseFloat(p.amount_paid) || 0), 0);

  const totalRentDue = tenants.reduce((s, t) => s + (parseFloat(t.rent_amount) || 0), 0);
  const totalOutstanding = totalRentDue - totalRentCollected;

  const totalElecBilled = electricity.reduce((s, e) => s + (parseFloat(e.bill_amount) || 0), 0);

  // Build per-unit summary first (needed for elec collected calc)
  const unitSummary = units.filter(u => isTrue(u.is_occupied)).map(u => {
    const tenant = tenants.find(t => t.unit_id === u.unit_id);
    if (!tenant) return null;
    const paid = payments
      .filter(p => p.tenant_id === tenant.tenant_id)
      .reduce((s, p) => s + (parseFloat(p.amount_paid) || 0), 0);
    const rentAmount = parseFloat(tenant.rent_amount) || 0;
    const elecBill = electricity
      .filter(e => e.unit_id === u.unit_id)
      .reduce((s, e) => s + (parseFloat(e.bill_amount) || 0), 0);
    const totalDue = rentAmount + elecBill;
    const balance = totalDue - paid;
    // How much of the payment went to electricity (rent gets priority)
    const elecCollected = elecBill > 0 ? Math.min(elecBill, Math.max(0, paid - rentAmount)) : 0;
    const status = paid <= 0 ? 'Due' : balance > 0 ? 'Partial' : 'Paid';
    return { unit: u, tenant, paid, rentAmount, elecBill, elecCollected, totalDue, balance, status };
  }).filter(Boolean);

  // Elec collected = sum of how much each unit's payments covered electricity
  // Uses payment-based calc as primary; falls back to is_paid flag
  const totalElecCollected = unitSummary.reduce((s, u) => s + u.elecCollected, 0);

  const sheetUrl = `https://docs.google.com/spreadsheets/d/${import.meta.env.VITE_GOOGLE_SHEET_ID || ''}`;

  return (
    <div className="page">
      <PageHeader title="Reports" />

      <div className="form-card">
        <label className="field-label">Month</label>
        <input
          className="input"
          type="month"
          value={month}
          onChange={e => setMonth(e.target.value)}
        />
      </div>

      {loading ? (
        <div className="loading">Loading…</div>
      ) : (
        <>
          <div className="summary-cards">
            <div className="summary-card green">
              <div className="sc-label">Rent Collected</div>
              <div className="sc-value">{formatCurrency(totalRentCollected)}</div>
            </div>
            <div className="summary-card red">
              <div className="sc-label">Outstanding</div>
              <div className="sc-value">{formatCurrency(Math.max(0, totalOutstanding))}</div>
            </div>
            <div className="summary-card amber">
              <div className="sc-label">Elec Billed</div>
              <div className="sc-value">{formatCurrency(totalElecBilled)}</div>
            </div>
            <div className="summary-card blue">
              <div className="sc-label">Elec Collected</div>
              <div className="sc-value">{formatCurrency(totalElecCollected)}</div>
            </div>
          </div>

          <div className="card-list">
            {unitSummary.map(({ unit, tenant, paid, rentAmount, elecBill, elecCollected, totalDue, balance, status }) => (
              <div key={unit.unit_id} className="report-card">
                <div className="tenant-card-header">
                  <span className="tenant-name">{tenant.name}</span>
                  <span className={`status-badge ${status.toLowerCase()}`}>{status}</span>
                </div>
                <div className="report-unit-label">{unit.label}</div>
                <div className="sheet-row"><span>Rent</span><span>{formatCurrency(rentAmount)}</span></div>
                {elecBill > 0 && (
                  <div className="sheet-row">
                    <span>Electricity</span>
                    <span>
                      {formatCurrency(elecBill)}
                      {elecCollected >= elecBill
                        ? <span style={{ color: '#22c55e', marginLeft: 6, fontSize: 13 }}>✓ paid</span>
                        : elecCollected > 0
                          ? <span style={{ color: '#f59e0b', marginLeft: 6, fontSize: 13 }}>{formatCurrency(elecCollected)} paid</span>
                          : <span style={{ color: '#ef4444', marginLeft: 6, fontSize: 13 }}>unpaid</span>}
                    </span>
                  </div>
                )}
                {elecBill > 0 && <div className="sheet-row bold"><span>Total due</span><span>{formatCurrency(totalDue)}</span></div>}
                <div className="sheet-row" style={{ color: '#22c55e' }}><span>Paid</span><span>{formatCurrency(paid)}</span></div>
                {balance > 0 && <div className="sheet-row bold"><span>Balance</span><span style={{ color: '#ef4444' }}>{formatCurrency(balance)}</span></div>}
              </div>
            ))}
            {unitSummary.length === 0 && <div className="empty">No data for this month.</div>}
          </div>

          <div className="form-card">
            <button
              className="btn btn-ghost full-width"
              onClick={() => window.open(sheetUrl, '_blank')}
            >
              Open Google Sheet ↗
            </button>
          </div>
        </>
      )}
    </div>
  );
}
