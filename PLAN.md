# Route Planner

## Application Overview
I want a rich interactive custom map, which I would use while planning the route for my travels. Once I enter the Origin and the Destination, I can choose which route I would want to take and the map will not suggest me to take its most optimal route. I can save the route I have selected and share it with others planning the travel with me. I should be able to add areas of interest along with custom comments whenever I come across anything I want to add to the map while traveling.

---

## Confirmed Design Decisions & UI Direction

### Aesthetic & Theme
- **Visual Style**: Extremely rich, engaging, aesthetically pleasing interface (never plain or boring), with interactive map-synced storytelling.
- **Color Palette**: Crisp **white** surfaces paired with **sea green** and **lighter shades of blue / sky-teal** accents.
- **Tech Stack**: Next.js + TypeScript + Tailwind CSS + Shadcn UI (`apps/web`), Fastify + Prisma + PostgreSQL + Redis (`apps/api`), shared Zod schemas/helpers (`packages/shared`), and Expo React Native + TypeScript (`apps/mobile` in Release 2).

### Units & Measurements
- Distance is measured in **`km`**, speed in **`km/hr`**, and fuel economy / average shown on odometer in **`km/L`**.

### Architecture, Storage & Deployment
- **Redis** is used strictly for caching (route alternatives, Places/Geocoding responses, dashboard summaries) and short-lived auth/biometric challenges.
- **Media Storage**: Abstracted behind a `StorageProvider` interface defaulting to a **persistent disk volume** (`UPLOAD_DIR`) served behind Fastify authentication with HTTP `Range` streaming (with optional S3/MinIO adapter via env configuration).
- **Packaging**: Easy single-command remote server deployment via `docker-compose.yml` (`web`, `api`, `postgres`, `redis`, and persistent `uploads_data` volume).

---

## Features & Functionalities

### 1. Login & Signup
- Users can log in with **username/email + password** or **Google OAuth** (`idToken`).
- New user **Registration** checks email existence/availability in the database as part of validation.
- **Collaborator Invite Linking**: Pending `TripCollaborator` invites (matched by email) are automatically linked when a user signs up or logs in via Google.
- **Sessions**: Access + refresh token lifecycle and password reset support.
- **Mobile Biometrics** *(Release 2)*: Multi-device biometric enrollment (`UserBiometricDevice` table) with cryptographic challenge-verify.

### 2. Dashboard
The user Dashboard shows:
1. **Trip Details** *(calculated from `COMPLETED` trips only)*:
   - **Total Trips** in the selected/current year.
   - **Total Distance covered** (`km`).
   - **Average Fuel Consumption** (`km/L`), weighted by trip distance across trips with recorded fuel economy.
2. **Travel History**:
   - View, search, filter (by status/year), edit, and delete saved travels.
   - **Naming Rule**: Users may save a travel under a custom name; if omitted, it defaults to `Origin - Destination`. Every saved trip name is always suffixed with the date and time in **`dd-mm-yy HH:mm`** format (even when a custom name is provided).
3. **Travel Timeline**:
   - Rich chronological digital travel diary synced with the route map, showing **Origin -> Day Checkpoints -> Areas of Interest -> Journal Entries -> Destination**.
   - Notes support **text, audio, and video** (with distinct icons for each type), optional captions/photos, in-browser recording (`MediaRecorder`), and file uploads.
4. **Odometer Capture (Mid-Trip Segments & Trip End)**:
   - **Intermediate (2-point) capture**: Users can capture an odometer photo between any two points during an in-progress trip to record and inspect segment distance (`km`) and average fuel consumption (`km/L`) without ending the trip.
   - **Trip End**: At the end of the trip, the application prompts the user (Web Push / in-app prompt, and native push in mobile) to capture an odometer picture (with optional start-of-trip odometer photo for delta calculation), extracts distance and average via Gemini Vision with manual confirmation, and marks the trip `COMPLETED`.
   - **Multi-day notifications**: The application sends a notification/prompt when the user reaches each day's planned destination.

### 3. Plan a Trip
- **Custom Google Map**:
  - Uses `disableDefaultUI: true` (hides default Google Maps zoom, Street View, map-type, and fullscreen controls).
  - Keeps pan/zoom gestures, clicking alternate routes, and clicking the map to drop intermediate waypoints, Areas of Interest (AOIs), and journal pins.
- **Origin, Destination & Custom Waypoints**:
  - Places Autocomplete & Geocoding proxied via `apps/api` (cached in Redis).
  - Returns available route alternatives without highlighting or pushing an "optimal/recommended" route; users can also insert custom waypoints by search or map click.
- **Multi-Day Trips & Rerouting**:
  - Users can configure day-by-day planned destinations (`TripDay`), distinct from the final trip destination.
  - Once a day's destination is reached (via geofence or manual trigger), a **checkpoint flag** is pinned on the map.
  - If the user cannot reach the planned destination on a given day, the UI lets them mark their current stop-point as that day's actual stop, optionally revise the next day's planned destination (defaulting to the missed stop), and automatically shifts subsequent days forward.

### 4. Journal Entry & Areas of Interest (AOI)
- Users can drop **Areas of Interest** with a title and custom comment at any time while planning or traveling, plus edit or remove them.
- During travel, users can create **Journal Entries** (`TEXT`, `AUDIO`, or `VIDEO`) captured via in-browser recorder or upload, mapped to the travel route using GPS coordinates (or map pin) with type-specific route icons.

---

## Release Roadmap

### Release 1 — API Hardening, Next.js Web App (`apps/web`) & Docker Deployment
- **API Hardening (`apps/api`, `packages/shared`)**:
  - Places Autocomplete & Geocoding proxy endpoints (Redis-cached).
  - Auto-link pending `TripCollaborator` invites on register/Google login; add refresh token + password reset endpoints.
  - Add intermediate/segment odometer capture endpoint (`POST /api/trips/:id/odometer`) alongside `completeTripWithOdometer` (plus optional start odometer delta).
  - Enhance `rerouteDayStop` to accept optional `nextDayDestinationName/Lat/Lng` and shift subsequent `plannedDate`s cleanly.
  - Fix `DashboardService.getSummary` to count only `COMPLETED` trips and compute distance-weighted fuel average.
  - Add full edit/delete endpoints for `Trip`, `TripDay`, `AreaOfInterest`, and `JournalEntry`.
  - Refactor `LocalStorageService` behind `StorageProvider` with authenticated media access + HTTP `Range` streaming.
  - Maintain >=90% TDD/BDD test coverage in `coverage/`.
- **Web App (`apps/web`)**:
  - White + sea green + light sky-teal blue rich UI across Auth, Dashboard, Travel History, Interactive Route Planner, Live Trip / Multi-Day Tracker, and Interactive Travel Timeline.
  - Web Push & in-app checkpoint/Trip-End odometer prompts.
- **Deployment**:
  - Production `Dockerfile`s + `docker-compose.yml` (`web`, `api`, `postgres`, `redis`, `uploads_data` persistent volume).

### Release 2 — React Native Mobile App (`apps/mobile`)
- Expo + React Native + TypeScript app sharing `@route-planner/shared`.
- Refactor biometrics from single-device columns on `User` to a `UserBiometricDevice` table for multi-device biometric login.
- Native camera odometer capture, background GPS checkpoint geofencing, and FCM/APNs push notifications.
- Offline-first local capture queue for AOIs, audio/video/text journals, and odometer photos in low-connectivity regions with automatic sync.

### Future Releases (Parked / Post-Launch)
- **Public Sharing Privacy Controls** *(Parked until public launch)*: Gate `GET /api/trips/shared/:shareToken` so public links show Route + Days + AOIs only by default, with an explicit owner toggle to include personal Journal Entries.
- **AI Digital Travel Journal Enhancements** *(Strictly no route-optimization bias)*:
  - Gemini auto-transcription of Audio/Video journal entries.
  - AI-generated shareable trip diary summaries & highlights.
  - AI enrichment of user-spotted Areas of Interest (historical/local context from coordinates & title).
