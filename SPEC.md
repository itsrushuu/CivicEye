# CivicEye — Architecture Specification

CivicEye is an AI-powered geo-tagged civic hazard triage and municipal routing application. Citizens submit geo-tagged photos of urban hazards, Google Gemini Vision classifies the issue and scores severity, PostGIS indexes and deduplicates nearby hazards, and municipal teams dispatch and verify resolutions with before/after photo auditing.

---

## 1. Technology Stack

| Layer | Technology |
| --- | --- |
| **Frontend** | Next.js (App Router), TypeScript, Tailwind CSS, Leaflet.js (PWA-ready) |
| **Backend** | Python FastAPI |
| **Database** | PostgreSQL 16 + PostGIS 3.4 (`postgis/postgis:16-3.4`) |
| **AI Vision** | Google Gemini Vision (`google-genai` SDK, model `gemini-2.5-flash`) |
| **File Storage** | Local upload storage (`backend/uploads/`, configurable via `UPLOAD_DIR`) |

---

## 2. Fixed Category → Department Mapping

Every hazard report is mapped deterministically from its classified `category` to the responsible municipal `department`:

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

## 3. Database Schema (`reports` table)

PostGIS extension is enabled (`CREATE EXTENSION IF NOT EXISTS postgis;`).

### `reports`

| Column | Type | Constraints / Notes |
| --- | --- | --- |
| `id` | `UUID` | Primary key (default `gen_random_uuid()`) |
| `ticket_code` | `VARCHAR` | Unique human-readable code (e.g., `#2401`) |
| `title` | `VARCHAR` | Concise hazard title |
| `description` | `TEXT` | Citizen or AI-generated hazard description |
| `category` | `VARCHAR` | One of the fixed categories above |
| `department` | `VARCHAR` | Derived from the fixed Category → Department mapping |
| `severity_score` | `INTEGER` | `1`–`10` scale assigned during triage (`CHECK (severity_score BETWEEN 1 AND 10)`) |
| `report_count` | `INTEGER` | Default `1`; incremented when duplicate/nearby reports are merged |
| `status` | `VARCHAR` | Workflow status: `OPEN`, `DISPATCHED`, `RESOLVED` (default `OPEN`) |
| `before_image_url` | `VARCHAR` | URL/path to initial hazard photo |
| `after_image_url` | `VARCHAR` | Nullable; URL/path to post-repair verification photo |
| `address` | `VARCHAR` | Human-readable street address / reverse-geocoded location |
| `latitude` | `DOUBLE PRECISION` | WGS84 latitude |
| `longitude` | `DOUBLE PRECISION` | WGS84 longitude |
| `location` | `GEOGRAPHY(Point, 4326)` | Spatial point constructed from `(longitude, latitude)` |
| `audit_note` | `TEXT` | Nullable; Gemini Vision resolution audit or dispatch notes |
| `created_at` | `TIMESTAMPTZ` | Creation timestamp (default `NOW()`) |
| `updated_at` | `TIMESTAMPTZ` | Last modification timestamp (default `NOW()`) |

### Indexes

- **Primary Index**: `id` (UUID primary key), unique index on `ticket_code`.
- **Spatial Index**: GiST index on `location` (`CREATE INDEX idx_reports_location ON reports USING GIST (location);`) to support fast radius/proximity queries (`ST_DWithin`).
- **Filtering Indexes**: Indexes on `status`, `department`, and `created_at` for triage dashboard queries.

---

## 4. Core API Endpoints

### `POST /api/reports`
- **Purpose**: Submit a new geo-tagged civic hazard report (multipart form with image, coordinates, optional description/address).
- **Flow**:
  1. Persist uploaded image to `UPLOAD_DIR` and record `before_image_url`.
  2. Analyze the image using Google Gemini Vision (`google-genai` SDK) to determine `title`, `description`, `category`, and `severity_score` (`1–10`).
  3. Map `category` to `department` using the fixed routing table.
  4. Check PostGIS (`ST_DWithin` on `location`) for matching open/dispatched nearby hazards of the same category (or create a new `reports` row with a generated `ticket_code` such as `#2401`, `status = 'OPEN'`, and `report_count = 1`).
- **Response**: Created or updated report JSON (`201 Created` / `200 OK`).

### `GET /api/reports`
- **Purpose**: List and filter hazard reports for the map and municipal triage dashboard.
- **Query Parameters (optional)**: `status` (`OPEN` | `DISPATCHED` | `RESOLVED`), `department`, `category`, spatial bounding box or `lat`/`lng`/`radius_m`.
- **Response**: List of report objects sorted by severity/recency.

### `PATCH /api/reports/{id}/dispatch`
- **Purpose**: Mark an `OPEN` report as `DISPATCHED` to its assigned municipal department.
- **Behavior**: Transitions `status` to `DISPATCHED`, optionally appends/updates `audit_note`, and updates `updated_at`.

### `POST /api/reports/{id}/resolve`
- **Purpose**: Submit an after-repair photo to verify and resolve a hazard report.
- **Flow**:
  1. Save uploaded resolution photo (`after_image_url`).
  2. Optionally compare before/after images via Gemini Vision to generate an `audit_note` verifying remediation.
  3. Transition `status` to `RESOLVED` and update `updated_at`.

### `GET /api/health`
- **Purpose**: Service and database liveness/readiness check.
- **Behavior**: Verifies FastAPI is running and executes a lightweight PostgreSQL/PostGIS connectivity check (`SELECT 1` / `PostGIS_Version()`).

---

## 5. Local Infrastructure

PostgreSQL with PostGIS is managed via `docker-compose.yml`:
- Image: `postgis/postgis:16-3.4`
- Port: `5432:5432`
- Database: `civiceye`
- User / Password: `civiceye` / `civiceye`
- Connection String (`backend/.env`): `postgresql+psycopg2://civiceye:civiceye@localhost:5432/civiceye`
