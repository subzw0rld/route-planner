import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { generateKeyPairSync, sign } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildApp } from './app.js';

function buildInMemoryCache() {
  const map = new Map<string, unknown>();
  return {
    get: async <T>(k: string) => (map.get(k) as T) ?? null,
    set: async (k: string, v: unknown) => {
      map.set(k, v);
    },
    del: async (k: string) => {
      map.delete(k);
    },
    delByPattern: async (pattern: string) => {
      const prefix = pattern.replace('*', '');
      for (const k of map.keys()) {
        if (k.startsWith(prefix)) map.delete(k);
      }
    },
    disconnect: async () => {},
  };
}

describe('Feature: Fastify HTTP API Integration (BDD)', () => {
  let tmpUploadDir: string;
  let authToken: string;
  let refreshToken: string;

  const users: Array<{
    id: string;
    email: string;
    username: string | null;
    passwordHash: string | null;
    googleId: string | null;
    name: string | null;
    avatarUrl: string | null;
    biometricDeviceId?: string | null;
    biometricPublicKey?: string | null;
  }> = [];

  const refreshTokens: Array<Record<string, unknown>> = [];
  const resetTokens: Array<Record<string, unknown>> = [];
  const pushSubs: Array<Record<string, unknown>> = [];
  const trips: Array<Record<string, unknown>> = [];
  const days: Array<Record<string, unknown>> = [];
  const aois: Array<Record<string, unknown>> = [];
  const journals: Array<Record<string, unknown>> = [];
  const odometers: Array<Record<string, unknown>> = [];

  const mockPrisma = {
    $transaction: async (cb: (tx: unknown) => unknown) => cb(mockPrisma),
    user: {
      findUnique: vi.fn(async ({ where }: { where: { email?: string; username?: string; id?: string } }) => {
        if (where.email) return users.find((u) => u.email === where.email) ?? null;
        if (where.username) return users.find((u) => u.username === where.username) ?? null;
        if (where.id) return users.find((u) => u.id === where.id) ?? null;
        return null;
      }),
      findFirst: vi.fn(async ({ where }: { where: { OR: Array<{ email?: string; username?: string; googleId?: string }> } }) => {
        return (
          users.find((u) =>
            where.OR.some(
              (cond) =>
                (cond.email && u.email === cond.email) ||
                (cond.username && u.username === cond.username) ||
                (cond.googleId && u.googleId === cond.googleId),
            ),
          ) ?? null
        );
      }),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const u = {
          id: `u-${users.length + 1}`,
          email: data.email as string,
          username: (data.username as string | null) ?? null,
          passwordHash: (data.passwordHash as string | null) ?? null,
          googleId: (data.googleId as string | null) ?? null,
          name: (data.name as string | null) ?? null,
          avatarUrl: (data.avatarUrl as string | null) ?? null,
        };
        users.push(u);
        return u;
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const u = users.find((x) => x.id === where.id)!;
        Object.assign(u, data);
        return u;
      }),
    },
    refreshToken: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const rt = { id: `rt-${refreshTokens.length + 1}`, revokedAt: null, ...data };
        refreshTokens.push(rt);
        return rt;
      }),
      findUnique: vi.fn(async ({ where }: { where: { tokenHash: string } }) => {
        const rt = refreshTokens.find((x) => x.tokenHash === where.tokenHash);
        if (!rt) return null;
        return { ...rt, user: users.find((u) => u.id === rt.userId) };
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const rt = refreshTokens.find((x) => x.id === where.id)!;
        Object.assign(rt, data);
        return rt;
      }),
      updateMany: vi.fn(async () => ({ count: 1 })),
    },
    passwordResetToken: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const prt = { id: `prt-${resetTokens.length + 1}`, usedAt: null, ...data };
        resetTokens.push(prt);
        return prt;
      }),
      findUnique: vi.fn(async ({ where }: { where: { tokenHash: string } }) => {
        return resetTokens.find((x) => x.tokenHash === where.tokenHash) ?? null;
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const prt = resetTokens.find((x) => x.id === where.id)!;
        Object.assign(prt, data);
        return prt;
      }),
    },
    webPushSubscription: {
      upsert: vi.fn(async ({ create }: { create: Record<string, unknown> }) => {
        const s = { id: `sub-${pushSubs.length + 1}`, ...create };
        pushSubs.push(s);
        return s;
      }),
    },
    trip: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const id = `t-${trips.length + 1}`;
        const createdDays = ((data.days as { create?: Array<Record<string, unknown>> } | undefined)?.create ?? []).map(
          (d, i) => {
            const day = { id: `d-${days.length + i + 1}`, tripId: id, isDestinationReached: false, ...d };
            days.push(day);
            return day;
          },
        );
        const trip = {
          id,
          ...data,
          status: 'PLANNED',
          shareToken: null,
          avgFuelConsumption: null,
          days: createdDays,
        };
        trips.push(trip);
        return trip;
      }),
      findMany: vi.fn(async () => trips),
      findFirst: vi.fn(async ({ where }: { where: { id: string } }) => {
        const t = trips.find((x) => x.id === where.id);
        if (!t) return null;
        return {
          ...t,
          days: days.filter((d) => d.tripId === t.id),
          areasOfInterest: aois.filter((a) => a.tripId === t.id),
          journalEntries: journals.filter((j) => j.tripId === t.id),
          odometerRecords: odometers.filter((o) => o.tripId === t.id),
          collaborators: [],
        };
      }),
      findUnique: vi.fn(async ({ where }: { where: { shareToken?: string } }) => {
        return trips.find((x) => x.shareToken === where.shareToken) ?? null;
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const t = trips.find((x) => x.id === where.id)!;
        for (const [k, v] of Object.entries(data)) {
          if (v !== undefined) t[k] = v;
        }
        return t;
      }),
      delete: vi.fn(async ({ where }: { where: { id: string } }) => {
        const idx = trips.findIndex((x) => x.id === where.id);
        const [removed] = trips.splice(idx, 1);
        return removed;
      }),
    },
    tripDay: {
      findFirst: vi.fn(async ({ where }: { where: { id: string; tripId: string } }) => {
        return days.find((d) => d.id === where.id && d.tripId === where.tripId) ?? null;
      }),
      findMany: vi.fn(async () => []),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const d = days.find((x) => x.id === where.id)!;
        for (const [k, v] of Object.entries(data)) {
          if (v !== undefined) d[k] = v;
        }
        return d;
      }),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const d = { id: `d-${days.length + 1}`, isDestinationReached: false, ...data };
        days.push(d);
        return d;
      }),
      delete: vi.fn(async ({ where }: { where: { id: string } }) => {
        const idx = days.findIndex((x) => x.id === where.id);
        const [removed] = days.splice(idx, 1);
        return removed;
      }),
    },
    tripCollaborator: {
      upsert: vi.fn(async () => ({ id: 'c1' })),
      updateMany: vi.fn(async () => ({ count: 0 })),
    },
    areaOfInterest: {
      findFirst: vi.fn(async ({ where }: { where: { id: string; tripId: string } }) => {
        return aois.find((a) => a.id === where.id && a.tripId === where.tripId) ?? null;
      }),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const a = { id: `aoi-${aois.length + 1}`, createdAt: new Date(), ...data };
        aois.push(a);
        return a;
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const a = aois.find((x) => x.id === where.id)!;
        for (const [k, v] of Object.entries(data)) {
          if (v !== undefined) a[k] = v;
        }
        return a;
      }),
      delete: vi.fn(async ({ where }: { where: { id: string } }) => {
        const idx = aois.findIndex((x) => x.id === where.id);
        const [removed] = aois.splice(idx, 1);
        return removed;
      }),
    },
    journalEntry: {
      findFirst: vi.fn(async ({ where }: { where: { id: string; tripId: string } }) => {
        return journals.find((j) => j.id === where.id && j.tripId === where.tripId) ?? null;
      }),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const j = { id: `j-${journals.length + 1}`, ...data };
        journals.push(j);
        return j;
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const j = journals.find((x) => x.id === where.id)!;
        for (const [k, v] of Object.entries(data)) {
          if (v !== undefined) j[k] = v;
        }
        return j;
      }),
      delete: vi.fn(async ({ where }: { where: { id: string } }) => {
        const idx = journals.findIndex((x) => x.id === where.id);
        const [removed] = journals.splice(idx, 1);
        return removed;
      }),
    },
    odometerRecord: {
      findFirst: vi.fn(async ({ where }: { where: { tripId: string; readingKind: string } }) => {
        return odometers.find((o) => o.tripId === where.tripId && o.readingKind === where.readingKind) ?? null;
      }),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const o = { id: `odo-${odometers.length + 1}`, capturedAt: new Date(), ...data };
        odometers.push(o);
        return o;
      }),
    },
  };

  let app: Awaited<ReturnType<typeof buildApp>>;
  const googleClientMock = {
    verifyIdToken: vi.fn(async () => ({
      getPayload: () => ({
        sub: 'google-sub-1',
        email: 'google-user@example.com',
        name: 'Google User',
      }),
    })),
  };

  beforeAll(async () => {
    tmpUploadDir = await fs.mkdtemp(path.join(os.tmpdir(), 'rp-api-test-'));
    app = await buildApp({
      config: {
        port: 4001,
        databaseUrl: 'postgresql://localhost/test',
        redisUrl: 'redis://localhost:6379',
        jwtSecret: 'test-secret',
        webOrigin: 'http://localhost:3000',
        googleMapsApiKey: 'mock-maps-key',
        googleClientId: 'mock-google-client',
        geminiApiKey: '',
        uploadDir: tmpUploadDir,
      },
      prisma: mockPrisma as never,
      cache: buildInMemoryCache(),
      googleClient: googleClientMock,
      routesService: {
        computeRoutes: vi.fn(async () => ({
          routes: [
            {
              routeId: 'route-1',
              description: 'Coastal Highway',
              distanceMeters: 150000,
              durationSeconds: 10800,
              encodedPolyline: 'poly123',
              waypoints: [],
            },
          ],
          cached: false,
        })),
      } as never,
      placesService: {
        autocomplete: vi.fn(async () => ({
          suggestions: [{ placeId: 'p1', primaryText: 'Mumbai', secondaryText: 'India', description: 'Mumbai, India' }],
          cached: false,
        })),
        getPlaceDetails: vi.fn(async () => ({
          place: { placeId: 'p1', name: 'Mumbai', formattedAddress: 'Mumbai, India', lat: 19.076, lng: 72.8777 },
          cached: false,
        })),
        reverseGeocode: vi.fn(async () => ({
          name: 'Mumbai',
          formattedAddress: 'Mumbai, India',
          lat: 19.076,
          lng: 72.8777,
          cached: false,
        })),
      } as never,
      odometerService: {
        extractFromImageBuffer: vi.fn(async () => ({
          distanceKm: 152.4,
          avgFuelConsumption: 18.5,
          notes: 'Extracted',
          needsManualConfirmation: true,
        })),
      } as never,
    });
  });

  afterAll(async () => {
    await app.close();
    await fs.rm(tmpUploadDir, { recursive: true, force: true });
  });

  it('serves health check and rejects unauthorized protected route access', async () => {
    const health = await app.inject({ method: 'GET', url: '/health' });
    expect(health.statusCode).toBe(200);
    expect(health.json()).toEqual({ status: 'ok' });

    const unauth = await app.inject({ method: 'GET', url: '/api/trips' });
    expect(unauth.statusCode).toBe(401);
  });

  it('handles email check, registration, login, refresh, password reset, me, and push subscribe', async () => {
    const emailFree = await app.inject({
      method: 'GET',
      url: '/api/auth/check-email?email=rider@example.com',
    });
    expect(emailFree.statusCode).toBe(200);
    expect(emailFree.json().available).toBe(true);

    const badReg = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { email: 'not-email', password: '123' },
    });
    expect(badReg.statusCode).toBe(400);
    expect(badReg.json().error).toBe('VALIDATION_ERROR');

    const reg = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: {
        email: 'rider@example.com',
        username: 'rider1',
        password: 'Password123!',
        name: 'Rider One',
      },
    });
    expect(reg.statusCode).toBe(201);
    authToken = reg.json().token;
    refreshToken = reg.json().refreshToken;

    const meRes = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: `Bearer ${authToken}` },
    });
    expect(meRes.statusCode).toBe(200);
    expect(meRes.json().user.email).toBe('rider@example.com');

    (mockPrisma as unknown as Record<string, unknown>).otpChallenge = {
      create: vi.fn().mockResolvedValue({ id: 'otp-http-1' }),
      findFirst: vi.fn(),
      update: vi.fn().mockResolvedValue({ id: 'otp-http-1' }),
    };
    const otpReq = await app.inject({
      method: 'POST',
      url: '/api/auth/otp/request',
      payload: { identifier: 'rider@example.com' },
    });
    expect(otpReq.statusCode).toBe(200);
    const devOtp = otpReq.json().devOtp as string;
    const otpCreateCall = ((mockPrisma as unknown as { otpChallenge: { create: ReturnType<typeof vi.fn> } }).otpChallenge.create.mock.calls[0][0].data);
    ((mockPrisma as unknown as { otpChallenge: { findFirst: ReturnType<typeof vi.fn> } }).otpChallenge.findFirst).mockResolvedValueOnce({
      id: 'otp-http-1',
      identifier: 'rider@example.com',
      channel: 'EMAIL',
      codeHash: otpCreateCall.codeHash,
      attempts: 0,
      expiresAt: new Date(Date.now() + 60_000),
      consumedAt: null,
    });
    const otpVerify = await app.inject({
      method: 'POST',
      url: '/api/auth/otp/verify',
      payload: { identifier: 'rider@example.com', code: devOtp },
    });
    expect(otpVerify.statusCode).toBe(200);
    expect(otpVerify.json().token).toBeTruthy();

    const pushRes = await app.inject({
      method: 'POST',
      url: '/api/auth/push/subscribe',
      headers: { authorization: `Bearer ${authToken}` },
      payload: {
        endpoint: 'https://push.example.com/1',
        keys: { p256dh: 'p1', auth: 'a1' },
      },
    });
    expect(pushRes.statusCode).toBe(201);

    const refreshRes = await app.inject({
      method: 'POST',
      url: '/api/auth/refresh',
      payload: { refreshToken },
    });
    expect(refreshRes.statusCode).toBe(200);
    authToken = refreshRes.json().token;
    refreshToken = refreshRes.json().refreshToken;

    const forgotRes = await app.inject({
      method: 'POST',
      url: '/api/auth/forgot-password',
      payload: { email: 'rider@example.com' },
    });
    expect(forgotRes.statusCode).toBe(200);
    const resetTok = forgotRes.json().resetToken as string;

    const resetRes = await app.inject({
      method: 'POST',
      url: '/api/auth/reset-password',
      payload: { token: resetTok, newPassword: 'NewPassword123!' },
    });
    expect(resetRes.statusCode).toBe(200);

    const emailTaken = await app.inject({
      method: 'GET',
      url: '/api/auth/check-email?email=rider@example.com',
    });
    expect(emailTaken.json().exists).toBe(true);

    const login = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { identifier: 'rider1', password: 'NewPassword123!' },
    });
    expect(login.statusCode).toBe(200);
    authToken = login.json().token;
    refreshToken = login.json().refreshToken;

    const logoutRes = await app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      payload: { refreshToken },
    });
    expect(logoutRes.statusCode).toBe(200);
  });

  it('proxies places, creates multi-day trip, reroutes, updates/deletes AOI/journal/day, logs 2-point odometer, ends trip, and updates dashboard', async () => {
    const acRes = await app.inject({
      method: 'GET',
      url: '/api/places/autocomplete?input=Mumbai',
      headers: { authorization: `Bearer ${authToken}` },
    });
    expect(acRes.statusCode).toBe(200);
    expect(acRes.json().suggestions).toHaveLength(1);

    const detRes = await app.inject({
      method: 'GET',
      url: '/api/places/details?placeId=p1',
      headers: { authorization: `Bearer ${authToken}` },
    });
    expect(detRes.statusCode).toBe(200);

    const revRes = await app.inject({
      method: 'GET',
      url: '/api/places/reverse?lat=19.076&lng=72.8777',
      headers: { authorization: `Bearer ${authToken}` },
    });
    expect(revRes.statusCode).toBe(200);

    const routeRes = await app.inject({
      method: 'POST',
      url: '/api/trips/routes/compute',
      headers: { authorization: `Bearer ${authToken}` },
      payload: {
        origin: { lat: 19.076, lng: 72.8777 },
        destination: { lat: 18.5204, lng: 73.8567 },
      },
    });
    expect(routeRes.statusCode).toBe(200);

    const tripRes = await app.inject({
      method: 'POST',
      url: '/api/trips',
      headers: { authorization: `Bearer ${authToken}` },
      payload: {
        originName: 'Mumbai',
        originLat: 19.076,
        originLng: 72.8777,
        destinationName: 'Goa',
        destinationLat: 15.2993,
        destinationLng: 74.124,
        isMultiDay: true,
        days: [
          {
            dayNumber: 1,
            plannedDate: '2026-11-26T08:00:00.000Z',
            plannedDestinationName: 'Ratnagiri',
            plannedLat: 16.9902,
            plannedLng: 73.312,
          },
        ],
      },
    });
    expect(tripRes.statusCode).toBe(201);
    const tripId = tripRes.json().trip.id as string;
    const dayId = tripRes.json().trip.days[0].id as string;

    const patchDayRes = await app.inject({
      method: 'PATCH',
      url: `/api/trips/${tripId}/days/${dayId}`,
      headers: { authorization: `Bearer ${authToken}` },
      payload: { notes: 'Morning start' },
    });
    expect(patchDayRes.statusCode).toBe(200);

    const shareRes = await app.inject({
      method: 'POST',
      url: `/api/trips/${tripId}/share`,
      headers: { authorization: `Bearer ${authToken}` },
      payload: { collaboratorEmails: ['buddy@example.com'], role: 'EDITOR' },
    });
    expect(shareRes.statusCode).toBe(200);
    const shareToken = shareRes.json().shareToken as string;

    const sharedFetch = await app.inject({
      method: 'GET',
      url: `/api/trips/shared/${shareToken}`,
    });
    expect(sharedFetch.statusCode).toBe(200);

    const rerouteRes = await app.inject({
      method: 'PATCH',
      url: `/api/trips/${tripId}/days/${dayId}/reroute-stop`,
      headers: { authorization: `Bearer ${authToken}` },
      payload: {
        actualStopName: 'Chiplun',
        actualStopLat: 17.5323,
        actualStopLng: 73.5177,
      },
    });
    expect(rerouteRes.statusCode).toBe(200);
    const nextDayId = rerouteRes.json().nextDay.id as string;

    const delDayRes = await app.inject({
      method: 'DELETE',
      url: `/api/trips/${tripId}/days/${nextDayId}`,
      headers: { authorization: `Bearer ${authToken}` },
    });
    expect(delDayRes.statusCode).toBe(200);

    const aoiRes = await app.inject({
      method: 'POST',
      url: `/api/trips/${tripId}/aoi`,
      headers: { authorization: `Bearer ${authToken}` },
      payload: {
        title: 'Waterfall Spot',
        comment: 'Hidden waterfall off NH66',
        latitude: 17.5,
        longitude: 73.5,
      },
    });
    expect(aoiRes.statusCode).toBe(201);
    const aoiId = aoiRes.json().areaOfInterest.id as string;

    const patchAoiRes = await app.inject({
      method: 'PATCH',
      url: `/api/trips/${tripId}/aoi/${aoiId}`,
      headers: { authorization: `Bearer ${authToken}` },
      payload: { title: 'Waterfall Viewpoint' },
    });
    expect(patchAoiRes.statusCode).toBe(200);

    const delAoiRes = await app.inject({
      method: 'DELETE',
      url: `/api/trips/${tripId}/aoi/${aoiId}`,
      headers: { authorization: `Bearer ${authToken}` },
    });
    expect(delAoiRes.statusCode).toBe(200);

    const journalRes = await app.inject({
      method: 'POST',
      url: `/api/trips/${tripId}/journal`,
      headers: { authorization: `Bearer ${authToken}` },
      payload: {
        type: 'TEXT',
        textContent: 'Reached Chiplun safely for the night.',
        latitude: 17.5323,
        longitude: 73.5177,
      },
    });
    expect(journalRes.statusCode).toBe(201);
    const journalId = journalRes.json().journalEntry.id as string;

    const patchJournalRes = await app.inject({
      method: 'PATCH',
      url: `/api/trips/${tripId}/journal/${journalId}`,
      headers: { authorization: `Bearer ${authToken}` },
      payload: { textContent: 'Updated journal text.' },
    });
    expect(patchJournalRes.statusCode).toBe(200);

    const odoSegRes = await app.inject({
      method: 'POST',
      url: `/api/trips/${tripId}/odometer`,
      headers: { authorization: `Bearer ${authToken}` },
      payload: {
        readingKind: 'SEGMENT',
        label: 'Point A to Point B',
        imageUrl: '/api/uploads/media/seg.jpg',
        distanceKm: 110,
        avgFuelConsumption: 19.4,
      },
    });
    expect(odoSegRes.statusCode).toBe(201);

    const endRes = await app.inject({
      method: 'POST',
      url: `/api/trips/${tripId}/end`,
      headers: { authorization: `Bearer ${authToken}` },
      payload: {
        imageUrl: '/api/uploads/media/odo.jpg',
        distanceKm: 220,
        avgFuelConsumption: 18.2,
        verifiedByUser: true,
      },
    });
    expect(endRes.statusCode).toBe(200);

    const summaryRes = await app.inject({
      method: 'GET',
      url: '/api/dashboard/summary',
      headers: { authorization: `Bearer ${authToken}` },
    });
    expect(summaryRes.statusCode).toBe(200);
    expect(summaryRes.json().totalTrips).toBe(1);
    expect(summaryRes.json().totalDistanceKm).toBe(220);

    const timelineRes = await app.inject({
      method: 'GET',
      url: `/api/dashboard/trips/${tripId}/timeline`,
      headers: { authorization: `Bearer ${authToken}` },
    });
    expect(timelineRes.statusCode).toBe(200);
    expect(timelineRes.json().entries).toHaveLength(1);
    expect(timelineRes.json().timelineItems.length).toBeGreaterThanOrEqual(3);

    const delJournalRes = await app.inject({
      method: 'DELETE',
      url: `/api/trips/${tripId}/journal/${journalId}`,
      headers: { authorization: `Bearer ${authToken}` },
    });
    expect(delJournalRes.statusCode).toBe(200);

    const delTripRes = await app.inject({
      method: 'DELETE',
      url: `/api/trips/${tripId}`,
      headers: { authorization: `Bearer ${authToken}` },
    });
    expect(delTripRes.statusCode).toBe(200);
  });

  it('handles multipart media & odometer uploads and authenticated HTTP Range streaming', async () => {
    const boundary = '----WebKitFormBoundaryTest123';
    const buildMultipart = (fieldName: string, filename: string, contentType: string, body: string) =>
      Buffer.from(
        `--${boundary}\r\n` +
          `Content-Disposition: form-data; name="${fieldName}"; filename="${filename}"\r\n` +
          `Content-Type: ${contentType}\r\n\r\n` +
          `${body}\r\n` +
          `--${boundary}--\r\n`,
      );

    const mediaRes = await app.inject({
      method: 'POST',
      url: '/api/uploads/media',
      headers: {
        authorization: `Bearer ${authToken}`,
        'content-type': `multipart/form-data; boundary=${boundary}`,
      },
      payload: buildMultipart('file', 'voice.mp3', 'audio/mpeg', '0123456789abcdef'),
    });
    expect(mediaRes.statusCode).toBe(201);
    const mediaUrl = mediaRes.json().url as string;
    expect(mediaUrl).toMatch(/^\/api\/uploads\/media\/.+\.mp3$/);

    const unauthMedia = await app.inject({ method: 'GET', url: mediaUrl });
    expect(unauthMedia.statusCode).toBe(401);

    const fullMedia = await app.inject({
      method: 'GET',
      url: `${mediaUrl}?token=${authToken}`,
    });
    expect(fullMedia.statusCode).toBe(200);
    expect(fullMedia.body).toBe('0123456789abcdef');

    const rangeMedia = await app.inject({
      method: 'GET',
      url: mediaUrl,
      headers: {
        authorization: `Bearer ${authToken}`,
        range: 'bytes=0-3',
      },
    });
    expect(rangeMedia.statusCode).toBe(206);
    expect(rangeMedia.headers['content-range']).toBe('bytes 0-3/16');
    expect(rangeMedia.body).toBe('0123');

    const suffixRange = await app.inject({
      method: 'GET',
      url: mediaUrl,
      headers: {
        authorization: `Bearer ${authToken}`,
        range: 'bytes=-4',
      },
    });
    expect(suffixRange.statusCode).toBe(206);
    expect(suffixRange.body).toBe('cdef');

    const badRange = await app.inject({
      method: 'GET',
      url: mediaUrl,
      headers: {
        authorization: `Bearer ${authToken}`,
        range: 'bytes=999-1000',
      },
    });
    expect(badRange.statusCode).toBe(416);

    const malformedRange = await app.inject({
      method: 'GET',
      url: mediaUrl,
      headers: {
        authorization: `Bearer ${authToken}`,
        range: 'bytes=-',
      },
    });
    expect(malformedRange.statusCode).toBe(416);

    const odoRes = await app.inject({
      method: 'POST',
      url: '/api/uploads/odometer',
      headers: {
        authorization: `Bearer ${authToken}`,
        'content-type': `multipart/form-data; boundary=${boundary}`,
      },
      payload: buildMultipart('file', 'odo.jpg', 'image/jpeg', 'fake-jpeg-bytes'),
    });
    expect(odoRes.statusCode).toBe(201);
    expect(odoRes.json().extraction.distanceKm).toBe(152.4);

    const badOdo = await app.inject({
      method: 'POST',
      url: '/api/uploads/odometer',
      headers: {
        authorization: `Bearer ${authToken}`,
        'content-type': `multipart/form-data; boundary=${boundary}`,
      },
      payload: buildMultipart('file', 'note.mp3', 'audio/mpeg', 'not-image'),
    });
    expect(badOdo.statusCode).toBe(415);

    const noFile = await app.inject({
      method: 'POST',
      url: '/api/uploads/media',
      headers: {
        authorization: `Bearer ${authToken}`,
        'content-type': `multipart/form-data; boundary=${boundary}`,
      },
      payload: `--${boundary}--\r\n`,
    });
    expect(noFile.statusCode).toBe(400);

    const noOdoFile = await app.inject({
      method: 'POST',
      url: '/api/uploads/odometer',
      headers: {
        authorization: `Bearer ${authToken}`,
        'content-type': `multipart/form-data; boundary=${boundary}`,
      },
      payload: `--${boundary}--\r\n`,
    });
    expect(noOdoFile.statusCode).toBe(400);
  });

  it('uses default service instances when optional dependencies are omitted and handles 500 errors', async () => {
    const defaultApp = await buildApp({
      config: {
        port: 4002,
        databaseUrl: 'postgresql://localhost/test',
        redisUrl: 'redis://localhost:6379',
        jwtSecret: 'test-secret',
        webOrigin: 'http://localhost:3000',
        googleMapsApiKey: '',
        googleClientId: '',
        geminiApiKey: '',
        uploadDir: tmpUploadDir,
      },
      prisma: {
        ...mockPrisma,
        trip: {
          ...mockPrisma.trip,
          findMany: vi.fn(async () => {
            throw new Error('DB connection lost');
          }),
        },
      } as never,
      cache: buildInMemoryCache(),
    });

    const errRes = await defaultApp.inject({
      method: 'GET',
      url: '/api/trips',
      headers: { authorization: `Bearer ${authToken}` },
    });
    expect(errRes.statusCode).toBe(500);
    expect(errRes.json().error).toBe('INTERNAL_SERVER_ERROR');
    await defaultApp.close();
  });

  it('supports Google OAuth, biometric auth, trip list/get/patch, and day checkpoint HTTP routes', async () => {
    const googleRes = await app.inject({
      method: 'POST',
      url: '/api/auth/google',
      payload: { idToken: 'google-token' },
    });
    expect(googleRes.statusCode).toBe(200);
    expect(googleRes.json().user.email).toBe('google-user@example.com');

    const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const pemPublic = publicKey.export({ type: 'spki', format: 'pem' }).toString();

    const bioReg = await app.inject({
      method: 'POST',
      url: '/api/auth/biometric/register',
      headers: { authorization: `Bearer ${authToken}` },
      payload: { deviceId: 'ios-1', publicKey: pemPublic },
    });
    expect(bioReg.statusCode).toBe(200);

    const bioChal = await app.inject({
      method: 'POST',
      url: '/api/auth/biometric/challenge',
      payload: { email: 'rider@example.com', deviceId: 'ios-1' },
    });
    expect(bioChal.statusCode).toBe(200);
    const challenge = bioChal.json().challenge as string;

    const sig = sign('sha256', Buffer.from(challenge), privateKey).toString('base64');
    const bioVer = await app.inject({
      method: 'POST',
      url: '/api/auth/biometric/verify',
      payload: {
        email: 'rider@example.com',
        deviceId: 'ios-1',
        challenge,
        signature: sig,
      },
    });
    expect(bioVer.statusCode).toBe(200);
    expect(bioVer.json().token).toBeTruthy();

    const createTripForPatch = await app.inject({
      method: 'POST',
      url: '/api/trips',
      headers: { authorization: `Bearer ${authToken}` },
      payload: {
        originName: 'Pune',
        originLat: 18.5204,
        originLng: 73.8567,
        destinationName: 'Satara',
        destinationLat: 17.6805,
        destinationLng: 74.0183,
        isMultiDay: true,
        days: [
          {
            dayNumber: 1,
            plannedDate: '2026-11-28T08:00:00.000Z',
            plannedDestinationName: 'Wai',
            plannedLat: 17.95,
            plannedLng: 73.89,
          },
        ],
      },
    });
    expect(createTripForPatch.statusCode).toBe(201);

    const listRes = await app.inject({
      method: 'GET',
      url: '/api/trips',
      headers: { authorization: `Bearer ${authToken}` },
    });
    expect(listRes.statusCode).toBe(200);
    const tripId = listRes.json().trips[0].id as string;

    const getRes = await app.inject({
      method: 'GET',
      url: `/api/trips/${tripId}`,
      headers: { authorization: `Bearer ${authToken}` },
    });
    expect(getRes.statusCode).toBe(200);
    const dayId = getRes.json().trip.days[0].id as string;

    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/api/trips/${tripId}`,
      headers: { authorization: `Bearer ${authToken}` },
      payload: { customName: 'Updated Coastal Drive' },
    });
    expect(patchRes.statusCode).toBe(200);

    const cpRes = await app.inject({
      method: 'POST',
      url: `/api/trips/${tripId}/days/${dayId}/checkpoint`,
      headers: { authorization: `Bearer ${authToken}` },
    });
    expect(cpRes.statusCode).toBe(200);
    expect(cpRes.json().day.isDestinationReached).toBe(true);
  });
});
