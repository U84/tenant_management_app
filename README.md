# NxtQube — Tenant Management App

A mobile-first web app for managing rental units, built with **React + Vite** (frontend) and **Express.js** (backend). All data is stored in **Google Sheets** and supporting documents are kept in **Google Drive**.

---

## Features

| Page | Description |
|------|-------------|
| **Dashboard** | Overview of units, occupancy, and recent activity |
| **Tenants** | List all tenants, add new ones, and view individual records |
| **Rent Collection** | Log monthly rent payments per unit |
| **Electricity Entry** | Record electricity readings per unit |
| **Move-Out Checklist** | Step-through checklist when a tenant vacates |
| **Reports** | Summary views of rent and electricity history |
| **Settings** | App-level configuration |

---

## Tech Stack

- **Frontend:** React 19, React Router 7, Vite 8
- **Backend:** Express 5, Node.js
- **Storage:** Google Sheets API v4
- **File uploads:** Google Drive API v3
- **Auth:** Google Service Account (JWT)

---

## Prerequisites

- Node.js 18+
- A Google Cloud project with **Sheets API** and **Drive API** enabled
- A **Service Account** with a JSON key downloaded
- A Google Sheet shared with the service account (Editor access)
- A Google Drive folder (or Shared Drive) shared with the service account (Content Manager access)

---

## Setup

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment variables

Copy the example file and fill in your values:

```bash
cp .env.example .env
```

| Variable | Description |
|----------|-------------|
| `GOOGLE_SHEET_ID` | ID of the Google Sheet used as the database |
| `VITE_GOOGLE_SHEET_ID` | Same Sheet ID, exposed to the Vite frontend |
| `GOOGLE_SERVICE_ACCOUNT_JSON` | Full JSON contents of your service account key |
| `OWNER_GMAIL` | Gmail address that receives ownership of uploaded Drive files |
| `DRIVE_SHARED_DRIVE_ID` | Root folder/Shared Drive ID for file uploads |

> **Never commit your `.env` file.** It is listed in `.gitignore`.

### 3. Run in development

```bash
npm run dev
```

This starts the Express API server on **port 3001** and the Vite dev server concurrently.

### 4. Build for production

```bash
npm run build       # compile frontend to dist/
node server.js      # serve API (serve dist/ with a static middleware or a CDN)
```

---

## Project Structure

```
tenant-app/
├── api/              # Shared API helper (api.js)
├── src/
│   ├── components/   # BottomNav, PageHeader, UnitGrid, sheets.js
│   ├── pages/        # One file per route
│   ├── lib/          # api.js client wrapper
│   ├── App.jsx       # Router setup
│   └── main.jsx      # React entry point
├── server.js         # Express backend
├── vite.config.js
└── .env.example      # Environment variable template
```

---

## License

MIT
