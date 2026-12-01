export interface SafeUser {
  id: string;
  email: string;
  username: string | null;
  name: string | null;
  avatarUrl: string | null;
}

export interface RouteAlternative {
  routeId: string;
  description: string;
  distanceMeters: number;
  durationSeconds: number;
  encodedPolyline: string;
  waypoints: Array<{ lat: number; lng: number }>;
}

export interface TripDay {
  id: string;
  tripId: string;
  dayNumber: number;
  plannedDate: string;
  plannedDestinationName: string;
  plannedLat: number;
  plannedLng: number;
  actualStopName?: string | null;
  actualStopLat?: number | null;
  actualStopLng?: number | null;
  isDestinationReached: boolean;
  checkpointReachedAt?: string | null;
  notes?: string | null;
}

export interface AreaOfInterest {
  id: string;
  tripId: string;
  title: string;
  comment: string;
  latitude: number;
  longitude: number;
  createdAt: string;
}

export interface JournalEntry {
  id: string;
  tripId: string;
  tripDayId?: string | null;
  type: 'TEXT' | 'AUDIO' | 'VIDEO';
  textContent?: string | null;
  mediaUrl?: string | null;
  latitude: number;
  longitude: number;
  recordedAt: string;
}

export interface OdometerRecord {
  id: string;
  readingKind: 'START' | 'SEGMENT' | 'END';
  label?: string | null;
  imageUrl: string;
  extractedDistanceKm?: number | null;
  extractedAvgFuel?: number | null;
  latitude?: number | null;
  longitude?: number | null;
  capturedAt: string;
}

export interface Trip {
  id: string;
  ownerId: string;
  customName?: string | null;
  formattedName: string;
  originName: string;
  originLat: number;
  originLng: number;
  destinationName: string;
  destinationLat: number;
  destinationLng: number;
  isMultiDay: boolean;
  status: 'PLANNED' | 'IN_PROGRESS' | 'COMPLETED';
  selectedRoutePolyline?: string | null;
  selectedRouteMetadata?: {
    routeId: string;
    distanceMeters: number;
    durationSeconds: number;
    summary?: string;
    waypoints?: Array<{ lat: number; lng: number }>;
  } | null;
  shareToken?: string | null;
  totalDistanceKm: number;
  avgFuelConsumption?: number | null;
  startedAt: string;
  endedAt?: string | null;
  days?: TripDay[];
  areasOfInterest?: AreaOfInterest[];
  journalEntries?: JournalEntry[];
  odometerRecords?: OdometerRecord[];
  owner?: { id: string; name: string | null; username: string | null; email: string | null } | null;
  _count?: {
    areasOfInterest: number;
    journalEntries: number;
  };
}

export interface DashboardSummary {
  year: number;
  totalTrips: number;
  totalDistanceKm: number;
  averageFuelConsumption: number | null;
}

export interface TimelineItem {
  id: string;
  kind: 'ORIGIN' | 'CHECKPOINT' | 'AOI' | 'JOURNAL' | 'ODOMETER' | 'DESTINATION';
  timestamp: string;
  title: string;
  subtitle?: string | null;
  journalType?: 'TEXT' | 'AUDIO' | 'VIDEO';
  mediaUrl?: string | null;
  lat: number;
  lng: number;
}

export interface TravelTimeline {
  tripId: string;
  formattedName: string;
  status: 'PLANNED' | 'IN_PROGRESS' | 'COMPLETED';
  selectedRoutePolyline?: string | null;
  startedAt: string;
  endedAt?: string | null;
  origin: { name: string; lat: number; lng: number };
  destination: { name: string; lat: number; lng: number };
  days: TripDay[];
  areasOfInterest: AreaOfInterest[];
  odometerRecords: OdometerRecord[];
  entries: JournalEntry[];
  timelineItems: TimelineItem[];
}

export interface PlaceSuggestion {
  placeId: string;
  primaryText: string;
  secondaryText: string;
  description: string;
}

export function getApiBaseUrl(): string {
  return process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';
}

const TOKEN_KEY = 'rp_access_token';
const REFRESH_KEY = 'rp_refresh_token';

export function getStoredTokens(): { token: string | null; refreshToken: string | null } {
  if (typeof window === 'undefined') return { token: null, refreshToken: null };
  return {
    token: window.localStorage.getItem(TOKEN_KEY),
    refreshToken: window.localStorage.getItem(REFRESH_KEY),
  };
}

export function setStoredTokens(token: string, refreshToken?: string | null): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(TOKEN_KEY, token);
  if (refreshToken) {
    window.localStorage.setItem(REFRESH_KEY, refreshToken);
  }
}

export function clearStoredTokens(): void {
  if (typeof window === 'undefined') return;
  window.localStorage.removeItem(TOKEN_KEY);
  window.localStorage.removeItem(REFRESH_KEY);
}

export function buildMediaUrl(url: string | null | undefined): string {
  if (!url) return '';
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('blob:')) {
    return url;
  }
  const { token } = getStoredTokens();
  const base = `${getApiBaseUrl()}${url.startsWith('/') ? '' : '/'}${url}`;
  if (!token) return base;
  const sep = base.includes('?') ? '&' : '?';
  return `${base}${sep}token=${encodeURIComponent(token)}`;
}

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(message: string, status: number, code = 'API_ERROR') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function rawRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const { token } = getStoredTokens();
  const headers = new Headers(init.headers);
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(`${getApiBaseUrl()}${path}`, {
    ...init,
    headers,
  });

  if (res.status === 401 && path !== '/api/auth/refresh' && path !== '/api/auth/login') {
    const { refreshToken } = getStoredTokens();
    if (refreshToken) {
      const refreshRes = await fetch(`${getApiBaseUrl()}/api/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });
      if (refreshRes.ok) {
        const refreshed = (await refreshRes.json()) as { token: string; refreshToken: string };
        setStoredTokens(refreshed.token, refreshed.refreshToken);
        headers.set('Authorization', `Bearer ${refreshed.token}`);
        const retryRes = await fetch(`${getApiBaseUrl()}${path}`, { ...init, headers });
        if (retryRes.ok) {
          return retryRes.json() as Promise<T>;
        }
      } else {
        clearStoredTokens();
      }
    }
  }

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    let code = 'API_ERROR';
    try {
      const err = (await res.json()) as { message?: string; error?: string };
      if (err.message) message = err.message;
      if (err.error) code = err.error;
    } catch {
      // ignore non-json error body
    }
    throw new ApiError(message, res.status, code);
  }

  return res.json() as Promise<T>;
}

export const apiClient = {
  checkEmail: (email: string) =>
    rawRequest<{ email: string; exists: boolean; available: boolean }>(
      `/api/auth/check-email?email=${encodeURIComponent(email)}`,
    ),
  register: (payload: { email: string; username?: string; password: string; name?: string }) =>
    rawRequest<{ user: SafeUser; token: string; refreshToken: string }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  login: (payload: { identifier: string; password: string }) =>
    rawRequest<{ user: SafeUser; token: string; refreshToken: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  requestOtp: (identifier: string) =>
    rawRequest<{ sent: boolean; channel: 'EMAIL' | 'SMS'; identifier: string; devOtp?: string }>(
      '/api/auth/otp/request',
      {
        method: 'POST',
        body: JSON.stringify({ identifier }),
      },
    ),
  verifyOtp: (identifier: string, code: string) =>
    rawRequest<{ user: SafeUser; token: string; refreshToken: string }>('/api/auth/otp/verify', {
      method: 'POST',
      body: JSON.stringify({ identifier, code }),
    }),
  googleLogin: (idToken: string) =>
    rawRequest<{ user: SafeUser; token: string; refreshToken: string }>('/api/auth/google', {
      method: 'POST',
      body: JSON.stringify({ idToken }),
    }),
  forgotPassword: (email: string) =>
    rawRequest<{ accepted: boolean; resetToken?: string }>('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),
  resetPassword: (payload: { token: string; newPassword: string }) =>
    rawRequest<{ reset: boolean }>('/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  logout: (refreshToken: string) =>
    rawRequest<{ loggedOut: boolean }>('/api/auth/logout', {
      method: 'POST',
      body: JSON.stringify({ refreshToken }),
    }),
  updateProfile: (payload: { name: string }) =>
    rawRequest<{ user: SafeUser }>('/api/auth/me', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  getProfile: () => rawRequest<{ user: SafeUser }>('/api/auth/me'),
  getDashboardSummary: (year?: number) =>
    rawRequest<DashboardSummary>(
      year ? `/api/dashboard/summary?year=${year}` : '/api/dashboard/summary',
    ),
  getTravelTimeline: (tripId: string) =>
    rawRequest<TravelTimeline>(`/api/dashboard/trips/${encodeURIComponent(tripId)}/timeline`),
  listTrips: (params?: { status?: string; year?: number; q?: string }) => {
    const qs = new URLSearchParams();
    if (params?.status) qs.set('status', params.status);
    if (params?.year) qs.set('year', String(params.year));
    if (params?.q) qs.set('q', params.q);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return rawRequest<{ trips: Trip[] }>(`/api/trips${suffix}`);
  },
  getTrip: (id: string) => rawRequest<{ trip: Trip }>(`/api/trips/${encodeURIComponent(id)}`),
  createTrip: (payload: Record<string, unknown>) =>
    rawRequest<{ trip: Trip }>('/api/trips', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateTrip: (id: string, payload: Record<string, unknown>) =>
    rawRequest<{ trip: Trip }>(`/api/trips/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteTrip: (id: string) =>
    rawRequest<{ deleted: boolean; tripId: string }>(`/api/trips/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  computeRoutes: (payload: {
    origin: { lat: number; lng: number };
    destination: { lat: number; lng: number };
    waypoints?: Array<{ lat: number; lng: number }>;
  }) =>
    rawRequest<{ routes: RouteAlternative[]; cached: boolean }>('/api/trips/routes/compute', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  autocompletePlaces: (input: string, sessionToken?: string) => {
    const qs = new URLSearchParams({ input });
    if (sessionToken) qs.set('sessionToken', sessionToken);
    return rawRequest<{ suggestions: PlaceSuggestion[] }>(`/api/places/autocomplete?${qs.toString()}`);
  },
  getPlaceDetails: (placeId: string, sessionToken?: string) => {
    const qs = new URLSearchParams({ placeId });
    if (sessionToken) qs.set('sessionToken', sessionToken);
    return rawRequest<{
      place: { placeId: string; name: string; formattedAddress: string; lat: number; lng: number };
    }>(`/api/places/details?${qs.toString()}`);
  },
  reverseGeocode: (lat: number, lng: number) =>
    rawRequest<{ name: string; formattedAddress: string; lat: number; lng: number }>(
      `/api/places/reverse?lat=${lat}&lng=${lng}`,
    ),
  shareTrip: (id: string, payload: { collaboratorEmails?: string[]; role: 'VIEWER' | 'EDITOR' }) =>
    rawRequest<{ shareToken: string; tripId: string; routeSlug: string }>(
      `/api/trips/${encodeURIComponent(id)}/share`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),
  joinTripByToken: (token: string) =>
    rawRequest<{ tripId: string; joined: boolean }>(`/api/trips/join/${encodeURIComponent(token)}`, {
      method: 'POST',
    }),
  markDayCheckpoint: (tripId: string, dayId: string) =>
    rawRequest<{ day: TripDay }>(
      `/api/trips/${encodeURIComponent(tripId)}/days/${encodeURIComponent(dayId)}/checkpoint`,
      { method: 'POST' },
    ),
  rerouteDayStop: (tripId: string, dayId: string, payload: Record<string, unknown>) =>
    rawRequest<{ currentDay: TripDay; nextDay: TripDay }>(
      `/api/trips/${encodeURIComponent(tripId)}/days/${encodeURIComponent(dayId)}/reroute-stop`,
      { method: 'PATCH', body: JSON.stringify(payload) },
    ),
  addAoi: (tripId: string, payload: { title: string; comment: string; latitude: number; longitude: number }) =>
    rawRequest<{ areaOfInterest: AreaOfInterest }>(`/api/trips/${encodeURIComponent(tripId)}/aoi`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteAoi: (tripId: string, aoiId: string) =>
    rawRequest<{ deleted: boolean }>(
      `/api/trips/${encodeURIComponent(tripId)}/aoi/${encodeURIComponent(aoiId)}`,
      { method: 'DELETE' },
    ),
  addJournal: (tripId: string, payload: Record<string, unknown>) =>
    rawRequest<{ journalEntry: JournalEntry }>(`/api/trips/${encodeURIComponent(tripId)}/journal`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteJournal: (tripId: string, journalId: string) =>
    rawRequest<{ deleted: boolean }>(
      `/api/trips/${encodeURIComponent(tripId)}/journal/${encodeURIComponent(journalId)}`,
      { method: 'DELETE' },
    ),
  recordOdometer: (tripId: string, payload: Record<string, unknown>) =>
    rawRequest<{ odometerRecord: OdometerRecord }>(
      `/api/trips/${encodeURIComponent(tripId)}/odometer`,
      { method: 'POST', body: JSON.stringify(payload) },
    ),
  endTripWithOdometer: (tripId: string, payload: Record<string, unknown>) =>
    rawRequest<{ trip: Trip; odometerRecord: OdometerRecord }>(
      `/api/trips/${encodeURIComponent(tripId)}/end`,
      { method: 'POST', body: JSON.stringify(payload) },
    ),
  uploadMedia: (file: File | Blob, filename = 'recording.webm') => {
    const form = new FormData();
    form.append('file', file, filename);
    return rawRequest<{ filename: string; url: string; mimeType: string; sizeBytes: number }>(
      '/api/uploads/media',
      { method: 'POST', body: form },
    );
  },
  uploadOdometerImage: (file: File | Blob, filename = 'odometer.jpg') => {
    const form = new FormData();
    form.append('file', file, filename);
    return rawRequest<{
      imageUrl: string;
      extraction: {
        distanceKm: number | null;
        avgFuelConsumption: number | null;
        notes: string;
        needsManualConfirmation: boolean;
      };
    }>('/api/uploads/odometer', { method: 'POST', body: form });
  },
};
