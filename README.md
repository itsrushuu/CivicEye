# CivicEye

Geo-tagged civic hazard triage, spatial deduplication, and AI proof-of-fix auditing for municipal operations.

## Live Deployment

| Surface | URL |
| --- | --- |
| Citizen Reporting PWA | https://civiceye-seven.vercel.app |
| Municipal Command Dashboard | https://civiceye-seven.vercel.app/dashboard |
| FastAPI Swagger Docs | https://civiceye-api.vercel.app/docs |
| Backend Health Check | https://civiceye-api.vercel.app/api/health |

---

## Problem & How It Works

Municipal operations teams routinely face unverified or off-topic citizen uploads, duplicate tickets filed for the same street-level defect, and repair closures without photo verification. CivicEye resolves these bottlenecks with a four-step loop:

1. **Capture:** Citizens snap a geo-tagged hazard photo from the mobile PWA (`/`). Client-side canvas compression keeps uploads compact for cellular networks.
2. **Gemini Vision Triage & Spam Filtering:** FastAPI sends the image to Google Gemini Vision (`google-genai`) with a strict Pydantic JSON schema. Non-civic photos (selfies, screenshots, blurry frames, indoor objects) are rejected with HTTP `422`; valid hazards receive a category, deterministic department assignment, severity score (`1–10`), and formal description.
3. **PostGIS 25 m Spatial Deduplication:** Before creating a new ticket, PostGIS (`ST_DWithin` on `GEOGRAPHY(Point, 4326)`) checks for an open or dispatched report of the same category within `25` meters. Matches increment `report_count` and boost `severity_score` (capped at `10`) instead of creating duplicate work orders.
4. **Crew Dispatch & AI Proof-of-Fix Audit:** Dispatchers route crews from `/dashboard`. When closing a ticket, staff upload an after-repair photo and Gemini compares the before and after images—marking the ticket `RESOLVED` only when remediation is verified.

### Fixed Category Routing

| Category | Municipal Department |
| --- | --- |
| `Pothole` | `Roads & Infrastructure` |
| `Open Manhole` | `Water & Drainage Dept` |
| `Live Wire / Broken Streetlight` | `Electrical Dept` |
| `Fallen Branch` | `Parks & Forestry` |
| `Garbage Dump` | `Sanitation Dept` |
| `Water Leak` | `Water & Drainage Dept` |
| `Other` | `General Municipal Works` |

---

## Key Features

### Citizen Mobile PWA (`/`, `/report`)
- Auto-detects GPS coordinates via `navigator.geolocation` and reverse-geocodes the street address using OpenStreetMap Nominatim, with an `Edit` drawer (draggable Leaflet pin + preset coordinates + manual lat/lng) when indoors.
- Client-side `<canvas>` compression (`maxDimension = 1200px`, JPEG quality `0.75`) before upload, keeping payloads well below serverless request limits.
- Optional category hint chips, inline verification feedback for `422` rejections, and a receipt confirmation view showing ticket code (`#2401`+), routed department, severity score, and whether the report merged into an existing 25 m cluster.

### Municipal Command Dashboard (`/dashboard`)
- Compact operations header with live `Active`, `Dispatched`, and `Resolved` counters, department filter, manual refresh, and 10-second polling sync.
- Severity-sorted Work Orders queue (`severity_score DESC, updated_at DESC`) with report counts and status tags.
- Interactive Leaflet map using OpenStreetMap tiles with a neutral tile-pane filter, semantic circle markers (`High`, `Medium`, `Resolved`), and a `Pins | Heatmap` (`leaflet.heat`) toggle.
- Instant text filtering across address, title, ticket code, and category, plus `Enter`-to-geocode map `flyTo` via Nominatim and a `Near Me` 5 km PostGIS radius filter.
- Inspector pane with structured metadata, copyable coordinates, one-tap **Open in Google Maps** crew navigation, **Dispatch Crew** action, and side-by-side Before/After **Proof-of-Fix** Gemini Vision auditing.

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| Frontend | Next.js 16 (App Router, TypeScript), React 19, Tailwind CSS v4, Leaflet, `leaflet.heat`, `lucide-react` |
| Backend | Python FastAPI, SQLAlchemy 2, GeoAlchemy2, Pydantic, Pillow, HTTPX |
| Database | PostgreSQL 16 + PostGIS 3.6 (Neon in production; `postgis/postgis:16-3.4` via Docker locally) |
| AI Vision | Google Gemini (`google-genai` SDK, `gemini-3.5-flash-lite`) with structured JSON outputs |
| Hosting | Vercel (two projects from this repository: `backend/` as a FastAPI function, `frontend/` as Next.js) |

---

## Project Structure & API Reference

```text
civiceye/
├── backend/
│   ├── main.py                 # FastAPI app, CORS, endpoints, Base64 image pipeline
│   ├── database.py             # SQLAlchemy engine (NullPool on Vercel), PostGIS init
│   ├── models.py               # Report ORM model, GiST spatial index, #2401 sequence
│   ├── schemas.py              # Pydantic request/response schemas
│   ├── seed.py                 # CLI seeder for Nashik demo data
│   ├── vercel.json             # Function maxDuration (60s) for Gemini calls
│   ├── requirements.txt        # Serverless Python runtime dependencies
│   └── services/
│       ├── ai_triage.py        # Gemini Vision hazard triage & proof-of-fix audit
│       ├── geo.py              # PostGIS ST_DWithin lookup & Nominatim reverse geocoding
│       ├── images.py           # Pillow resize/JPEG Base64 data URL encode/decode
│       └── seeding.py          # Shared idempotent Nashik seed logic
├── frontend/
│   ├── public/manifest.json    # PWA manifest
│   └── src/
│       ├── app/
│       │   ├── page.tsx        # Citizen Reporting PWA (/)
│       │   ├── report/page.tsx # Citizen Reporting alias (/report)
│       │   └── dashboard/page.tsx # Municipal Command Dashboard (/dashboard)
│       ├── components/
│       │   ├── CitizenReportApp.tsx
│       │   ├── CommandMap.tsx
│       │   └── LocationPickerMap.tsx
│       └── lib/
│           ├── api.ts          # Typed FastAPI client & image URL resolver
│           ├── image.ts        # Client-side canvas JPEG compression
│           └── types.ts        # Shared TypeScript interfaces & constants
├── docker-compose.yml          # Local PostGIS 16-3.4 container
└── SPEC.md                     # Architecture specification
```

### API Endpoints

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Verifies PostgreSQL connectivity and PostGIS version. |
| `GET` | `/api/reports` | Lists reports sorted by severity and update time. Supports `status`, `department`, `category`, and spatial `lat`, `lng`, `radius_km` (`ST_DWithin`). |
| `POST` | `/api/reports` | Accepts `multipart/form-data` (`image`, `latitude`, `longitude`, optional `address`), validates via Gemini Vision (`422` on non-hazards), deduplicates within 25 m, and returns the ticket with `merged: true \| false`. |
| `PATCH` | `/api/reports/{report_id}/dispatch` | Transitions a report to `DISPATCHED` (accepts optional `{ audit_note }`). |
| `POST` | `/api/reports/{report_id}/resolve` | Accepts `multipart/form-data` (`after_image`), runs `audit_proof_of_fix` against the stored `before_image_url`, records `audit_note`, and marks `RESOLVED` only when `is_fixed` is `true`. |
| `GET`, `POST` | `/api/seed` | Idempotently inserts 8 Nashik sample hazard reports with embedded Base64 images when the `reports` table is empty. |

---

## Local Setup & Deployment

### Prerequisites
- Docker Desktop (for local PostGIS)
- Python 3.11+
- Node.js 20+

### 1. Start PostGIS
```powershell
docker compose up -d
```

### 2. Configure & Run the Backend
```powershell
cd backend
Copy-Item .env.example .env
# Edit backend/.env and add your GEMINI_API_KEY

python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt "uvicorn[standard]"
.\.venv\Scripts\python.exe seed.py
.\.venv\Scripts\python.exe -m uvicorn main:app --reload --host 0.0.0.0 --port 8000
```

### 3. Configure & Run the Frontend
```powershell
cd frontend
Copy-Item .env.example .env.local
npm install
npm run dev
```

Open `http://localhost:3000` for the Citizen PWA and `http://localhost:3000/dashboard` for the Municipal Command Dashboard.

### Production Deployment (Vercel + Neon)
CivicEye deploys as two separate Vercel projects from this monorepo:

| Project | Root Directory | Required Environment Variables |
| --- | --- | --- |
| Backend (`civiceye-api`) | `backend/` | `DATABASE_URL` (Neon Postgres + PostGIS connection string), `GEMINI_API_KEY`, `GEMINI_MODEL` (`gemini-3.5-flash-lite`) |
| Frontend (`civiceye`) | `frontend/` | `NEXT_PUBLIC_API_URL` (live backend URL without a trailing slash, e.g. `https://civiceye-api.vercel.app`) |

On Vercel (`VERCEL` env set), SQLAlchemy uses `NullPool` to avoid exhausting Neon serverless connections, and all uploaded and seeded images are resized in memory with Pillow and stored as `data:image/jpeg;base64,...` strings in PostgreSQL `TEXT` columns with zero local disk writes.
