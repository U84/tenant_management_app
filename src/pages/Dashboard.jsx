import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import UnitGrid, { getUnitStatus, getUnpaidElec, STATUS_COLORS } from '../components/UnitGrid';
import PageHeader from '../components/PageHeader';
import { api, currentMonth, formatCurrency } from '../lib/api';

export default function Dashboard() {
  const navigate = useNavigate();
  const [units, setUnits] = useState([]);
  const [tenants, setTenants] = useState([]);
  const [payments, setPayments] = useState([]);
  const [electricity, setElectricity] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [sheet, setSheet] = useState(null);

  const month = currentMonth();

  useEffect(() => {
    Promise.all([
      api.getUnits(),
      api.getTenants(),
      api.getPayments(month),
      api.getElectricity(month),
    ])
      .then(([u, t, p, e]) => { setUnits(u); setTenants(t); setPayments(p); setElectricity(e); })
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  const summary = units.reduce((acc, u) => {
    const status = getUnitStatus(u, tenants, payments, electricity);
    acc[status] = (acc[status] || 0) + 1;
    return acc;
  }, {});

  function handleUnitTap(unit, tenant, status) {
    if (status === 'vacant') return;
    const paid = payments
      .filter(p => p.tenant_id === tenant?.tenant_id)
      .reduce((s, p) => s + (parseFloat(p.amount_paid) || 0), 0);
    const unpaidElec = getUnpaidElec(unit, electricity);
    setSheet({ unit, tenant, status, paid, unpaidElec });
  }

  function closeSheet() { setSheet(null); }

  if (loading) return <div className="loading">Loading...</div>;

  return (
    <div className="page">
      <PageHeader title="Building Manager" subtitle={month} />

      {error && <div className="error-banner">{error}</div>}

      <div className="summary-bar">
        <div className="summary-chip" style={{ color: STATUS_COLORS.paid }}>
          <strong>{summary.paid || 0}</strong> Paid
        </div>
        <div className="summary-chip" style={{ color: STATUS_COLORS.partial }}>
          <strong>{summary.partial || 0}</strong> Partial
        </div>
        <div className="summary-chip" style={{ color: STATUS_COLORS.due }}>
          <strong>{summary.due || 0}</strong> Due
        </div>
        <div className="summary-chip" style={{ color: STATUS_COLORS.vacant }}>
          <strong>{summary.vacant || 0}</strong> Vacant
        </div>
      </div>

      {['A', 'B'].map(b => (
        <UnitGrid
          key={b}
          building={b}
          units={units}
          tenants={tenants}
          payments={payments}
          electricity={electricity}
          onUnitTap={handleUnitTap}
        />
      ))}

      {/* Bottom sheet */}
      {sheet && (() => {
        const rent = parseFloat(sheet.tenant?.rent_amount) || 0;
        const totalDue = rent + sheet.unpaidElec;
        const balance = totalDue - sheet.paid;
        return (
          <div className="sheet-overlay" onClick={closeSheet}>
            <div className="bottom-sheet" onClick={e => e.stopPropagation()}>
              <div className="sheet-handle" />
              <h3>{sheet.unit.label} — {sheet.tenant?.name}</h3>

              <div className="sheet-row">
                <span>Rent</span>
                <span>{formatCurrency(rent)}</span>
              </div>
              {sheet.unpaidElec > 0 && (
                <div className="sheet-row">
                  <span>Electricity bill</span>
                  <span>{formatCurrency(sheet.unpaidElec)}</span>
                </div>
              )}
              <div className="sheet-row bold">
                <span>Total due</span>
                <span>{formatCurrency(totalDue)}</span>
              </div>
              <div className="sheet-row" style={{ color: STATUS_COLORS.paid }}>
                <span>Paid this month</span>
                <span>{formatCurrency(sheet.paid)}</span>
              </div>
              <div className="sheet-row bold" style={{ color: balance > 0 ? STATUS_COLORS.due : STATUS_COLORS.paid }}>
                <span>Balance</span>
                <span>{formatCurrency(Math.max(0, balance))}</span>
              </div>

              <div className="sheet-actions">
                <button
                  className="btn btn-primary"
                  onClick={() => {
                    closeSheet();
                    navigate('/rent', { state: { tenantId: sheet.tenant?.tenant_id } });
                  }}
                >
                  Record Payment
                </button>
                <button className="btn btn-ghost" onClick={closeSheet}>Close</button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
