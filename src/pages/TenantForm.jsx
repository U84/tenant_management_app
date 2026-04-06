import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import PageHeader from '../components/PageHeader';
import { api, genId, isTrue } from '../lib/api';

const EMPTY = {
  name: '', phone: '', email: '',
  unit_id: '',
  rent_amount: '', num_occupants: '1', move_in_date: new Date().toISOString().slice(0, 10),
};

const DOC_TYPES = [
  { key: 'ID_Proof', label: 'ID Proof' },
  { key: 'Police_Verification', label: 'Police Verification' },
  { key: 'Rental_Agreement', label: 'Rental Agreement' },
  { key: 'Other', label: 'Other' },
];

export default function TenantForm() {
  const navigate = useNavigate();
  const [step, setStep] = useState(1);
  const [form, setForm] = useState(EMPTY);
  const [vacantUnits, setVacantUnits] = useState([]);
  const [allUnits, setAllUnits] = useState([]);
  const [seeding, setSeeding] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  // Step 5 state
  const [savedTenant, setSavedTenant] = useState(null); // { tenant_id, name, unit }
  const [uploads, setUploads] = useState({}); // { [docType]: { file, status, url, error } }
  const fileRefs = useRef({});

  function loadUnits() {
    api.getUnits().then(u => {
      setAllUnits(u);
      setVacantUnits(u.filter(u => !isTrue(u.is_occupied)));
    });
  }

  useEffect(() => { loadUnits(); }, []);

  async function handleSeed() {
    setSeeding(true);
    try {
      await api.seedUnits();
      loadUnits();
    } catch (e) {
      setError(e.message);
    } finally {
      setSeeding(false);
    }
  }

  function set(field) {
    return e => setForm(f => ({ ...f, [field]: e.target.value }));
  }

  function canNext() {
    if (step === 1) return form.name && form.phone;
    if (step === 2) return form.unit_id;
    if (step === 3) return form.rent_amount && form.move_in_date;
    return true;
  }

  async function submit() {
    setSaving(true);
    setError('');
    try {
      const tenantId = genId('t');
      const unit = vacantUnits.find(u => u.unit_id === form.unit_id) ||
                   allUnits.find(u => u.unit_id === form.unit_id);
      const tenant = {
        ...form,
        tenant_id: tenantId,
        id_proof_link: '',
        agreement_link: '',
        police_verification_link: '',
        other_docs_links: '',
        move_out_date: '',
        is_active: 'TRUE',
      };
      await api.createTenant(tenant);
      setSavedTenant({ tenant_id: tenantId, name: form.name, unit });
      setStep(5);
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleUpload(docType) {
    const entry = uploads[docType];
    if (!entry?.file || !savedTenant) return;
    setUploads(u => ({ ...u, [docType]: { ...u[docType], status: 'uploading' } }));
    try {
      const fd = new FormData();
      fd.append('file', entry.file);
      fd.append('tenantName', savedTenant.name);
      fd.append('building', savedTenant.unit?.building || '');
      fd.append('unitLabel', savedTenant.unit?.label || '');
      fd.append('year', new Date().getFullYear().toString());
      fd.append('docType', docType);
      const result = await api.uploadDocument(fd);
      setUploads(u => ({ ...u, [docType]: { ...u[docType], status: 'done', url: result.fileUrl } }));
    } catch (e) {
      setUploads(u => ({ ...u, [docType]: { ...u[docType], status: 'error', error: e.message } }));
    }
  }

  // Group vacant units by building then floor
  const grouped = vacantUnits.reduce((acc, u) => {
    const key = `Building ${u.building} — Floor ${u.floor}`;
    (acc[key] = acc[key] || []).push(u);
    return acc;
  }, {});

  const selectedUnit = vacantUnits.find(u => u.unit_id === form.unit_id);

  return (
    <div className="page">
      <PageHeader title="Add Tenant" subtitle={step < 5 ? `Step ${step} of 4` : 'Documents (optional)'} />

      <div className="stepper">
        {[1, 2, 3, 4, 5].map(n => (
          <div key={n} className={`step-dot${n === step ? ' active' : n < step ? ' done' : ''}`} />
        ))}
      </div>

      {error && <div className="error-banner">{error}</div>}

      <div className="form-card">
        {step === 1 && (
          <>
            <h2 className="form-step-title">Personal Details</h2>
            <label className="field-label">Full Name *</label>
            <input className="input" value={form.name} onChange={set('name')} placeholder="Enter name" />
            <label className="field-label">Phone *</label>
            <input className="input" type="tel" value={form.phone} onChange={set('phone')} placeholder="Mobile number" />
            <label className="field-label">Email</label>
            <input className="input" type="email" value={form.email} onChange={set('email')} placeholder="Optional" />
          </>
        )}

        {step === 2 && (
          <>
            <h2 className="form-step-title">Select Unit</h2>
            <label className="field-label">Vacant Unit *</label>
            <select className="input" value={form.unit_id} onChange={set('unit_id')}>
              <option value="">-- Select a unit --</option>
              {Object.entries(grouped).map(([group, unitList]) => (
                <optgroup key={group} label={group}>
                  {unitList.map(u => (
                    <option key={u.unit_id} value={u.unit_id}>{u.label}</option>
                  ))}
                </optgroup>
              ))}
            </select>
            {allUnits.length === 0 && (
              <div className="seed-prompt">
                <p>Units not set up yet.</p>
                <button className="btn btn-primary" onClick={handleSeed} disabled={seeding}>
                  {seeding ? 'Setting up…' : 'Set up 32 units now'}
                </button>
              </div>
            )}
            {allUnits.length > 0 && vacantUnits.length === 0 && (
              <p className="hint">All units are currently occupied.</p>
            )}
          </>
        )}

        {step === 3 && (
          <>
            <h2 className="form-step-title">Lease Details</h2>
            <label className="field-label">Monthly Rent (₹) *</label>
            <input className="input" type="number" value={form.rent_amount} onChange={set('rent_amount')} placeholder="e.g. 8000" />
            <label className="field-label">Number of Occupants *</label>
            <input className="input" type="number" min="1" value={form.num_occupants} onChange={set('num_occupants')} />
            <label className="field-label">Move-in Date *</label>
            <input className="input" type="date" value={form.move_in_date} onChange={set('move_in_date')} />
          </>
        )}

        {step === 4 && (
          <>
            <h2 className="form-step-title">Review & Confirm</h2>
            <div className="review-list">
              <div className="sheet-row"><span>Name</span><span>{form.name}</span></div>
              <div className="sheet-row"><span>Phone</span><span>{form.phone}</span></div>
              {form.email && <div className="sheet-row"><span>Email</span><span>{form.email}</span></div>}
              <div className="sheet-row"><span>Unit</span><span>{selectedUnit?.label}</span></div>
              <div className="sheet-row"><span>Rent</span><span>₹{form.rent_amount}/mo</span></div>
              <div className="sheet-row"><span>Occupants</span><span>{form.num_occupants}</span></div>
              <div className="sheet-row"><span>Move-in</span><span>{form.move_in_date}</span></div>
            </div>
          </>
        )}

        {step === 5 && savedTenant && (
          <>
            <h2 className="form-step-title">Upload Documents</h2>
            <p className="hint" style={{ marginBottom: 16 }}>
              Tenant saved! Upload documents now or skip — you can upload later from the tenant profile.
            </p>
            {DOC_TYPES.map(({ key, label }) => {
              const entry = uploads[key] || {};
              return (
                <div key={key} style={{ marginBottom: 14 }}>
                  <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 6 }}>{label}</div>
                  {entry.status === 'done' ? (
                    <div style={{ color: '#22c55e', fontSize: 13 }}>
                      ✓ Uploaded — <a href={entry.url} target="_blank" rel="noreferrer" style={{ color: '#3b82f6' }}>View ↗</a>
                    </div>
                  ) : (
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                      <input
                        ref={el => fileRefs.current[key] = el}
                        type="file"
                        style={{ flex: 1, fontSize: 13 }}
                        onChange={e => {
                          const file = e.target.files[0];
                          if (file) setUploads(u => ({ ...u, [key]: { file, status: 'ready' } }));
                        }}
                      />
                      <button
                        className="btn btn-primary"
                        style={{ flexShrink: 0, padding: '8px 12px', fontSize: 13 }}
                        disabled={!entry.file || entry.status === 'uploading'}
                        onClick={() => handleUpload(key)}
                      >
                        {entry.status === 'uploading' ? '…' : 'Upload'}
                      </button>
                    </div>
                  )}
                  {entry.status === 'error' && (
                    <div className="error-banner" style={{ marginTop: 4, padding: '4px 8px', fontSize: 12 }}>{entry.error}</div>
                  )}
                </div>
              );
            })}
          </>
        )}
      </div>

      <div className="form-actions">
        {step > 1 && step < 5 && (
          <button className="btn btn-ghost" onClick={() => setStep(s => s - 1)}>Back</button>
        )}
        {step < 4 ? (
          <button className="btn btn-primary" disabled={!canNext()} onClick={() => setStep(s => s + 1)}>
            Next
          </button>
        ) : step === 4 ? (
          <button className="btn btn-primary" onClick={submit} disabled={saving}>
            {saving ? 'Saving…' : 'Confirm & Save'}
          </button>
        ) : (
          <button className="btn btn-primary full-width" onClick={() => navigate('/tenants')}>
            Done — Go to Tenants
          </button>
        )}
      </div>
    </div>
  );
}
