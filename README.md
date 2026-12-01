# Route Planner — Custom Route Planner & Digital Travel Journal

Route Planner is a full-stack travel planning and digital journaling application built around a **custom interactive map** that puts the traveler in full control. Unlike traditional navigation apps that push a single "optimal" route, Route Planner lets you inspect route alternatives, drop custom waypoints anywhere on the map, plan multi-day itineraries, pin **Areas of Interest (AOIs)**, record **text, audio, and video journal entries** along the way, and scan **dashboard odometer photos** using Gemini Vision to track distance (`km`) and fuel economy (`km/L`).

---

## Table of Contents

- [Features](#features)
  - [1. Authentication & Collaborator Auto-Linking](#1-authentication--collaborator-auto-linking)
  - [2. Travel Dashboard & History](#2-travel-dashboard--history)
  - [3. Custom Interactive Route Planner](#3-custom-interactive-route-planner)
  - [4. Multi-Day Trips, AOIs, Live Journaling & Odometer Capture](#4-multi-day-trips-aois-live-journaling--odometer-capture)
  - [5. Interactive Travel Timeline (Digital Travel Diary)](#5-interactive-travel-timeline-digital-travel-diary)
- [Tech Stack](#tech-stack)
- [Overall Architecture](#overall-architecture)
  - [Monorepo Structure](#monorepo-structure)
  - [System Architecture Diagram](#system-architecture-diagram)
  - [Key Architectural Decisions](#key-architectural-decisions)
  - [Database Schema Overview](#database-schema-overview)
  - [API Endpoints Overview](#api-endpoints-overview)
- [Getting Started](#getting-started)
  - [Prerequisites](#prerequisites)
  - [Local Development](#local-development)
  - [Running Tests & Coverage](#running-tests--coverage)
  - [Docker Compose Deployment](#docker-compose-deployment)

---

## Features

### 1. Authentication & Collaborator Auto-Linking

- **Passwordless OTP & Password Auth**: Sign in with email or mobile number OTP (`/api/auth/otp/request` + `/api/auth/otp/verify`), standard credentials (`/api/auth/login`), or **Google OAuth** (`idToken` verification via `google-auth-library`).
- **Registration & Email Availability**: Real-time email availability checking (`/api/auth/check-email`) during sign-up.
- **Session Lifecycle**: JWT access tokens paired with rotating refresh tokens stored in PostgreSQL (`RefreshToken`) and password reset flows (`/api/auth/forgot-password`, `/api/auth/reset-password`).
- **Automatic Collaborator Linking**: Pending `TripCollaborator` invitations (matched by `invitedEmail`) are automatically linked to the user's account the moment they register or sign in.

![Login Screen](docs/screenshots/login.png)

---

### 2. Travel Dashboard & History

- **Year-Scoped Travel KPIs** *(aggregated strictly from `COMPLETED` trips)*:
  - **Total Trips** finished in the selected year.
  - **Total Distance Covered** in `km`.
  - **Average Fuel Consumption** in `km/L`, weighted by trip distance across trips with recorded odometer fuel economy.
- **Live Trip Banner**: Highlights any `IN_PROGRESS` trip at the top of the dashboard for quick access to live journaling and odometer capture.
- **Search, Filter & Manage History**: Filter saved trips by status (`All`, `Completed`, `In Progress`, `Planned`), search by name/origin/destination, rename trips inline, or delete trips.
- **Consistent Trip Naming Rule**: Trips can use a custom name or default to `Origin - Destination`, and are always suffixed with the creation timestamp in **`dd-mm-yy HH:mm`** format.

![Dashboard Screen](docs/screenshots/dashboard.png)

---

### 3. Custom Interactive Route Planner

- **Zero Optimal-Route Bias**: Uses a custom Google Map (`disableDefaultUI: true` to remove clutter while preserving pan/zoom gestures) that displays available route alternatives without forcing or highlighting a single "recommended" route.
- **Proxied & Cached Places Search**: Origin and destination autocomplete, place details, and reverse geocoding are proxied through `apps/api` and cached in **Redis**.
- **Interactive Waypoints**: Click anywhere on the map in `+ Waypoint` mode or use current GPS coordinates (`Use current location`) to shape your exact route.
- **Multi-Day Itinerary Builder**: Toggle **Multi-Day Trip Itinerary** to define day-by-day planned destinations (`TripDay`) distinct from the final trip destination.

![Plan a New Trip Screen](docs/screenshots/plan-trip.png)

---

### 4. Multi-Day Trips, AOIs, Live Journaling & Odometer Capture

- **Areas of Interest (AOI)**: Pin custom points of interest anywhere on the map (or along the route) with a title and custom comment; edit or delete them at any time.
- **Rich Multimedia Journaling**: Capture **Text**, **Audio**, and **Video** journal entries (via in-browser `MediaRecorder` or file upload) tied to GPS coordinates and optional trip days.
- **Multi-Day Checkpoints & Rerouting**: Mark daily planned destinations as reached (pinning a checkpoint flag on the map) or log an actual stop-point if plans change—automatically shifting subsequent `plannedDate`s forward.
- **Gemini Vision Odometer Capture**:
  - **Intermediate Segments**: Capture an odometer photo mid-trip to record segment distance (`km`) and average fuel consumption (`km/L`) without ending the trip.
  - **Trip Completion**: Upload a final odometer photo (with optional start-of-trip odometer delta) to extract readings via **Gemini 2.5 Flash** (`@google/genai`), confirm/adjust the numbers, and mark the trip `COMPLETED`.
- **Trip Sharing & Collaboration**: Generate shareable links (`/trips/join/[slug]`) and invite collaborators (`VIEWER` or `EDITOR`) by email.

![Active Trip Planner Screen](docs/screenshots/active-trip.png)

---

### 5. Interactive Travel Timeline (Digital Travel Diary)

- **Map-Synced Storytelling**: Displays the trip chronologically as **Origin → Day Checkpoints → Areas of Interest → Journal Entries → Destination**.
- **Media-Rich Cards**: Distinct visual badges and icons for `ORIGIN`, `AOI`, `TEXT`, `AUDIO`, `VIDEO`, and `CHECKPOINT` items, with inline audio/video playback streamed via authenticated HTTP `Range` requests.
- **Click-to-Focus**: Clicking any timeline card highlights the corresponding pin on the paired **Route Journal Map**.

![Travel Timeline Screen](docs/screenshots/timeline.png)

---

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Monorepo & Tooling** | `pnpm` Workspaces (`pnpm@9.12.3`), TypeScript `5.7` |
| **Frontend (`apps/web`)** | Next.js `15` (App Router), React `19`, Tailwind CSS `3.4`, Shadcn-style UI primitives, Lucide React icons, Google Maps JavaScript API |
| **Backend (`apps/api`)** | Fastify `5`, `@fastify/jwt`, `@fastify/cors`, `@fastify/multipart`, `bcryptjs`, `google-auth-library`, Zod `3.24` |
| **Database & Cache** | PostgreSQL `16` with Prisma ORM `6`, Redis `7` (`ioredis`) |
| **AI & External APIs** | Google Gemini (`@google/genai` — `gemini-2.5-flash` Vision for odometer extraction), Google Maps Routes & Places APIs |
| **Shared (`packages/shared`)** | Shared Zod validation schemas and trip-naming utilities (`formatTripName`) |
| **Testing & Coverage** | Vitest `2.1`, `@testing-library/react`, `jsdom`, `@vitest/coverage-v8` (reports saved in `coverage/`) |
| **Deployment** | Multi-stage Dockerfiles (`apps/api/Dockerfile`, `apps/web/Dockerfile`) & `docker-compose.yml` |

---

## Overall Architecture

### Monorepo Structure

```text
AI-Route-Planner/
├── apps/
│   ├── api/                 # Fastify REST API, Prisma schema, Redis cache, Gemini Vision, StorageProvider
│   │   ├── prisma/          # schema.prisma & database migrations
│   │   └── src/
│   │       ├── lib/         # Prisma client, RedisCacheService, AppError
│   │       ├── routes/      # auth, trips, places, dashboard, uploads
│   │       └── services/    # Business logic (auth, trips, routes, places, odometer, dashboard, storage)
│   └── web/                 # Next.js 15 App Router frontend
│       └── src/
│           ├── app/         # /login, /register, /forgot-password, /dashboard, /trips/*
│           ├── components/  # AuthView, DashboardView, TripPlannerView, CustomMap, TimelineView, OdometerModal
│           └── lib/         # Typed API client, polyline decoder, notifications, utils
├── packages/
│   └── shared/              # Shared Zod schemas & trip-naming helpers (@route-planner/shared)
├── docs/
│   └── screenshots/         # Application screenshots used in README.md
├── scripts/                 # Helper scripts (e.g., ensure-postgres.sh)
├── coverage/                # V8 code coverage outputs (shared, api, web)
├── docker-compose.yml       # Full-stack container orchestration (postgres, redis, api, web)
└── pnpm-workspace.yaml
```

### System Architecture Diagram

```mermaid
flowchart LR
  User["Traveler Browser (Next.js 15 / React 19)"] -->|"REST + JWT / Multipart"| API["Fastify 5 API (apps/api)"]
  User -->|"Interactive Map Rendering"| GMapsJS["Google Maps JS API"]

  API -->|"Prisma ORM"| PG[("PostgreSQL 16")]
  API -->|"Route / Places / Dashboard Cache & Auth Challenges"| Redis[("Redis 7")]
  API -->|"LocalDiskStorageProvider (HTTP Range Streaming)"| Disk[("Persistent Volume (UPLOAD_DIR)")]
  API -->|"Directions / Places / Geocoding Proxy"| GMapsWS["Google Maps Web Services"]
  API -->|"Odometer Image Extraction"| Gemini["Gemini 2.5 Flash Vision"]

  Shared["@route-planner/shared (Zod + Trip Naming)"] -.->|"Workspace Import"| User
  Shared -.->|"Workspace Import"| API
```

### Key Architectural Decisions

- **Redis Strictly for Caching & Short-Lived State**: Route alternatives, Places/Geocoding lookups, and dashboard summaries are cached in Redis with TTLs, while durable entities live in PostgreSQL.
- **Abstracted Media Storage (`StorageProvider`)**: Media uploads (audio, video, odometer photos) are handled via `LocalDiskStorageProvider` writing to `UPLOAD_DIR` and served behind Fastify authentication with HTTP `206 Partial Content` (`Range`) streaming for smooth audio/video scrubbing.
- **Metric Standardization**: All distances are stored and displayed in **`km`**, speeds in **`km/hr`**, and fuel economy in **`km/L`**.
- **Shared Contract Package**: `@route-planner/shared` ensures identical Zod request/response validation and trip-naming formatting (`dd-mm-yy HH:mm`) across both frontend and backend.

### Database Schema Overview

Defined in [apps/api/prisma/schema.prisma](apps/api/prisma/schema.prisma):

- **Identity & Sessions**: `User`, `RefreshToken`, `PasswordResetToken`, `OtpChallenge`, `WebPushSubscription`
- **Trip Planning**: `Trip` (`PLANNED` | `IN_PROGRESS` | `COMPLETED`), `TripCollaborator` (`VIEWER` | `EDITOR`), `TripDay` (planned vs. actual stops & checkpoint timestamps)
- **Journaling & Telemetry**: `AreaOfInterest`, `JournalEntry` (`TEXT` | `AUDIO` | `VIDEO`), `OdometerRecord` (`START` | `SEGMENT` | `END`)

### API Endpoints Overview

- **Health**: `GET /health`
- **Auth (`/api/auth/*`)**: `check-email`, `register`, `login`, `otp/request`, `otp/verify`, `google`, `refresh`, `logout`, `forgot-password`, `reset-password`, `me` (`GET`/`PATCH`), biometric challenge/verify
- **Trips (`/api/trips/*`)**: CRUD for trips, `POST /api/trips/routes` (alternatives), `POST /api/trips/:id/share`, `GET /api/trips/shared/:shareToken`, day checkpoint & reroute endpoints, `aoi` CRUD, `journal` CRUD, `POST /api/trips/:id/odometer`, `POST /api/trips/:id/end`
- **Places (`/api/places/*`)**: Autocomplete, place details, and reverse geocoding proxies
- **Dashboard (`/api/dashboard/*`)**: Year-scoped summary KPIs and trip timeline
- **Uploads (`/api/uploads/*`)**: Multipart media upload, authenticated `Range`-capable media streaming (`/api/uploads/media/:filename`), and Gemini Vision odometer extraction

---

## Getting Started

### Prerequisites

- **Node.js** `>= 20` and **pnpm** `9.x`
- **PostgreSQL** `16` and **Redis** `7` (or Docker / Docker Compose)
- **Google Maps API Key** (Maps JavaScript API, Places API, Routes/Directions API)
- **Gemini API Key** *(optional, for automated odometer image extraction; manual entry works as fallback)*

### Local Development

1. **Install dependencies**:
   ```bash
   pnpm install
   ```

2. **Configure environment variables**:
   Copy `.env.example` to `.env` and fill in your database URL, Redis URL, JWT secret, Google Maps API key, and optional Gemini API key / Google OAuth Client ID.

3. **Generate Prisma client & run migrations**:
   ```bash
   pnpm db:generate
   pnpm db:migrate
   ```

4. **Start both API (`:4000`) and Web (`:3000`) in development mode**:
   ```bash
   pnpm dev
   ```
   *(The `predev` script automatically runs `scripts/ensure-postgres.sh` before starting.)*

### Running Tests & Coverage

Run all workspace test suites (`shared`, `api`, `web`):

```bash
pnpm test
```

Generate V8 coverage reports in `coverage/`:

```bash
pnpm test:coverage
```

### Docker Compose Deployment

Launch the full stack (`postgres`, `redis`, `api`, `web` + persistent `uploads_data` volume) with a single command:

```bash
docker compose up --build -d
```

- Web UI: `http://localhost:3000`
- Fastify API: `http://localhost:4000`
