import { describe, expect, it, vi, beforeEach } from 'vitest';
import { RoutesService } from './routes.service.js';
import { PlacesService } from './places.service.js';
import { OdometerService } from './odometer.service.js';
import { DashboardService } from './dashboard.service.js';

describe('Feature: Routes Proxy, Places Proxy, Gemini Odometer Extraction & Dashboard Cache (BDD)', () => {
  describe('RoutesService', () => {
    it('returns unranked alternative routes via Google Routes API and caches them in Redis', async () => {
      const cacheStore = new Map<string, unknown>();
      const cache = {
        get: vi.fn(async (k: string) => cacheStore.get(k) ?? null),
        set: vi.fn(async (k: string, v: unknown) => {
          cacheStore.set(k, v);
        }),
      };
      const fetchMock = vi.fn(async () => ({
        ok: true,
        json: async () => ({
          routes: [
            {
              description: 'NH66 Coastal Highway',
              distanceMeters: 210000,
              duration: '14400s',
              polyline: { encodedPolyline: 'abc_poly_1' },
            },
            {
              description: 'SH4 Ghat Route',
              distanceMeters: 195000,
              duration: '16200s',
              polyline: { encodedPolyline: 'abc_poly_2' },
            },
          ],
        }),
      }));

      const service = new RoutesService({
        apiKey: 'test-maps-key',
        cache: cache as never,
        fetchFn: fetchMock as never,
      });

      const input = {
        origin: { lat: 19.076, lng: 72.8777 },
        destination: { lat: 16.9902, lng: 73.312 },
        waypoints: [{ lat: 17.5323, lng: 73.5177 }],
      };

      const first = await service.computeRoutes(input);
      expect(first.routes).toHaveLength(2);
      expect(first.routes[0].isRecommended).toBeUndefined();
      expect(first.cached).toBe(false);

      const second = await service.computeRoutes(input);
      expect(second.cached).toBe(true);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('throws 503 if GOOGLE_MAPS_API_KEY is missing and 502 if upstream fails', async () => {
      const cache = { get: vi.fn(async () => null), set: vi.fn() };
      const unconfigured = new RoutesService({ apiKey: '', cache: cache as never });
      await expect(
        unconfigured.computeRoutes({
          origin: { lat: 19, lng: 72 },
          destination: { lat: 18, lng: 73 },
          waypoints: [],
        }),
      ).rejects.toMatchObject({ statusCode: 503 });

      const failingFetch = vi.fn(async () => ({
        ok: false,
        status: 400,
        text: async () => 'Invalid key',
      }));
      const failingService = new RoutesService({
        apiKey: 'bad',
        cache: cache as never,
        fetchFn: failingFetch as never,
      });
      await expect(
        failingService.computeRoutes({
          origin: { lat: 19, lng: 72 },
          destination: { lat: 18, lng: 73 },
          waypoints: [],
        }),
      ).rejects.toMatchObject({ statusCode: 502 });

      const emptyFetch = vi.fn(async () => ({
        ok: true,
        json: async () => ({ routes: [{}] }),
      }));
      const emptyService = new RoutesService({
        apiKey: 'ok',
        cache: cache as never,
        fetchFn: emptyFetch as never,
      });
      const fallbackRes = await emptyService.computeRoutes({
        origin: { lat: 19, lng: 72 },
        destination: { lat: 18, lng: 73 },
        waypoints: [],
      });
      expect(fallbackRes.routes[0].description).toBe('Route Option 1');
      expect(fallbackRes.routes[0].distanceMeters).toBe(0);
      expect(fallbackRes.routes[0].durationSeconds).toBe(0);
    });
  });

  describe('PlacesService', () => {
    it('proxies autocomplete, place details, and reverse geocoding with Redis cache', async () => {
      const cacheStore = new Map<string, unknown>();
      const cache = {
        get: vi.fn(async (k: string) => cacheStore.get(k) ?? null),
        set: vi.fn(async (k: string, v: unknown) => {
          cacheStore.set(k, v);
        }),
      };

      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            suggestions: [
              {
                placePrediction: {
                  placeId: 'pid-1',
                  text: { text: 'Mumbai, Maharashtra, India' },
                  structuredFormat: {
                    mainText: { text: 'Mumbai' },
                    secondaryText: { text: 'Maharashtra, India' },
                  },
                },
              },
            ],
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            id: 'pid-1',
            displayName: { text: 'Mumbai' },
            formattedAddress: 'Mumbai, Maharashtra, India',
            location: { latitude: 19.076, longitude: 72.8777 },
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            results: [
              {
                formatted_address: 'Alibaug, Maharashtra',
                address_components: [{ long_name: 'Alibaug' }],
              },
            ],
          }),
        });

      const places = new PlacesService({
        apiKey: 'maps-key',
        cache: cache as never,
        fetchFn: fetchMock as never,
      });

      const ac1 = await places.autocomplete('Mumbai', 'sess-1');
      expect(ac1.cached).toBe(false);
      expect(ac1.suggestions[0].placeId).toBe('pid-1');
      const ac2 = await places.autocomplete('mumbai');
      expect(ac2.cached).toBe(true);

      const det1 = await places.getPlaceDetails('pid-1', 'sess-1');
      expect(det1.place.lat).toBe(19.076);
      const det2 = await places.getPlaceDetails('pid-1');
      expect(det2.cached).toBe(true);

      const rev1 = await places.reverseGeocode(18.6414, 72.8722);
      expect(rev1.name).toBe('Alibaug');
      const rev2 = await places.reverseGeocode(18.6414, 72.8722);
      expect(rev2.cached).toBe(true);
    });

    it('handles missing key, upstream errors, and missing coordinates', async () => {
      const cache = { get: vi.fn(async () => null), set: vi.fn() };
      const unconfigured = new PlacesService({ apiKey: '', cache: cache as never });
      await expect(unconfigured.autocomplete('Goa')).rejects.toMatchObject({ statusCode: 503 });

      const badFetch = vi.fn(async () => ({ ok: false, status: 403, text: async () => 'Denied' }));
      const badService = new PlacesService({ apiKey: 'k', cache: cache as never, fetchFn: badFetch as never });
      await expect(badService.autocomplete('Goa')).rejects.toMatchObject({ statusCode: 502 });
      await expect(badService.getPlaceDetails('pid')).rejects.toMatchObject({ statusCode: 502 });
      await expect(badService.reverseGeocode(15, 74)).rejects.toMatchObject({ statusCode: 502 });

      const noCoordFetch = vi.fn(async () => ({ ok: true, json: async () => ({ id: 'pid' }) }));
      const noCoordService = new PlacesService({ apiKey: 'k', cache: cache as never, fetchFn: noCoordFetch as never });
      await expect(noCoordService.getPlaceDetails('pid')).rejects.toMatchObject({ statusCode: 404 });

      const emptyRevFetch = vi.fn(async () => ({ ok: true, json: async () => ({ results: [] }) }));
      const emptyRevService = new PlacesService({ apiKey: 'k', cache: cache as never, fetchFn: emptyRevFetch as never });
      const fallback = await emptyRevService.reverseGeocode(15.12345, 74.12345);
      expect(fallback.name).toBe('15.1235, 74.1235');
    });
  });

  describe('OdometerService (Gemini Vision Extraction)', () => {
    it('extracts distanceKm and avgFuelConsumption from odometer photo using Gemini', async () => {
      const mockGenAi = {
        models: {
          generateContent: vi.fn(async () => ({
            text: '{"distanceKm": 245.8, "avgFuelConsumption": 17.6, "notes": "Clear LCD readout"}',
          })),
        },
      };
      const service = new OdometerService({
        apiKey: 'gemini-key',
        genAiClient: mockGenAi as never,
      });

      const result = await service.extractFromImageBuffer(
        Buffer.from('fake-image'),
        'image/jpeg',
      );
      expect(result.distanceKm).toBe(245.8);
      expect(result.avgFuelConsumption).toBe(17.6);
      expect(result.needsManualConfirmation).toBe(true);
    });

    it('falls back cleanly when Gemini returns non-JSON or throws', async () => {
      const nonJsonClient = {
        models: {
          generateContent: vi.fn(async () => ({ text: 'Unable to read numbers' })),
        },
      };
      const nonJsonService = new OdometerService({
        apiKey: 'gemini-key',
        genAiClient: nonJsonClient as never,
      });
      const res1 = await nonJsonService.extractFromImageBuffer(Buffer.from('img'), 'image/jpeg');
      expect(res1.distanceKm).toBeNull();

      const throwingClient = {
        models: {
          generateContent: vi.fn(async () => {
            throw new Error('Network timeout');
          }),
        },
      };
      const throwingService = new OdometerService({
        apiKey: 'gemini-key',
        genAiClient: throwingClient as never,
      });
      const res2 = await throwingService.extractFromImageBuffer(Buffer.from('img'), 'image/jpeg');
      expect(res2.avgFuelConsumption).toBeNull();

      const partialClient = {
        models: {
          generateContent: vi.fn(async () => ({ text: '{"distanceKm": "bad", "avgFuelConsumption": null}' })),
        },
      };
      const partialService = new OdometerService({
        apiKey: 'gemini-key',
        genAiClient: partialClient as never,
      });
      const res3 = await partialService.extractFromImageBuffer(Buffer.from('img'), 'image/jpeg');
      expect(res3.distanceKm).toBeNull();
      expect(res3.notes).toBe('Extracted via Gemini Vision');

      const emptyTextClient = {
        models: {
          generateContent: vi.fn(async () => ({ text: undefined })),
        },
      };
      const emptyService = new OdometerService({
        apiKey: 'gemini-key',
        genAiClient: emptyTextClient as never,
      });
      const res4 = await emptyService.extractFromImageBuffer(Buffer.from('img'), 'image/jpeg');
      expect(res4.distanceKm).toBeNull();

      const realKeyService = new OdometerService({ apiKey: 'dummy-key' });
      expect(realKeyService).toBeDefined();
    });

    it('gracefully handles unconfigured Gemini API key by returning manual entry prompt', async () => {
      const service = new OdometerService({ apiKey: '' });
      const result = await service.extractFromImageBuffer(
        Buffer.from('fake-image'),
        'image/jpeg',
      );
      expect(result.distanceKm).toBeNull();
      expect(result.avgFuelConsumption).toBeNull();
      expect(result.needsManualConfirmation).toBe(true);
    });
  });

  describe('DashboardService', () => {
    let prisma: {
      trip: { findMany: ReturnType<typeof vi.fn>; findFirst: ReturnType<typeof vi.fn> };
    };
    let cache: {
      get: ReturnType<typeof vi.fn>;
      set: ReturnType<typeof vi.fn>;
    };
    let dashboard: DashboardService;

    beforeEach(() => {
      prisma = {
        trip: {
          findMany: vi.fn(),
          findFirst: vi.fn(),
        },
      };
      cache = {
        get: vi.fn(async () => null),
        set: vi.fn(async () => {}),
      };
      dashboard = new DashboardService({ prisma: prisma as never, cache: cache as never });
    });

    it('aggregates COMPLETED trips with distance-weighted average fuel consumption and caches in Redis', async () => {
      prisma.trip.findMany.mockResolvedValueOnce([
        { id: 't1', totalDistanceKm: 100.0, avgFuelConsumption: 15.0 },
        { id: 't2', totalDistanceKm: 300.0, avgFuelConsumption: 19.0 },
        { id: 't3', totalDistanceKm: 50.0, avgFuelConsumption: null },
      ]);

      const summary = await dashboard.getSummary('u1', 2026);
      // (100*15 + 300*19) / 400 = 7200 / 400 = 18
      expect(prisma.trip.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ status: 'COMPLETED' }),
        }),
      );
      expect(summary).toEqual({
        year: 2026,
        totalTrips: 3,
        totalDistanceKm: 450,
        averageFuelConsumption: 18,
      });
      expect(cache.set).toHaveBeenCalledWith('dashboard:u1:2026', summary, 300);

      cache.get.mockResolvedValueOnce(summary);
      const cachedSummary = await dashboard.getSummary('u1', 2026);
      expect(cachedSummary).toEqual(summary);

      prisma.trip.findMany.mockResolvedValueOnce([]);
      const emptySummary = await dashboard.getSummary('u1', 2025);
      expect(emptySummary.averageFuelConsumption).toBeNull();

      prisma.trip.findFirst.mockResolvedValueOnce(null);
      await expect(dashboard.getTravelTimeline('missing', 'u1')).rejects.toMatchObject({
        statusCode: 404,
      });
    });

    it('returns unified chronological timelineItems across origin, checkpoints, AOIs, journals, odometer, and destination', async () => {
      prisma.trip.findFirst.mockResolvedValueOnce({
        id: 't1',
        formattedName: 'Mumbai - Pune 25-11-26 19:30',
        status: 'COMPLETED',
        selectedRoutePolyline: 'poly123',
        originName: 'Mumbai',
        originLat: 19.076,
        originLng: 72.8777,
        destinationName: 'Pune',
        destinationLat: 18.5204,
        destinationLng: 73.8567,
        startedAt: new Date('2026-11-25T08:00:00Z'),
        endedAt: new Date('2026-11-25T12:00:00Z'),
        totalDistanceKm: 155,
        avgFuelConsumption: 18.5,
        days: [
          {
            id: 'd1',
            dayNumber: 1,
            plannedDestinationName: 'Lonavala',
            actualStopName: null,
            plannedLat: 18.75,
            plannedLng: 73.4,
            actualStopLat: null,
            actualStopLng: null,
            notes: 'Reached stop',
            checkpointReachedAt: new Date('2026-11-25T09:30:00Z'),
          },
        ],
        areasOfInterest: [
          {
            id: 'a1',
            title: 'Valley View',
            comment: 'Great mist',
            latitude: 18.76,
            longitude: 73.38,
            createdAt: new Date('2026-11-25T09:45:00Z'),
          },
        ],
        odometerRecords: [
          {
            id: 'o1',
            readingKind: 'SEGMENT',
            label: 'Halfway',
            imageUrl: '/api/uploads/media/o1.jpg',
            extractedDistanceKm: 80,
            extractedAvgFuel: 19.0,
            latitude: null,
            longitude: null,
            capturedAt: new Date('2026-11-25T10:30:00Z'),
          },
        ],
        journalEntries: [
          {
            id: 'j1',
            type: 'TEXT',
            textContent: 'Started early',
            mediaUrl: null,
            latitude: 19.07,
            longitude: 72.88,
            recordedAt: new Date('2026-11-25T08:10:00Z'),
          },
          {
            id: 'j2',
            type: 'VIDEO',
            textContent: null,
            mediaUrl: '/api/uploads/media/ghat.mp4',
            latitude: 18.75,
            longitude: 73.4,
            recordedAt: new Date('2026-11-25T10:00:00Z'),
          },
        ],
      });

      const timeline = await dashboard.getTravelTimeline('t1', 'u1');
      expect(timeline.origin.name).toBe('Mumbai');
      expect(timeline.entries.map((e) => e.type)).toEqual(['TEXT', 'VIDEO']);
      expect(timeline.timelineItems.map((item) => item.kind)).toEqual([
        'ORIGIN',
        'JOURNAL',
        'CHECKPOINT',
        'AOI',
        'JOURNAL',
        'ODOMETER',
        'DESTINATION',
      ]);
    });
  });
});
