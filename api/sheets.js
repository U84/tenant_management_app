// Vercel serverless function — same logic as server.js but as a single handler
import { google } from 'googleapis';

function getAuth() {
  const creds = JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_JSON);
  return new google.auth.GoogleAuth({
    credentials: creds,
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });
}

function sheets() {
  return google.sheets({ version: 'v4', auth: getAuth() });
}

const SHEET_ID = process.env.GOOGLE_SHEET_ID;

async function getRows(tab) {
  const res = await sheets().spreadsheets.values.get({
    spreadsheetId: SHEET_ID,
    range: tab,
  });
  const [headers, ...rows] = res.data.values || [[]];
  if (!headers) return [];
  return rows.map(row => {
    const obj = {};
    headers.forEach((h, i) => (obj[h] = row[i] ?? ''));
    return obj;
  });
}

async function appendRow(tab, rowObj) {
  const res = await sheets().spreadsheets.values.get({
    spreadsheetId: SHEET_ID,
    range: `${tab}!1:1`,
  });
  const headers = res.data.values?.[0] || [];
  const row = headers.map(h => rowObj[h] ?? '');
  await sheets().spreadsheets.values.append({
    spreadsheetId: SHEET_ID,
    range: tab,
    valueInputOption: 'USER_ENTERED',
    requestBody: { values: [row] },
  });
}

async function updateRow(tab, rowIndex, rowObj) {
  const res = await sheets().spreadsheets.values.get({
    spreadsheetId: SHEET_ID,
    range: `${tab}!1:1`,
  });
  const headers = res.data.values?.[0] || [];
  const row = headers.map(h => rowObj[h] ?? '');
  await sheets().spreadsheets.values.update({
    spreadsheetId: SHEET_ID,
    range: `${tab}!A${rowIndex + 1}`,
    valueInputOption: 'USER_ENTERED',
    requestBody: { values: [row] },
  });
}

export default async function handler(req, res) {
  const url = req.url;
  const method = req.method;

  try {
    if (method === 'GET' && url === '/api/units') {
      return res.json(await getRows('units'));
    }
    if (method === 'GET' && url === '/api/tenants') {
      const rows = await getRows('tenants');
      return res.json(rows.filter(t => t.is_active === 'TRUE'));
    }
    if (method === 'GET' && url.startsWith('/api/payments')) {
      const month = new URL(url, 'http://x').searchParams.get('month');
      const rows = await getRows('payments');
      return res.json(month ? rows.filter(p => p.payment_date?.startsWith(month)) : rows);
    }
    if (method === 'GET' && url.startsWith('/api/electricity')) {
      const month = new URL(url, 'http://x').searchParams.get('month');
      const rows = await getRows('electricity');
      return res.json(month ? rows.filter(r => r.reading_date?.startsWith(month)) : rows);
    }
    if (method === 'GET' && url === '/api/settings') {
      const rows = await getRows('settings');
      const obj = {};
      rows.forEach(r => (obj[r.key] = r.value));
      return res.json(obj);
    }
    res.status(404).json({ error: 'Not found' });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
}
