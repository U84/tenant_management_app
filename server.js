import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { google } from 'googleapis';
import multer from 'multer';
import { Readable } from 'stream';

const upload = multer({ storage: multer.memoryStorage() });

dotenv.config();

const app = express();
app.use(cors());
app.use(express.json());

const PORT = 3001;

// ─── Google Sheets auth ───────────────────────────────────────────────────────
function getAuth() {
  const creds = JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_JSON);
  return new google.auth.GoogleAuth({
    credentials: creds,
    scopes: [
      'https://www.googleapis.com/auth/spreadsheets',
      'https://www.googleapis.com/auth/drive',
    ],
  });
}

function sheets() {
  return google.sheets({ version: 'v4', auth: getAuth() });
}

function drive() {
  return google.drive({ version: 'v3', auth: getAuth() });
}

// Root folder ID — either a Shared Drive ID or a plain Google Drive folder ID that
// the SA has been granted "Content Manager" / "Editor" access to.
// Files created inside it are owned by whoever owns the folder (not the SA),
// so there is no SA personal-storage-quota issue.
const DRIVE_ROOT_ID = process.env.DRIVE_SHARED_DRIVE_ID || null;

async function findOrCreateFolder(name, parentId = null) {
  // For root-level items, use DRIVE_ROOT_ID as the parent so the SA never writes
  // into its own Drive.
  const effectiveParent = parentId || DRIVE_ROOT_ID;
  const q = effectiveParent
    ? `mimeType='application/vnd.google-apps.folder' and name='${name}' and '${effectiveParent}' in parents and trashed=false`
    : `mimeType='application/vnd.google-apps.folder' and name='${name}' and trashed=false`;
  const res = await drive().files.list({
    q, fields: 'files(id)', spaces: 'drive',
    supportsAllDrives: true, includeItemsFromAllDrives: true,
  });
  if (res.data.files.length > 0) return res.data.files[0].id;
  const meta = { name, mimeType: 'application/vnd.google-apps.folder' };
  if (effectiveParent) meta.parents = [effectiveParent];
  const created = await drive().files.create({ requestBody: meta, fields: 'id', supportsAllDrives: true });
  return created.data.id;
}

async function findFolder(name, parentId = null) {
  const effectiveParent = parentId || DRIVE_ROOT_ID;
  const q = effectiveParent
    ? `mimeType='application/vnd.google-apps.folder' and name='${name}' and '${effectiveParent}' in parents and trashed=false`
    : `mimeType='application/vnd.google-apps.folder' and name='${name}' and trashed=false`;
  const res = await drive().files.list({
    q, fields: 'files(id)', spaces: 'drive',
    supportsAllDrives: true, includeItemsFromAllDrives: true,
  });
  return res.data.files[0]?.id || null;
}

const SHEET_ID = process.env.GOOGLE_SHEET_ID;

// Tab names
const TABS = {
  units: 'units',
  tenants: 'tenants',
  payments: 'payments',
  electricity: 'electricity',
  settings: 'settings',
};

// ─── Tab header definitions (single source of truth) ─────────────────────────
const TAB_HEADERS = {
  units:       ['unit_id','building','floor','unit_no','label','is_occupied','current_tenant_id'],
  tenants:     ['tenant_id','unit_id','name','phone','email','id_proof_link','agreement_link','num_occupants','rent_amount','move_in_date','move_out_date','is_active','police_verification_link','other_docs_links'],
  payments:    ['payment_id','tenant_id','unit_label','tenant_name','payment_date','amount_paid','total_due','balance','payment_mode','is_partial','notes'],
  electricity: ['reading_id','unit_id','unit_label','reading_date_from','reading_date_to','prev_reading','curr_reading','units_consumed','rate_per_unit','bill_amount','is_paid'],
  settings:    ['key','value'],
};

// ─── In-memory cache (60 s TTL) ───────────────────────────────────────────────
const CACHE_TTL = 60_000;
const _cache = new Map();

function cacheGet(key) {
  const entry = _cache.get(key);
  if (entry && Date.now() < entry.expiresAt) return entry.data;
  return null;
}
function cacheSet(key, data) {
  _cache.set(key, { data, expiresAt: Date.now() + CACHE_TTL });
}
function invalidate(...keys) {
  keys.forEach(k => _cache.delete(k));
}
async function getCached(key, fetchFn) {
  const hit = cacheGet(key);
  if (hit !== null) return hit;
  const data = await fetchFn();
  cacheSet(key, data);
  return data;
}

// Single batchGet for multiple tabs; only fetches tabs not already cached
async function batchGetTabs(tabNames) {
  const result = {};
  const toFetch = tabNames.filter(tab => {
    const hit = cacheGet(tab);
    if (hit !== null) { result[tab] = hit; return false; }
    return true;
  });
  if (toFetch.length > 0) {
    const res = await sheets().spreadsheets.values.batchGet({
      spreadsheetId: SHEET_ID,
      ranges: toFetch,
      valueRenderOption: 'FORMATTED_VALUE',
    });
    res.data.valueRanges.forEach((vr, i) => {
      const tab = toFetch[i];
      const [headers, ...rows] = vr.values || [[]];
      const data = !headers ? [] : rows.map(row => {
        const obj = {};
        headers.forEach((h, j) => (obj[h] = row[j] ?? ''));
        return obj;
      });
      cacheSet(tab, data);
      result[tab] = data;
    });
  }
  return result;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
async function getRows(tab) {
  const res = await sheets().spreadsheets.values.get({
    spreadsheetId: SHEET_ID,
    range: tab,
    valueRenderOption: 'FORMATTED_VALUE', // always returns strings, never booleans
  });
  const [headers, ...rows] = res.data.values || [[]];
  if (!headers) return [];
  return rows.map(row => {
    const obj = {};
    headers.forEach((h, i) => (obj[h] = row[i] ?? ''));
    return obj;
  });
}

// Ensures a tab's first row is the correct header.
// If data exists but no header, inserts the header row by rewriting the whole tab.
async function ensureHeaders(tab) {
  const r = await sheets().spreadsheets.values.get({
    spreadsheetId: SHEET_ID,
    range: tab,
    valueRenderOption: 'FORMATTED_VALUE',
  });
  const allRows = r.data.values || [];
  const expected = TAB_HEADERS[tab];
  if (!expected) return;

  if (allRows.length === 0) {
    // Empty — write header only
    await sheets().spreadsheets.values.update({
      spreadsheetId: SHEET_ID,
      range: `${tab}!A1`,
      valueInputOption: 'USER_ENTERED',
      requestBody: { values: [expected] },
    });
    return;
  }

  const firstCell = allRows[0][0];
  if (firstCell === expected[0]) return; // header already present

  // Data without header — prepend header row
  await sheets().spreadsheets.values.update({
    spreadsheetId: SHEET_ID,
    range: `${tab}!A1`,
    valueInputOption: 'USER_ENTERED',
    requestBody: { values: [expected, ...allRows] },
  });
}

async function appendRow(tab, rowObj) {
  // Use TAB_HEADERS as the authoritative column order (no extra API call)
  const headers = TAB_HEADERS[tab] || [];
  await sheets().spreadsheets.values.append({
    spreadsheetId: SHEET_ID,
    range: tab,
    valueInputOption: 'USER_ENTERED',
    requestBody: { values: [headers.map(h => rowObj[h] ?? '')] },
  });
}

async function updateRow(tab, rowIndex, rowObj) {
  // rowIndex is 1-based data row (not including header), so sheet row = rowIndex + 1
  const headers = TAB_HEADERS[tab] || [];
  await sheets().spreadsheets.values.update({
    spreadsheetId: SHEET_ID,
    range: `${tab}!A${rowIndex + 1}`,
    valueInputOption: 'USER_ENTERED',
    requestBody: { values: [headers.map(h => rowObj[h] ?? '')] },
  });
}

// ─── Routes ───────────────────────────────────────────────────────────────────

// GET /api/units
app.get('/api/units', async (req, res) => {
  try {
    res.json(await getCached(TABS.units, () => getRows(TABS.units)));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// GET /api/tenants
app.get('/api/tenants', async (req, res) => {
  try {
    const rows = await getCached(TABS.tenants, () => getRows(TABS.tenants));
    res.json(rows.filter(t => t.is_active === 'TRUE' || t.is_active === true || t.is_active === 'true'));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// GET /api/payments?month=YYYY-MM
app.get('/api/payments', async (req, res) => {
  try {
    const rows = await getCached(TABS.payments, () => getRows(TABS.payments));
    const month = req.query.month;
    const filtered = month
      ? rows.filter(p => p.payment_date && p.payment_date.startsWith(month))
      : rows;
    res.json(filtered);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// GET /api/electricity?month=YYYY-MM
app.get('/api/electricity', async (req, res) => {
  try {
    const rows = await getCached(TABS.electricity, () => getRows(TABS.electricity));
    // Normalize old rows that have reading_date but not reading_date_from/reading_date_to
    rows.forEach(r => {
      if (!r.reading_date_to && r.reading_date) {
        r.reading_date_from = r.reading_date;
        r.reading_date_to = r.reading_date;
      }
    });
    const month = req.query.month;
    const filtered = month
      ? rows.filter(r => {
          const d = r.reading_date_to || r.reading_date || '';
          return d.startsWith(month);
        })
      : rows;
    res.json(filtered);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// GET /api/settings
app.get('/api/settings', async (req, res) => {
  try {
    const rows = await getCached(TABS.settings, () => getRows(TABS.settings));
    const obj = {};
    rows.forEach(r => (obj[r.key] = r.value));
    res.json(obj);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// POST /api/tenants
app.post('/api/tenants', async (req, res) => {
  try {
    const tenant = req.body;
    await appendRow(TABS.tenants, tenant);

    // Update unit: set is_occupied=TRUE, current_tenant_id
    const units = await getCached(TABS.units, () => getRows(TABS.units));
    const idx = units.findIndex(u => u.unit_id === tenant.unit_id);
    if (idx !== -1) {
      const updated = { ...units[idx], is_occupied: 'TRUE', current_tenant_id: tenant.tenant_id };
      await updateRow(TABS.units, idx + 1, updated);
    }
    invalidate(TABS.tenants, TABS.units);
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// POST /api/payments  (APPEND ONLY)
app.post('/api/payments', async (req, res) => {
  try {
    await ensureHeaders(TABS.payments);
    await appendRow(TABS.payments, req.body);
    invalidate(TABS.payments); // new payment — clear stale cache before auto-mark reads
    res.json({ success: true }); // respond immediately — payment is saved
  } catch (e) {
    res.status(500).json({ error: e.message });
    return;
  }

  // ── Auto-mark electricity paid (runs after response, errors don't affect client) ──
  try {
    const month = (req.body.payment_date || '').slice(0, 7) || new Date().toISOString().slice(0, 7);

    // Single batchGet for all three tabs (only fetches what isn't already cached)
    const tabs = await batchGetTabs([TABS.payments, TABS.tenants, TABS.electricity]);
    const allPayments = tabs[TABS.payments];
    const allTenants  = tabs[TABS.tenants];
    const allElec     = tabs[TABS.electricity];

    const tenant = allTenants.find(t => t.tenant_id === req.body.tenant_id);
    if (!tenant) return;

    const totalPaid = allPayments
      .filter(p => p.tenant_id === req.body.tenant_id && (p.payment_date || '').startsWith(month))
      .reduce((s, p) => s + (parseFloat(p.amount_paid) || 0), 0);

    const rentAmount = parseFloat(tenant.rent_amount) || 0;
    const excessOverRent = totalPaid - rentAmount;
    if (excessOverRent <= 0) return;

    // Column index from TAB_HEADERS (migration must have been run for new schema)
    const IS_PAID_COL = TAB_HEADERS.electricity.indexOf('is_paid');
    const colLetter = String.fromCharCode(65 + IS_PAID_COL);

    const unpaid = allElec
      .map((e, i) => ({ ...e, _rowNum: i + 2 })) // +1 for header row, +1 for 1-based
      .filter(e => e.unit_id === tenant.unit_id &&
        !(e.is_paid === 'TRUE' || e.is_paid === true || e.is_paid === 'true'));

    const totalElecDue = unpaid.reduce((s, e) => s + (parseFloat(e.bill_amount) || 0), 0);
    if (unpaid.length === 0 || excessOverRent < totalElecDue) return;

    // Single batchUpdate call — one API call regardless of how many rows
    await sheets().spreadsheets.values.batchUpdate({
      spreadsheetId: SHEET_ID,
      requestBody: {
        valueInputOption: 'USER_ENTERED',
        data: unpaid.map(e => ({
          range: `${TABS.electricity}!${colLetter}${e._rowNum}`,
          values: [['TRUE']],
        })),
      },
    });
    invalidate(TABS.electricity); // is_paid flags updated
  } catch (err) {
    console.error('Auto-mark electricity failed:', err.message);
    // Don't propagate — payment is already saved and response sent
  }
});

// GET /api/tenant-dues/:id  — all-time outstanding balance (for move-out check)
app.get('/api/tenant-dues/:id', async (req, res) => {
  try {
    // Single batchGet for all three tabs (only fetches what isn't already cached)
    const tabs = await batchGetTabs([TABS.tenants, TABS.payments, TABS.electricity]);
    const allTenants = tabs[TABS.tenants];
    const allPayments = tabs[TABS.payments];
    const allElec     = tabs[TABS.electricity];
    const tenant = allTenants.find(t => t.tenant_id === req.params.id);
    if (!tenant) return res.status(404).json({ error: 'Tenant not found' });

    const rentAmount = parseFloat(tenant.rent_amount) || 0;

    // Calculate months active: from move_in_date to today (inclusive of current month)
    const moveIn = new Date(tenant.move_in_date);
    const now = new Date();
    const monthsElapsed = (now.getFullYear() - moveIn.getFullYear()) * 12
      + (now.getMonth() - moveIn.getMonth());
    const monthsActive = Math.max(1, monthsElapsed + 1); // +1 for current month
    const totalRentOwed = rentAmount * monthsActive;

    // All-time total paid by this tenant
    const totalPaid = allPayments
      .filter(p => p.tenant_id === req.params.id)
      .reduce((s, p) => s + (parseFloat(p.amount_paid) || 0), 0);

    const rentBalance = Math.max(0, totalRentOwed - totalPaid);

    // Unpaid electricity rows (each row returned individually)
    const unpaidElecRows = allElec
      .filter(e => e.unit_id === tenant.unit_id &&
        !(e.is_paid === 'TRUE' || e.is_paid === true || e.is_paid === 'true'))
      .map(e => ({
        reading_id: e.reading_id,
        unit_label: e.unit_label,
        reading_date: e.reading_date_to || e.reading_date_from || e.reading_date || '',
        bill_amount: parseFloat(e.bill_amount) || 0,
      }));

    const totalElecDue = unpaidElecRows.reduce((s, e) => s + e.bill_amount, 0);
    const totalBalance = rentBalance + totalElecDue;

    // Also return current-month summary for RentCollection pre-fill
    const month = now.toISOString().slice(0, 7);
    const totalPaidThisMonth = allPayments
      .filter(p => p.tenant_id === req.params.id && (p.payment_date || '').startsWith(month))
      .reduce((s, p) => s + (parseFloat(p.amount_paid) || 0), 0);
    const unpaidElec = totalElecDue;
    const totalDue = rentAmount + unpaidElec;

    res.json({
      rentAmount,
      monthsActive,
      totalRentOwed,
      totalPaid,
      rentBalance,
      unpaidElecRows,
      totalElecDue,
      totalBalance,
      cleared: totalBalance <= 0,
      // Legacy fields kept for compatibility with existing Tenants.jsx bottom sheet
      unpaidElec,
      totalDue,
      totalPaidThisMonth,
      balance: Math.max(0, totalDue - totalPaidThisMonth),
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// POST /api/electricity  (APPEND ONLY — body can be array, single batch write)
app.post('/api/electricity', async (req, res) => {
  try {
    await ensureHeaders(TABS.electricity);
    const dataRows = Array.isArray(req.body) ? req.body : [req.body];
    // Read actual sheet headers (robust to old vs new schema)
    const headerRes = await sheets().spreadsheets.values.get({
      spreadsheetId: SHEET_ID,
      range: `${TABS.electricity}!1:1`,
      valueRenderOption: 'FORMATTED_VALUE',
    });
    const headers = headerRes.data.values?.[0] || TAB_HEADERS.electricity;
    await sheets().spreadsheets.values.append({
      spreadsheetId: SHEET_ID,
      range: TABS.electricity,
      valueInputOption: 'USER_ENTERED',
      requestBody: { values: dataRows.map(r => {
        // Normalize: bridge between old (reading_date) and new (reading_date_from/to) schemas
        const row = { ...r };
        if (!row.reading_date && row.reading_date_to) row.reading_date = row.reading_date_to;
        if (!row.reading_date_from && row.reading_date) row.reading_date_from = row.reading_date;
        if (!row.reading_date_to && row.reading_date) row.reading_date_to = row.reading_date;
        return headers.map(h => row[h] ?? '');
      })},
    });
    invalidate(TABS.electricity);
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// PUT /api/tenants/:id
app.put('/api/tenants/:id', async (req, res) => {
  try {
    const tenants = await getCached(TABS.tenants, () => getRows(TABS.tenants));
    const idx = tenants.findIndex(t => t.tenant_id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Not found' });
    const updated = { ...tenants[idx], ...req.body };
    await updateRow(TABS.tenants, idx + 1, updated);
    invalidate(TABS.tenants);

    // If moving out, free the unit
    if (req.body.is_active === 'FALSE') {
      const units = await getCached(TABS.units, () => getRows(TABS.units));
      const uidx = units.findIndex(u => u.unit_id === tenants[idx].unit_id);
      if (uidx !== -1) {
        const updatedUnit = { ...units[uidx], is_occupied: 'FALSE', current_tenant_id: '' };
        await updateRow(TABS.units, uidx + 1, updatedUnit);
        invalidate(TABS.units);
      }
    }
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// PUT /api/settings/:key
app.put('/api/settings/:key', async (req, res) => {
  try {
    const rows = await getCached(TABS.settings, () => getRows(TABS.settings));
    const idx = rows.findIndex(r => r.key === req.params.key);
    if (idx === -1) return res.status(404).json({ error: 'Not found' });
    await updateRow(TABS.settings, idx + 1, { key: req.params.key, value: req.body.value });
    invalidate(TABS.settings);
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// POST /api/fix-tab-headers  — prepend missing header rows to any tab that has
// data but no headers, without losing existing data
app.post('/api/fix-tab-headers', async (req, res) => {
  try {
    const fixed = [];
    for (const [tab, headers] of Object.entries(TAB_HEADERS)) {
      // Read raw values (no parsing — we need to see the actual first row)
      const r = await sheets().spreadsheets.values.get({
        spreadsheetId: SHEET_ID,
        range: tab,
        valueRenderOption: 'FORMATTED_VALUE',
      });
      const allRows = r.data.values || [];
      if (allRows.length === 0) {
        // Empty tab — just write headers
        await sheets().spreadsheets.values.update({
          spreadsheetId: SHEET_ID,
          range: `${tab}!A1`,
          valueInputOption: 'USER_ENTERED',
          requestBody: { values: [headers] },
        });
        fixed.push(`${tab}: wrote headers (was empty)`);
        continue;
      }
      const firstRow = allRows[0];
      const isHeaderRow = firstRow[0] === headers[0]; // check first cell matches
      if (isHeaderRow) {
        fixed.push(`${tab}: already has headers`);
        continue;
      }
      // Data exists but no header — rewrite with header prepended
      const newValues = [headers, ...allRows];
      await sheets().spreadsheets.values.update({
        spreadsheetId: SHEET_ID,
        range: `${tab}!A1`,
        valueInputOption: 'USER_ENTERED',
        requestBody: { values: newValues },
      });
      fixed.push(`${tab}: inserted header row (had ${allRows.length} data rows)`);
    }
    res.json({ success: true, fixed });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ─── Batch write: write header + all rows in ONE API call ────────────────────
async function batchWrite(tab, headers, dataRows) {
  const values = [headers, ...dataRows.map(r => headers.map(h => r[h] ?? ''))];
  await sheets().spreadsheets.values.update({
    spreadsheetId: SHEET_ID,
    range: `${tab}!A1`,
    valueInputOption: 'USER_ENTERED',
    requestBody: { values },
  });
}

// POST /api/init-tabs  — write header rows to any tab that is missing them
app.post('/api/init-tabs', async (req, res) => {
  try {
    const results = {};
    for (const [tab, headers] of Object.entries(TAB_HEADERS)) {
      const r = await sheets().spreadsheets.values.get({
        spreadsheetId: SHEET_ID,
        range: `${tab}!1:1`,
      });
      const existing = r.data.values?.[0] || [];
      if (existing.length === 0) {
        await sheets().spreadsheets.values.update({
          spreadsheetId: SHEET_ID,
          range: `${tab}!A1`,
          valueInputOption: 'USER_ENTERED',
          requestBody: { values: [headers] },
        });
        results[tab] = 'initialized';
      } else {
        results[tab] = 'already had headers';
      }
    }

    // Also seed settings data if settings tab was just initialized
    if (results.settings === 'initialized') {
      await sheets().spreadsheets.values.append({
        spreadsheetId: SHEET_ID,
        range: 'settings',
        valueInputOption: 'USER_ENTERED',
        requestBody: { values: [
          ['electricity_rate', '8.50'],
          ['reminder_email',   'owner@gmail.com'],
          ['building_a_name',  'Building A'],
          ['building_b_name',  'Building B'],
        ]},
      });
    }

    res.json({ success: true, results });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// POST /api/seed-units  — populate units + settings in 2 API calls total
app.post('/api/seed-units', async (req, res) => {
  try {
    // Always ensure all tab headers exist first
    for (const [tab, headers] of Object.entries(TAB_HEADERS)) {
      const r = await sheets().spreadsheets.values.get({ spreadsheetId: SHEET_ID, range: `${tab}!1:1` });
      if (!r.data.values?.[0]?.length) {
        await sheets().spreadsheets.values.update({
          spreadsheetId: SHEET_ID, range: `${tab}!A1`,
          valueInputOption: 'USER_ENTERED', requestBody: { values: [headers] },
        });
      }
    }

    const existing = await getRows(TABS.units);
    if (existing.length > 0) return res.json({ skipped: true, message: 'Units tab already has data' });

    const unitHeaders = ['unit_id', 'building', 'floor', 'unit_no', 'label', 'is_occupied', 'current_tenant_id'];
    const unitRows = [];
    let id = 1;
    for (const building of ['A', 'B']) {
      for (let floor = 1; floor <= 4; floor++) {
        for (let unit = 1; unit <= 4; unit++) {
          unitRows.push({
            unit_id: `u${String(id).padStart(3, '0')}`,
            building,
            floor,
            unit_no: unit,
            label: `${building}-${floor}0${unit}`,
            is_occupied: 'FALSE',
            current_tenant_id: '',
          });
          id++;
        }
      }
    }
    // Single API call for all 32 units
    await batchWrite(TABS.units, unitHeaders, unitRows);

    // Seed settings tab if empty
    const existingSettings = await getRows(TABS.settings);
    if (existingSettings.length === 0) {
      await batchWrite(TABS.settings, ['key', 'value'], [
        { key: 'electricity_rate', value: '8.50' },
        { key: 'reminder_email',   value: 'owner@gmail.com' },
        { key: 'building_a_name',  value: 'Building A' },
        { key: 'building_b_name',  value: 'Building B' },
      ]);
    }

    invalidate(TABS.units, TABS.settings);
    res.json({ success: true, seeded: unitRows.length });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// POST /api/seed-demo  — add 3 dummy tenants (units must already exist)
app.post('/api/seed-demo', async (req, res) => {
  try {
    const units = await getRows(TABS.units);
    if (units.length === 0) return res.status(400).json({ error: 'Seed units first' });

    const existingTenants = await getRows(TABS.tenants);
    const demoAlreadyExists = existingTenants.some(t => t.tenant_id === 't_demo_001');
    if (demoAlreadyExists) return res.json({ skipped: true, message: 'Demo tenants already exist' });

    const tenantHeaders = ['tenant_id','unit_id','name','phone','email','id_proof_link','agreement_link','num_occupants','rent_amount','move_in_date','move_out_date','is_active'];
    const paymentHeaders = ['payment_id','tenant_id','unit_label','tenant_name','payment_date','amount_paid','total_due','balance','payment_mode','is_partial','notes'];

    const demoTenants = [
      { tenant_id:'t_demo_001', unit_id:'u001', name:'Rajesh Kumar',  phone:'9876543210', email:'rajesh@example.com', num_occupants:'2', rent_amount:'8000',  move_in_date:'2025-01-01', is_active:'TRUE' },
      { tenant_id:'t_demo_002', unit_id:'u002', name:'Priya Sharma',  phone:'9876543211', email:'priya@example.com',  num_occupants:'3', rent_amount:'9500',  move_in_date:'2025-03-01', is_active:'TRUE' },
      { tenant_id:'t_demo_003', unit_id:'u017', name:'Arun Mehta',   phone:'9876543212', email:'arun@example.com',   num_occupants:'1', rent_amount:'7500',  move_in_date:'2025-06-01', is_active:'TRUE' },
    ];

    // One API call for all tenants
    await batchWrite(TABS.tenants, tenantHeaders, demoTenants.map(t => ({
      ...t, id_proof_link:'', agreement_link:'', move_out_date:''
    })));

    // Mark units occupied — batch update units sheet in one call
    const updatedUnits = units.map(u => {
      const match = demoTenants.find(t => t.unit_id === u.unit_id);
      if (match) return { ...u, is_occupied: 'TRUE', current_tenant_id: match.tenant_id };
      return u;
    });
    const unitHeaders2 = ['unit_id','building','floor','unit_no','label','is_occupied','current_tenant_id'];
    await sheets().spreadsheets.values.update({
      spreadsheetId: SHEET_ID,
      range: `${TABS.units}!A2`,
      valueInputOption: 'USER_ENTERED',
      requestBody: { values: updatedUnits.map(u => unitHeaders2.map(h => u[h] ?? '')) },
    });

    // Add one payment for tenant 1 (partial) and one for tenant 2 (full) this month
    const today = new Date().toISOString().slice(0, 10);
    const month = today.slice(0, 7);
    await batchWrite(TABS.payments, paymentHeaders, [
      { payment_id:'pay_demo_001', tenant_id:'t_demo_001', unit_label:'A-101', tenant_name:'Rajesh Kumar', payment_date:`${month}-05`, amount_paid:'5000', total_due:'8000', balance:'3000', payment_mode:'GPay',  is_partial:'TRUE',  notes:'Partial payment' },
      { payment_id:'pay_demo_002', tenant_id:'t_demo_002', unit_label:'A-102', tenant_name:'Priya Sharma',  payment_date:`${month}-03`, amount_paid:'9500', total_due:'9500', balance:'0',    payment_mode:'Cash',  is_partial:'FALSE', notes:'' },
    ]);

    invalidate(TABS.units, TABS.tenants, TABS.payments);
    res.json({ success: true, tenants: demoTenants.length });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// POST /api/electricity/migrate-dates — rewrite electricity tab replacing reading_date with reading_date_from + reading_date_to
app.post('/api/electricity/migrate-dates', async (req, res) => {
  try {
    const r = await sheets().spreadsheets.values.get({
      spreadsheetId: SHEET_ID,
      range: TABS.electricity,
      valueRenderOption: 'FORMATTED_VALUE',
    });
    const allRows = r.data.values || [];
    if (allRows.length === 0) return res.json({ success: true, message: 'Tab is empty — nothing to migrate' });

    const currentHeaders = allRows[0];
    const newHeaders = TAB_HEADERS.electricity; // has reading_date_from, reading_date_to

    // Check if already migrated
    if (currentHeaders.includes('reading_date_from')) {
      return res.json({ success: true, message: 'Already using new schema — no migration needed' });
    }

    // Map old header index → column name
    const oldIdx = (name) => currentHeaders.indexOf(name);

    // Build new rows
    const newRows = allRows.slice(1).map(row => {
      const oldDate = row[oldIdx('reading_date')] || '';
      return newHeaders.map(h => {
        if (h === 'reading_date_from') return oldDate;
        if (h === 'reading_date_to') return oldDate;
        const i = oldIdx(h);
        return i !== -1 ? (row[i] ?? '') : '';
      });
    });

    await sheets().spreadsheets.values.update({
      spreadsheetId: SHEET_ID,
      range: `${TABS.electricity}!A1`,
      valueInputOption: 'USER_ENTERED',
      requestBody: { values: [newHeaders, ...newRows] },
    });

    invalidate(TABS.electricity);
    res.json({ success: true, message: `Migrated ${newRows.length} rows to new schema` });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// GET /api/drive/documents/:tenantId?building=A&unitLabel=A-101&tenantName=Rajesh&year=2026
app.get('/api/drive/documents/:tenantId', async (req, res) => {
  try {
    const { building, unitLabel, tenantName, year } = req.query;
    if (!building || !unitLabel || !tenantName) return res.json({ files: [] });

    const yearStr = year || new Date().getFullYear().toString();

    const rootId = await findFolder('Building Manager');
    if (!rootId) return res.json({ files: [] });
    const buildingId = await findFolder(`Building ${building}`, rootId);
    if (!buildingId) return res.json({ files: [] });
    const unitFolderId = await findFolder(unitLabel, buildingId);
    if (!unitFolderId) return res.json({ files: [] });
    const tenantFolderId = await findFolder(`${yearStr} - ${tenantName}`, unitFolderId);
    if (!tenantFolderId) return res.json({ files: [] });

    const filesRes = await drive().files.list({
      q: `'${tenantFolderId}' in parents and trashed=false`,
      fields: 'files(id,name,webViewLink,mimeType,createdTime)',
      spaces: 'drive',
    });

    res.json({ files: filesRes.data.files });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// POST /api/drive/upload  — multipart: file + {tenantId, tenantName, building, unitLabel, year, docType}
app.post('/api/drive/upload', upload.single('file'), async (req, res) => {
  try {
    const { tenantName, building, unitLabel, year, docType } = req.body;
    const file = req.file;
    if (!file) return res.status(400).json({ error: 'No file uploaded' });
    if (!building || !unitLabel || !tenantName || !docType) {
      return res.status(400).json({ error: 'Missing required fields' });
    }

    const yearStr = year || new Date().getFullYear().toString();

    // Create folder structure: Building Manager > Building {X} > {unitLabel} > {Year} - {TenantName}
    const rootId = await findOrCreateFolder('Building Manager');
    const buildingId = await findOrCreateFolder(`Building ${building}`, rootId);
    const unitFolderId = await findOrCreateFolder(unitLabel, buildingId);
    const tenantFolderId = await findOrCreateFolder(`${yearStr} - ${tenantName}`, unitFolderId);

    // Sanitize name and build filename
    const safeName = tenantName.replace(/[^a-zA-Z0-9]/g, '_');
    const ext = file.originalname.includes('.') ? file.originalname.split('.').pop() : 'bin';
    const fileName = `${safeName}_${docType}.${ext}`;

    // Upload file from buffer into the user-owned folder (SA has writer access via share)
    const stream = Readable.from(file.buffer);
    const uploaded = await drive().files.create({
      requestBody: { name: fileName, parents: [tenantFolderId] },
      media: { mimeType: file.mimetype, body: stream },
      fields: 'id,webViewLink',
      supportsAllDrives: true,
    });

    const fileId = uploaded.data.id;

    // Make file accessible via link — wrapped in try/catch because some Workspace
    // orgs (e.g. UW) restrict public sharing; the upload itself still succeeds.
    try {
      await drive().permissions.create({
        fileId,
        supportsAllDrives: true,
        requestBody: { role: 'reader', type: 'anyone' },
      });
    } catch (permErr) {
      console.warn('Could not set public link permission:', permErr.message);
    }

    res.json({ fileId, fileUrl: uploaded.data.webViewLink, fileName });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.listen(PORT, () => console.log(`API server running on http://localhost:${PORT}`));
