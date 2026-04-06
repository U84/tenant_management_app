import { useState, useEffect } from 'react';
import PageHeader from '../components/PageHeader';
import { api } from '../lib/api';


export default function Settings() {
  const [settings, setSettings] = useState({});
  const [form, setForm] = useState({});
  const [saving, setSaving] = useState({});
  const [seeding, setSeeding] = useState(false);
  const [seedingDemo, setSeedingDemo] = useState(false);
  const [fixingHeaders, setFixingHeaders] = useState(false);
  const [migratingElec, setMigratingElec] = useState(false);
  const [seedMsg, setSeedMsg] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    api.getSettings().then(s => { setSettings(s); setForm(s); });
  }, []);

  async function saveSetting(key) {
    setSaving(s => ({ ...s, [key]: true }));
    try {
      await api.updateSetting(key, form[key]);
      setSettings(s => ({ ...s, [key]: form[key] }));
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(s => ({ ...s, [key]: false }));
    }
  }

  async function handleMigrateElec() {
    setMigratingElec(true);
    setSeedMsg('');
    try {
      const res = await api.migrateElecDates();
      setSeedMsg(res.message || 'Done');
    } catch (e) {
      setSeedMsg('Error: ' + e.message);
    } finally {
      setMigratingElec(false);
    }
  }

  async function handleFixHeaders() {
    setFixingHeaders(true);
    setSeedMsg('');
    try {
      const res = await api.fixTabHeaders();
      setSeedMsg('Fixed: ' + res.fixed.join(' | '));
    } catch (e) {
      setSeedMsg('Error: ' + e.message);
    } finally {
      setFixingHeaders(false);
    }
  }

  async function handleSeed() {
    setSeeding(true);
    setSeedMsg('');
    try {
      const res = await api.seedUnits();
      setSeedMsg(res.skipped ? 'Units already set up.' : `Done — ${res.seeded} units created.`);
    } catch (e) {
      setSeedMsg('Error: ' + e.message);
    } finally {
      setSeeding(false);
    }
  }

  async function handleSeedDemo() {
    setSeedingDemo(true);
    setSeedMsg('');
    try {
      // Ensure all tab headers exist, then seed units
      await api.initTabs();
      await api.seedUnits();
      const res = await api.seedDemo();
      setSeedMsg(res.skipped ? 'Demo tenants already exist.' : `Done — ${res.tenants} demo tenants + payments added.`);
    } catch (e) {
      setSeedMsg('Error: ' + e.message);
    } finally {
      setSeedingDemo(false);
    }
  }

  const sheetUrl = `https://docs.google.com/spreadsheets/d/${import.meta.env.VITE_GOOGLE_SHEET_ID || ''}`;

  return (
    <div className="page">
      <PageHeader title="Settings" />

      {error && <div className="error-banner">{error}</div>}

      <div className="form-card">
        <h3 className="section-title">Electricity Rate</h3>
        <label className="field-label">Rate per unit (₹)</label>
        <div className="input-row">
          <input
            className="input"
            type="number"
            step="0.01"
            value={form.electricity_rate || ''}
            onChange={e => setForm(f => ({ ...f, electricity_rate: e.target.value }))}
          />
          <button
            className="btn btn-primary"
            onClick={() => saveSetting('electricity_rate')}
            disabled={saving.electricity_rate}
          >
            Save
          </button>
        </div>
      </div>

      <div className="form-card">
        <h3 className="section-title">Reminder Email</h3>
        <label className="field-label">Email address</label>
        <div className="input-row">
          <input
            className="input"
            type="email"
            value={form.reminder_email || ''}
            onChange={e => setForm(f => ({ ...f, reminder_email: e.target.value }))}
          />
          <button
            className="btn btn-primary"
            onClick={() => saveSetting('reminder_email')}
            disabled={saving.reminder_email}
          >
            Save
          </button>
        </div>
      </div>

      <div className="form-card">
        <h3 className="section-title">Building Names</h3>
        <label className="field-label">Building A Name</label>
        <div className="input-row">
          <input
            className="input"
            value={form.building_a_name || ''}
            onChange={e => setForm(f => ({ ...f, building_a_name: e.target.value }))}
          />
          <button className="btn btn-primary" onClick={() => saveSetting('building_a_name')} disabled={saving.building_a_name}>Save</button>
        </div>
        <label className="field-label" style={{ marginTop: '12px' }}>Building B Name</label>
        <div className="input-row">
          <input
            className="input"
            value={form.building_b_name || ''}
            onChange={e => setForm(f => ({ ...f, building_b_name: e.target.value }))}
          />
          <button className="btn btn-primary" onClick={() => saveSetting('building_b_name')} disabled={saving.building_b_name}>Save</button>
        </div>
      </div>

      <div className="form-card" style={{ borderColor: '#6366f1', borderWidth: 2 }}>
        <h3 className="section-title">⚡ Migrate Electricity Schema</h3>
        <p className="hint" style={{ marginBottom: '10px' }}>
          Upgrades the electricity tab from a single <code>reading_date</code> column to
          separate <code>reading_date_from</code> and <code>reading_date_to</code> columns.
          Run once after deploying this update.
        </p>
        <button className="btn btn-primary full-width" onClick={handleMigrateElec} disabled={migratingElec}>
          {migratingElec ? 'Migrating…' : 'Migrate Electricity Dates'}
        </button>
        {seedMsg && <p className="hint" style={{ marginTop: '10px' }}>{seedMsg}</p>}
      </div>

      <div className="form-card" style={{ borderColor: '#f59e0b', borderWidth: 2 }}>
        <h3 className="section-title">🔧 Fix Sheet Headers</h3>
        <p className="hint" style={{ marginBottom: '10px' }}>
          Run this if data exists in the sheet but isn't showing in the app.
          It adds missing header rows without deleting any data.
        </p>
        <button className="btn btn-primary full-width" onClick={handleFixHeaders} disabled={fixingHeaders}>
          {fixingHeaders ? 'Fixing…' : 'Fix All Tab Headers'}
        </button>
        {seedMsg && <p className="hint" style={{ marginTop: '10px', whiteSpace: 'pre-wrap' }}>{seedMsg}</p>}
      </div>

      <div className="form-card">
        <h3 className="section-title">Setup & Data</h3>
        <button className="btn btn-ghost full-width" onClick={() => window.open(sheetUrl, '_blank')}>
          View Google Sheet ↗
        </button>
        <div style={{ marginTop: '12px' }}>
          <button className="btn btn-ghost full-width" onClick={handleSeed} disabled={seeding || seedingDemo}>
            {seeding ? 'Setting up…' : 'Step 1 — Set up 32 units'}
          </button>
        </div>
        <div style={{ marginTop: '10px' }}>
          <button className="btn btn-primary full-width" onClick={handleSeedDemo} disabled={seeding || seedingDemo}>
            {seedingDemo ? 'Adding demo data…' : 'Step 2 — Add 3 demo tenants + payments'}
          </button>
        </div>
        <p className="hint" style={{ marginTop: '8px' }}>
          Step 2 automatically runs Step 1 first if needed.
        </p>
      </div>
    </div>
  );
}
