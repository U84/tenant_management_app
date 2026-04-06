import { useState, useEffect } from 'react';
import PageHeader from '../components/PageHeader';
import { api, formatCurrency, genId, isTrue } from '../lib/api';

function firstOfMonth() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

function daysBetween(from, to) {
  if (!from || !to) return null;
  const a = new Date(from), b = new Date(to);
  const diff = Math.round((b - a) / (1000 * 60 * 60 * 24));
  return diff >= 0 ? diff + 1 : null; // inclusive
}

export default function ElectricityEntry() {
  const [building, setBuilding] = useState('A');
  const [units, setUnits] = useState([]);
  const [tenants, setTenants] = useState([]);
  const [allElectricity, setAllElectricity] = useState([]);
  const [settings, setSettings] = useState({});
  const [readings, setReadings] = useState({});   // { [unitId]: string }
  const [rates, setRates] = useState({});          // { [unitId]: string } — per-unit override
  const [dateFrom, setDateFrom] = useState(firstOfMonth());
  const [dateTo, setDateTo] = useState(today());
  const [saving, setSaving] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([api.getUnits(), api.getTenants(), api.getElectricity(), api.getSettings()])
      .then(([u, t, e, s]) => { setUnits(u); setTenants(t); setAllElectricity(e); setSettings(s); });
  }, []);

  const globalRate = parseFloat(settings.electricity_rate) || 8.5;

  const buildingUnits = units
    .filter(u => u.building === building && isTrue(u.is_occupied))
    .sort((a, b) => {
      const af = parseInt(a.floor), bf = parseInt(b.floor);
      return af !== bf ? af - bf : parseInt(a.unit_no) - parseInt(b.unit_no);
    });

  const tenantMap = Object.fromEntries(tenants.map(t => [t.unit_id, t]));

  function getPrevReading(unitId) {
    const unitReadings = allElectricity
      .filter(e => e.unit_id === unitId)
      .sort((a, b) => {
        // Sort by reading_date_to (new schema) or reading_date (old schema)
        const da = new Date(a.reading_date_to || a.reading_date || 0);
        const db = new Date(b.reading_date_to || b.reading_date || 0);
        return db - da;
      });
    return parseFloat(unitReadings[0]?.curr_reading) || 0;
  }

  function getRate(unitId) {
    const override = parseFloat(rates[unitId]);
    return isNaN(override) ? globalRate : override;
  }

  function setReading(unitId, val) {
    setReadings(r => ({ ...r, [unitId]: val }));
    setSuccess(false);
  }

  function setRate(unitId, val) {
    setRates(r => ({ ...r, [unitId]: val }));
  }

  function calcBill(unitId) {
    const curr = parseFloat(readings[unitId]);
    const prev = getPrevReading(unitId);
    const rate = getRate(unitId);
    if (isNaN(curr)) return { prev, consumed: 0, bill: 0, invalid: false };
    const consumed = curr - prev;
    const invalid = consumed < 0; // curr reading below previous
    return { prev, consumed: Math.max(0, consumed), bill: Math.max(0, consumed) * rate, invalid };
  }

  const days = daysBetween(dateFrom, dateTo);

  async function handleSaveAll() {
    setSaving(true);
    setError('');
    try {
      const rows = buildingUnits
        .filter(u => readings[u.unit_id] !== '' && readings[u.unit_id] !== undefined)
        .map(u => {
          const { prev, consumed, bill, invalid } = calcBill(u.unit_id);
          if (invalid) throw new Error(`${u.label}: current reading (${readings[u.unit_id]}) is less than previous reading (${prev})`);
          return {
            reading_id: genId('elec'),
            unit_id: u.unit_id,
            unit_label: u.label,
            reading_date_from: dateFrom,
            reading_date_to: dateTo,
            prev_reading: prev,
            curr_reading: parseFloat(readings[u.unit_id]),
            units_consumed: consumed,
            rate_per_unit: getRate(u.unit_id),
            bill_amount: bill,
            is_paid: 'FALSE',
          };
        });

      if (rows.length === 0) {
        setError('No readings entered.');
        return;
      }

      await api.saveElectricity(rows);
      setSuccess(true);
      setReadings({});
      setRates({});
      // Refresh electricity data
      api.getElectricity().then(setAllElectricity);
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  const floors = [1, 2, 3, 4];

  return (
    <div className="page">
      <PageHeader title="Electricity Entry" subtitle={`Global rate: ₹${globalRate}/unit`} />

      <div className="building-toggle">
        {['A', 'B'].map(b => (
          <button
            key={b}
            className={`toggle-btn${building === b ? ' active' : ''}`}
            onClick={() => { setBuilding(b); setSuccess(false); }}
          >
            Building {b}
          </button>
        ))}
      </div>

      {/* ── Reading period ── */}
      <div className="form-card" style={{ marginBottom: 0 }}>
        <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 8, color: '#374151' }}>Reading Period</div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <div style={{ flex: 1 }}>
            <label className="field-label" style={{ fontSize: 12 }}>From</label>
            <input className="input" type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)} />
          </div>
          <div style={{ flex: 1 }}>
            <label className="field-label" style={{ fontSize: 12 }}>To</label>
            <input className="input" type="date" value={dateTo} onChange={e => setDateTo(e.target.value)} />
          </div>
        </div>
        {days !== null && (
          <p className="hint" style={{ marginTop: 6 }}>{days} day{days !== 1 ? 's' : ''} covered</p>
        )}
      </div>

      {success && <div className="success-banner">Readings saved successfully!</div>}
      {error && <div className="error-banner">{error}</div>}

      <div className="elec-list">
        {floors.map(floor => {
          const floorUnits = buildingUnits.filter(u => parseInt(u.floor) === floor);
          if (floorUnits.length === 0) return null;
          return (
            <div key={floor} className="elec-floor-group">
              <div className="floor-header">Floor {floor}</div>
              {floorUnits.map(u => {
                const tenant = tenantMap[u.unit_id];
                const prev = getPrevReading(u.unit_id);
                const { consumed, bill, invalid } = calcBill(u.unit_id);
                const hasReading = readings[u.unit_id] !== '' && readings[u.unit_id] !== undefined;
                const unitRate = rates[u.unit_id] !== undefined ? rates[u.unit_id] : '';
                return (
                  <div key={u.unit_id} className="elec-row" style={{ flexDirection: 'column', gap: 8 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                      <div className="elec-unit-info">
                        <span className="elec-unit-label">{u.label}</span>
                        <span className="elec-tenant-name">{tenant?.name || '—'}</span>
                        <span className="elec-prev">Prev: {prev}</span>
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                      <input
                        className="input elec-input"
                        type="number"
                        placeholder="Current reading"
                        value={readings[u.unit_id] || ''}
                        onChange={e => setReading(u.unit_id, e.target.value)}
                        style={{ flex: 2, borderColor: invalid ? '#ef4444' : undefined }}
                      />
                      <input
                        className="input elec-input"
                        type="number"
                        placeholder={`₹${globalRate}`}
                        value={unitRate}
                        onChange={e => setRate(u.unit_id, e.target.value)}
                        style={{ flex: 1 }}
                        title="Rate per unit (leave blank for global rate)"
                      />
                    </div>
                    {invalid && (
                      <div style={{ color: '#ef4444', fontSize: 12 }}>
                        Reading {readings[u.unit_id]} is less than previous {prev}
                      </div>
                    )}
                    {hasReading && !invalid && (
                      <div className="elec-calc">
                        {consumed} units × ₹{getRate(u.unit_id)} = {formatCurrency(bill)}
                        {days !== null && <span style={{ marginLeft: 6, color: '#9ca3af' }}>({days}d)</span>}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })}
        {buildingUnits.length === 0 && (
          <div className="empty">No occupied units in Building {building}. Add tenants first.</div>
        )}
      </div>

      <div className="sticky-bottom">
        <button className="btn btn-primary full-width" onClick={handleSaveAll} disabled={saving}>
          {saving ? 'Saving…' : 'Save All Readings'}
        </button>
      </div>
    </div>
  );
}
