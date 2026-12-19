# CivicEye

AI-powered geo-tagged civic hazard triage and municipal routing application. Citizens submit geo-tagged photos of urban hazards, Google Gemini Vision classifies the issue and scores severity, PostgreSQL + PostGIS indexes and deduplicates nearby hazards, and municipal teams dispatch and verify resolutions with before/after photo auditing.

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Frontend: Next.js](https://img.shields.io/badge/Frontend-Next.js-black?logo=next.js)](https://nextjs.org/)
[![Backend: FastAPI](https://img.shields.io/badge/Backend-FastAPI-009688?logo=fastapi)](https://fastapi.tiangolo.com/)
[![Database: PostgreSQL + PostGIS](https://img.shields.io/badge/Database-PostgreSQL%20%2B%20PostGIS-316192?logo=postgresql)](https://www.postgresql.org/)
[![AI: Google Gemini Vision](https://img.shields.io/badge/AI-Gemini%20Vision-4285F4?logo=google)](https://ai.google.dev/)
[![Deployed on Render](https://img.shields.io/badge/Deployed-Render-4694CB?logo=render)](https://render.com)

## 🚀 Live Demo

- **Frontend:** https://civiceye-1-x7bd.onrender.com
- **Backend API:** https://civiceye-xvf2.onrender.com/api/health

## ✨ Features

- **Citizen Reporting** — Snap or upload a photo of a civic hazard (pothole, garbage dump, live wire, etc.) with GPS location.
- **AI Triage** — Google Gemini Vision classifies the hazard, assigns a severity score (1–10), and routes it to the correct municipal department.
- **Smart Deduplication** — Nearby reports of the same category within 25m are merged to prevent spam.
- **Municipal Command Dashboard** — Real-time triage view with KPI counters, Leaflet.js map (markers + heatmap), and department filtering.
- **Proof-of-Fix Audit** — Municipal crews upload "after" repair photos; Gemini Vision verifies the fix and marks tickets resolved.
- **Live Sync** — Dashboard polls every 10 seconds for new reports.
- **PWA-ready** — Installable citizen app interface.

## 🛠 Tech Stack

| Layer | Technology |
|-------|------------|
| Frontend | Next.js (App Router), TypeScript, Tailwind CSS, Leaflet.js |
| Backend | Python FastAPI, SQLAlchemy, Uvicorn |
| Database | PostgreSQL + PostGIS (spatial queries) |
| AI Vision | Google Gemini Vision (`google-genai` SDK) |
| File Storage | Local upload directory (configurable) |
| Deployment | Render (Web Service + PostgreSQL) |

## 📂 Project Structure

```
CivicEye/
├── backend/                 # FastAPI Python backend
│   ├── main.py              # API entrypoint + routes
│   ├── database.py          # DB connection + init
│   ├── models.py            # SQLAlchemy models
│   ├── schemas.py           # Pydantic request/response schemas
│   ├── seed.py              # Database seeding
│   ├── requirements.txt     # Python dependencies
│   └── services/
│       ├── ai_triage.py     # Gemini Vision hazard classification
│       └── geo.py           # Spatial search + reverse geocoding
├── frontend/                # Next.js citizen + municipal dashboard
│   ├── src/
│   │   ├── app/             # App Router pages
│   │   ├── components/      # React components
│   │   └── lib/             # API client + types
│   ├── package.json
│   └── tailwind.config.ts
├── docker-compose.yml       # Local PostGIS database
├── render.yaml              # Render blueprint (one-click deploy)
├── SPEC.md                  # Architecture specification
└── README.md
```

## 🏁 Quick Start (Local)

### Prerequisites
- Python 3.11+
- Node.js 20+
- Docker (for PostgreSQL + PostGIS) or an existing Postgres instance

### 1. Clone the repo

```bash
git clone https://github.com/itsrushuu/CivicEye.git
cd CivicEye
```

### 2. Start the database (Docker)

```bash
docker-compose up -d
```

This starts PostgreSQL 16 + PostGIS 3.4 on `localhost:5432` (user/pass: `civiceye/civiceye`).

### 3. Backend

```bash
cd backend
cp .env.example .env   # edit with your GEMINI_API_KEY
python -m venv .venv
source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt
uvicorn main:app --reload --host 0.0.0.0 --port 8000
```

### 4. Frontend

```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:3000 for the citizen reporter, and http://localhost:3000/dashboard for the municipal command center.

## 🌍 Deployment (Render)

The fastest way to deploy is with the Render blueprint:

1. Go to [Render Dashboard](https://dashboard.render.com)
2. Click **"New" → "Blueprint"**
3. Connect `itsrushuu/CivicEye`
4. Render detects `render.yaml` and provisions:
   - PostgreSQL database
   - Backend web service
   - Frontend web service
5. Add your `GEMINI_API_KEY` in the backend service environment
6. Click **Apply**

Alternatively, deploy backend and frontend as separate web services and set `NEXT_PUBLIC_API_URL` to your backend URL.

## 📡 API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/health` | Service + database liveness check |
| POST | `/api/reports` | Submit a geo-tagged hazard report (multipart) |
| GET | `/api/reports` | List/filter reports (status, department, category) |
| PATCH | `/api/reports/{id}/dispatch` | Mark a report as dispatched |
| POST | `/api/reports/{id}/resolve` | Submit after-repair photo + Gemini audit |

## 🗺 Category → Department Mapping

| Category | Department |
|----------|------------|
| Pothole | Roads & Infrastructure |
| Open Manhole | Water & Drainage Dept |
| Live Wire / Broken Streetlight | Electrical Dept |
| Fallen Branch | Parks & Forestry |
| Garbage Dump | Sanitation Dept |
| Water Leak | Water & Drainage Dept |
| Other | General Municipal Works |

## 🤝 Contributing

Contributions are welcome! Please read [CONTRIBUTING.md](CONTRIBUTING.md) for details on our code of conduct and the process for submitting pull requests.

## 📄 License

This project is licensed under the MIT License — see the [LICENSE](LICENSE) file for details.

## 🙏 Acknowledgments

- [Next.js](https://nextjs.org/) — Frontend framework
- [FastAPI](https://fastapi.tiangolo.com/) — Backend framework
- [Leaflet.js](https://leafletjs.com/) — Interactive maps
- [Google Gemini Vision](https://ai.google.dev/) — AI hazard classification
- [PostGIS](https://postgis.net/) — Spatial database extensions
