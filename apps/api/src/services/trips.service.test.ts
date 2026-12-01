import { describe, expect, it, vi, beforeEach } from 'vitest';
import { TripsService } from './trips.service.js';

function createMockPrisma() {
  const tx = {
    tripDay: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
      create: vi.fn(),
    },
    odometerRecord: {
      findFirst: vi.fn(),
      create: vi.fn(),
    },
    trip: {
      update: vi.fn(),
    },
  };

  return {
    $transaction: vi.fn(async (cb: (client: typeof tx) => unknown) => cb(tx)),
    _tx: tx,
    trip: {
      create: vi.fn(),
      findMany: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    tripDay: {
      findFirst: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    tripCollaborator: {
      findFirst: vi.fn(),
      upsert: vi.fn(),
    },
    user: {
      findUnique: vi.fn(),
    },
    areaOfInterest: {
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    journalEntry: {
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    odometerRecord: {
      create: vi.fn(),
    },
  };
}

function createMockCache() {
  return {
    get: vi.fn(),
    set: vi.fn(),
    del: vi.fn(),
    delByPattern: vi.fn(),
  };
}

describe('Feature: Trip Planning, Multi-Day Rerouting, AOI, Journal & Odometer (BDD)', () => {
  let prisma: ReturnType<typeof createMockPrisma>;
  let cache: ReturnType<typeof createMockCache>;
  let service: TripsService;

  beforeEach(() => {
    prisma = createMockPrisma();
    cache = createMockCache();
    service = new TripsService({ prisma: prisma as never, cache: cache as never });
  });

  describe('Scenario: Saving a trip enforces the dd-mm-yy HH:mm naming convention', () => {
    it('formats Origin - Destination when customName is omitted and invalidates dashboard cache', async () => {
      const startedAt = '2026-11-25T14:00:00.000Z';
      prisma.trip.create.mockImplementationOnce(async ({ data }) => ({ id: 't1', ...data }));

      const trip = await service.createTrip('u1', {
        originName: 'Mumbai',
        originLat: 19.076,
        originLng: 72.8777,
        destinationName: 'Pune',
        destinationLat: 18.5204,
        destinationLng: 73.8567,
        isMultiDay: false,
        startedAt,
        totalDistanceKm: 150,
        days: [],
      });

      expect(trip.formattedName).toMatch(/^Mumbai - Pune \d{2}-\d{2}-\d{2} \d{2}:\d{2}$/);
      expect(cache.delByPattern).toHaveBeenCalledWith('dashboard:u1:*');
    });

    it('appends dd-mm-yy HH:mm suffix even when customName is provided', async () => {
      prisma.trip.create.mockImplementationOnce(async ({ data }) => ({ id: 't2', ...data }));

      const trip = await service.createTrip('u1', {
        customName: 'Weekend Getaway',
        originName: 'Mumbai',
        originLat: 19.076,
        originLng: 72.8777,
        destinationName: 'Lonavala',
        destinationLat: 18.7557,
        destinationLng: 73.4091,
        isMultiDay: true,
        totalDistanceKm: 85,
        days: [
          {
            dayNumber: 1,
            plannedDate: '2026-11-26T08:00:00.000Z',
            plannedDestinationName: 'Khandala',
            plannedLat: 18.76,
            plannedLng: 73.37,
          },
        ],
      });

      expect(trip.formattedName).toMatch(/^Weekend Getaway \d{2}-\d{2}-\d{2} \d{2}:\d{2}$/);
      expect(prisma.trip.create.mock.calls[0][0].data.days.create).toHaveLength(1);
    });

    it('rejects duplicate formattedName on createTrip and updateTrip with 409 TRIP_NAME_EXISTS', async () => {
      prisma.trip.findFirst.mockResolvedValueOnce({ id: 'existing-trip' });

      await expect(
        service.createTrip('u1', {
          customName: 'Weekend Getaway',
          originName: 'Mumbai',
          originLat: 19.076,
          originLng: 72.8777,
          destinationName: 'Lonavala',
          destinationLat: 18.7557,
          destinationLng: 73.4091,
          isMultiDay: false,
          startedAt: '2026-11-25T14:00:00.000Z',
          totalDistanceKm: 85,
          days: [],
        }),
      ).rejects.toMatchObject({ statusCode: 409, code: 'TRIP_NAME_EXISTS' });

      prisma.trip.findFirst
        .mockResolvedValueOnce({
          id: 't1',
          ownerId: 'u1',
          originName: 'Mumbai',
          destinationName: 'Pune',
          startedAt: new Date('2026-11-25T14:00:00.000Z'),
        })
        .mockResolvedValueOnce({ id: 't2' });

      await expect(
        service.updateTrip('t1', 'u1', { customName: 'Duplicate Name' }),
      ).rejects.toMatchObject({ statusCode: 409, code: 'TRIP_NAME_EXISTS' });
    });
  });

  describe('Scenario: Multi-day trip checkpoint & unplanned stop rerouting', () => {
    it('pins checkpoint when planned day destination is reached', async () => {
      prisma.trip.findFirst.mockResolvedValueOnce({ id: 't1', ownerId: 'u1' });
      prisma.tripDay.findFirst.mockResolvedValueOnce({ id: 'd1', tripId: 't1', dayNumber: 1 });
      prisma.tripDay.update.mockResolvedValueOnce({
        id: 'd1',
        isDestinationReached: true,
        checkpointReachedAt: new Date(),
      });

      const day = await service.markDayCheckpoint('t1', 'd1', 'u1');
      expect(day.isDestinationReached).toBe(true);
    });

    it('reroutes stop, shifts subsequent dayNumbers and plannedDates, and supports revised next-day destination', async () => {
      prisma.trip.findFirst.mockResolvedValueOnce({ id: 't1', ownerId: 'u1' });
      prisma._tx.tripDay.findFirst.mockResolvedValueOnce({
        id: 'd1',
        tripId: 't1',
        dayNumber: 1,
        plannedDate: new Date('2026-11-26T08:00:00.000Z'),
        plannedDestinationName: 'Ratnagiri',
        plannedLat: 16.9902,
        plannedLng: 73.312,
        notes: 'Coastal drive',
      });
      prisma._tx.tripDay.findMany.mockResolvedValueOnce([
        { id: 'd2', dayNumber: 2, plannedDate: new Date('2026-11-27T08:00:00.000Z') },
      ]);
      prisma._tx.tripDay.update.mockResolvedValue({});
      prisma._tx.tripDay.create.mockResolvedValueOnce({
        id: 'd-new',
        dayNumber: 2,
        plannedDestinationName: 'Kankavli',
      });

      const res = await service.rerouteDayStop('t1', 'd1', 'u1', {
        actualStopName: 'Chiplun',
        actualStopLat: 17.5323,
        actualStopLng: 73.5177,
        nextDayDestinationName: 'Kankavli',
        nextDayLat: 16.2667,
        nextDayLng: 73.7,
      });

      expect(prisma._tx.tripDay.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'd2' },
          data: {
            dayNumber: 3,
            plannedDate: new Date('2026-11-28T08:00:00.000Z'),
          },
        }),
      );
      expect(res.nextDay.plannedDestinationName).toBe('Kankavli');
    });

    it('edits and deletes trip days cleanly', async () => {
      prisma.trip.findFirst.mockResolvedValue({ id: 't1', ownerId: 'u1' });
      prisma.tripDay.findFirst.mockResolvedValueOnce({ id: 'd1', tripId: 't1' });
      prisma.tripDay.update.mockResolvedValueOnce({ id: 'd1', plannedDestinationName: 'Goa' });
      const updated = await service.updateTripDay('t1', 'd1', 'u1', {
        plannedDestinationName: 'Goa',
        plannedDate: '2026-11-29T08:00:00.000Z',
        notes: null,
      });
      expect(updated.plannedDestinationName).toBe('Goa');

      prisma.tripDay.findFirst.mockResolvedValueOnce({ id: 'd1', tripId: 't1' });
      prisma.tripDay.delete.mockResolvedValueOnce({ id: 'd1' });
      expect(await service.deleteTripDay('t1', 'd1', 'u1')).toEqual({ deleted: true, dayId: 'd1' });

      prisma.tripDay.findFirst.mockResolvedValueOnce(null);
      await expect(service.updateTripDay('t1', 'missing', 'u1', {})).rejects.toMatchObject({ statusCode: 404 });

      prisma.tripDay.findFirst.mockResolvedValueOnce(null);
      await expect(service.deleteTripDay('t1', 'missing', 'u1')).rejects.toMatchObject({ statusCode: 404 });
    });
  });

  describe('Scenario: Sharing, AOI/Journal CRUD, Trip Deletion & Odometer (2-Point + End)', () => {
    it('shares trip with collaborators and exposes shared route by token', async () => {
      prisma.trip.findFirst.mockResolvedValueOnce({ id: 't1', ownerId: 'u1', shareToken: null });
      prisma.trip.update.mockResolvedValueOnce({ id: 't1', shareToken: 'share-abc' });
      prisma.user.findUnique.mockResolvedValueOnce({ id: 'u2', email: 'friend@example.com' });
      prisma.tripCollaborator.upsert.mockResolvedValueOnce({ id: 'c1' });

      const shared = await service.shareTrip('t1', 'u1', {
        collaboratorEmails: ['friend@example.com'],
        role: 'EDITOR',
      });
      expect(shared.shareToken).toBe('share-abc');

      prisma.trip.findUnique.mockResolvedValueOnce({ id: 't1', shareToken: 'share-abc' });
      const fetched = await service.getSharedTrip('share-abc');
      expect(fetched.id).toBe('t1');
    });

    it('generates link-only share token with routeSlug and lets authenticated users join via token', async () => {
      prisma.trip.findFirst.mockResolvedValueOnce({
        id: 't1',
        ownerId: 'u1',
        formattedName: 'Konkan Coast 28-11-26 07:30',
        shareToken: null,
      });
      prisma.trip.update.mockResolvedValueOnce({
        id: 't1',
        formattedName: 'Konkan Coast 28-11-26 07:30',
        shareToken: 'tok-link-1',
      });

      const shared = await service.shareTrip('t1', 'u1', {
        collaboratorEmails: [],
        role: 'EDITOR',
      });

      expect(shared).toEqual({
        shareToken: 'tok-link-1',
        tripId: 't1',
        routeSlug: 'konkan-coast-28-11-26-07-30',
      });
      expect(cache.set).toHaveBeenCalledWith(
        'share:tok-link-1',
        { tripId: 't1', role: 'EDITOR' },
        7 * 24 * 60 * 60,
      );

      // Join with valid cached token
      cache.get.mockResolvedValueOnce({ tripId: 't1', role: 'EDITOR' });
      prisma.trip.findUnique.mockResolvedValueOnce({ id: 't1', ownerId: 'u1' });
      prisma.user.findUnique.mockResolvedValueOnce({
        id: 'u2',
        email: 'friend@example.com',
        name: 'Friend',
        phone: null,
      });
      prisma.tripCollaborator.findFirst.mockResolvedValueOnce(null);
      prisma.tripCollaborator.upsert.mockResolvedValueOnce({ id: 'c2' });

      const joined = await service.joinTripByToken('u2', 'tok-link-1');
      expect(joined).toEqual({ tripId: 't1', joined: true });
      expect(prisma.tripCollaborator.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({
            tripId: 't1',
            userId: 'u2',
            invitedEmail: 'friend@example.com',
            role: 'EDITOR',
          }),
        }),
      );

      // Invalid/expired token throws 404
      cache.get.mockResolvedValueOnce(null);
      await expect(service.joinTripByToken('u2', 'expired-tok')).rejects.toMatchObject({
        statusCode: 404,
        code: 'SHARE_LINK_INVALID',
      });
    });

    it('creates, updates, and deletes Areas of Interest and Journal entries', async () => {
      prisma.trip.findFirst.mockResolvedValue({ id: 't1', ownerId: 'u1' });
      prisma.areaOfInterest.create.mockResolvedValueOnce({ id: 'aoi-1', title: 'Sunset Point' });
      prisma.areaOfInterest.findFirst.mockResolvedValueOnce({ id: 'aoi-1', tripId: 't1' });
      prisma.areaOfInterest.update.mockResolvedValueOnce({ id: 'aoi-1', title: 'Updated Point' });
      prisma.areaOfInterest.findFirst.mockResolvedValueOnce({ id: 'aoi-1', tripId: 't1' });
      prisma.areaOfInterest.delete.mockResolvedValueOnce({ id: 'aoi-1' });

      const aoi = await service.addAreaOfInterest('t1', 'u1', {
        title: 'Sunset Point',
        comment: 'Great cliffside view',
        latitude: 17.5,
        longitude: 73.5,
      });
      expect(aoi.id).toBe('aoi-1');
      const aoiUpd = await service.updateAreaOfInterest('t1', 'aoi-1', 'u1', { title: 'Updated Point' });
      expect(aoiUpd.title).toBe('Updated Point');
      expect(await service.deleteAreaOfInterest('t1', 'aoi-1', 'u1')).toEqual({ deleted: true, aoiId: 'aoi-1' });

      prisma.areaOfInterest.findFirst.mockResolvedValueOnce(null);
      await expect(service.updateAreaOfInterest('t1', 'missing', 'u1', {})).rejects.toMatchObject({ statusCode: 404 });
      prisma.areaOfInterest.findFirst.mockResolvedValueOnce(null);
      await expect(service.deleteAreaOfInterest('t1', 'missing', 'u1')).rejects.toMatchObject({ statusCode: 404 });

      prisma.journalEntry.create.mockResolvedValueOnce({ id: 'j-1', type: 'AUDIO' });
      prisma.journalEntry.findFirst.mockResolvedValueOnce({ id: 'j-1', tripId: 't1' });
      prisma.journalEntry.update.mockResolvedValueOnce({ id: 'j-1', textContent: 'Edited caption' });
      prisma.journalEntry.findFirst.mockResolvedValueOnce({ id: 'j-1', tripId: 't1' });
      prisma.journalEntry.delete.mockResolvedValueOnce({ id: 'j-1' });

      const journal = await service.addJournalEntry('t1', 'u1', {
        type: 'AUDIO',
        mediaUrl: '/api/uploads/media/note.m4a',
        latitude: 17.5,
        longitude: 73.5,
      });
      expect(journal.type).toBe('AUDIO');
      const journalUpd = await service.updateJournalEntry('t1', 'j-1', 'u1', { textContent: 'Edited caption' });
      expect(journalUpd.textContent).toBe('Edited caption');
      expect(await service.deleteJournalEntry('t1', 'j-1', 'u1')).toEqual({ deleted: true, journalId: 'j-1' });

      prisma.journalEntry.findFirst.mockResolvedValueOnce(null);
      await expect(service.updateJournalEntry('t1', 'missing', 'u1', {})).rejects.toMatchObject({ statusCode: 404 });
      prisma.journalEntry.findFirst.mockResolvedValueOnce(null);
      await expect(service.deleteJournalEntry('t1', 'missing', 'u1')).rejects.toMatchObject({ statusCode: 404 });
    });

    it('records 2-point segment odometer and computes total-odometer delta on trip end', async () => {
      prisma.trip.findFirst.mockResolvedValue({ id: 't1', ownerId: 'u1' });
      prisma.odometerRecord.create.mockResolvedValueOnce({
        id: 'odo-seg',
        readingKind: 'SEGMENT',
        extractedDistanceKm: 110,
      });

      const seg = await service.recordOdometer('t1', 'u1', {
        readingKind: 'SEGMENT',
        label: 'Mid-trip check',
        imageUrl: '/api/uploads/media/seg.jpg',
        distanceKm: 110,
        avgFuelConsumption: 19.4,
        verifiedByUser: true,
      });
      expect(seg.readingKind).toBe('SEGMENT');

      prisma._tx.odometerRecord.findFirst.mockResolvedValueOnce({
        id: 'odo-start',
        readingKind: 'START',
        extractedDistanceKm: 10000,
      });
      prisma._tx.odometerRecord.create.mockResolvedValueOnce({ id: 'odo-end' });
      prisma._tx.trip.update.mockResolvedValueOnce({
        id: 't1',
        status: 'COMPLETED',
        totalDistanceKm: 312.5,
        avgFuelConsumption: 19.2,
      });

      const res = await service.completeTripWithOdometer('t1', 'u1', {
        imageUrl: '/api/uploads/media/odo.jpg',
        distanceKm: 10312.5,
        avgFuelConsumption: 19.2,
        isTotalOdometer: true,
        verifiedByUser: true,
      });

      expect(prisma._tx.trip.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ totalDistanceKm: 312.5 }),
        }),
      );
      expect(res.trip.status).toBe('COMPLETED');
      expect(cache.delByPattern).toHaveBeenCalledWith('dashboard:u1:*');
    });

    it('lists with filters, deletes owned trips, and blocks collaborator deletion with 403', async () => {
      prisma.trip.findMany.mockResolvedValueOnce([{ id: 't1' }]);
      expect(await service.listTrips('u1', { status: 'COMPLETED', year: 2026, q: 'Goa' })).toHaveLength(1);

      prisma.trip.findFirst.mockResolvedValueOnce({ id: 't1', ownerId: 'u1' });
      prisma.trip.delete.mockResolvedValueOnce({ id: 't1' });
      expect(await service.deleteTrip('t1', 'u1')).toEqual({ deleted: true, tripId: 't1' });

      prisma.trip.findFirst.mockResolvedValueOnce({ id: 't1', ownerId: 'other-owner' });
      await expect(service.deleteTrip('t1', 'u1')).rejects.toMatchObject({ statusCode: 403 });

      prisma.trip.findFirst.mockResolvedValueOnce({
        id: 't1',
        ownerId: 'u1',
        originName: 'Mumbai',
        destinationName: 'Pune',
        startedAt: new Date('2026-11-25T14:00:00.000Z'),
      });
      expect((await service.getTrip('t1', 'u1')).id).toBe('t1');

      prisma.trip.findFirst.mockResolvedValueOnce({
        id: 't1',
        ownerId: 'u1',
        originName: 'Mumbai',
        destinationName: 'Pune',
        startedAt: new Date('2026-11-25T14:00:00.000Z'),
      });
      prisma.trip.update.mockResolvedValueOnce({ id: 't1', formattedName: 'Renamed 25-11-26 19:30' });
      const updated = await service.updateTrip('t1', 'u1', { customName: 'Renamed', status: 'IN_PROGRESS' });
      expect(updated.id).toBe('t1');

      prisma.trip.findFirst.mockResolvedValueOnce({
        id: 't1',
        ownerId: 'u1',
        originName: 'Mumbai',
        destinationName: 'Pune',
        startedAt: new Date('2026-11-25T14:00:00.000Z'),
      });
      prisma.trip.update.mockResolvedValueOnce({ id: 't1' });
      await service.updateTrip('t1', 'u1', {
        status: 'IN_PROGRESS',
        selectedRouteMetadata: null,
      });

      prisma.trip.findFirst.mockResolvedValueOnce({ id: 't1', ownerId: 'u1' });
      prisma._tx.tripDay.findFirst.mockResolvedValueOnce({
        id: 'd1',
        tripId: 't1',
        dayNumber: 1,
        plannedDate: new Date('2026-11-26T08:00:00.000Z'),
        plannedDestinationName: 'Ratnagiri',
        plannedLat: 16.99,
        plannedLng: 73.31,
        notes: null,
      });
      prisma._tx.tripDay.findMany.mockResolvedValueOnce([]);
      prisma._tx.tripDay.update.mockResolvedValueOnce({ id: 'd1' });
      prisma._tx.tripDay.create.mockResolvedValueOnce({ id: 'd2' });
      await service.rerouteDayStop('t1', 'd1', 'u1', {
        actualStopName: 'Stop',
        actualStopLat: 17,
        actualStopLng: 73,
        nextDayPlannedDate: '2026-11-27T09:00:00.000Z',
        notes: 'Heavy rain',
      });

      prisma.trip.findFirst.mockResolvedValueOnce(null);
      await expect(service.getTrip('missing', 'u1')).rejects.toMatchObject({ statusCode: 404 });

      prisma.trip.findUnique.mockResolvedValueOnce(null);
      await expect(service.getSharedTrip('bad-token')).rejects.toMatchObject({ statusCode: 404 });

      prisma.trip.findFirst.mockResolvedValueOnce({ id: 't1', ownerId: 'u1' });
      prisma.tripDay.findFirst.mockResolvedValueOnce(null);
      await expect(service.markDayCheckpoint('t1', 'bad-day', 'u1')).rejects.toMatchObject({
        statusCode: 404,
      });

      prisma.trip.findFirst.mockResolvedValueOnce({ id: 't1', ownerId: 'u1' });
      prisma._tx.tripDay.findFirst.mockResolvedValueOnce(null);
      await expect(
        service.rerouteDayStop('t1', 'bad-day', 'u1', {
          actualStopName: 'Stop',
          actualStopLat: 17,
          actualStopLng: 73,
        }),
      ).rejects.toMatchObject({ statusCode: 404 });
    });

    it('updates origin/destination and replaces day-wise stops on an existing trip', async () => {
      prisma.trip.findFirst
        .mockResolvedValueOnce({
          id: 't1',
          ownerId: 'u1',
          originName: 'Mumbai',
          destinationName: 'Goa',
          startedAt: new Date('2026-12-01T10:00:00Z'),
        })
        .mockResolvedValueOnce(null);
      prisma.trip.update.mockResolvedValueOnce({ id: 't1', isMultiDay: true });

      await service.updateTrip('t1', 'u1', {
        customName: null,
        originName: 'Pune',
        originLat: 18.5204,
        originLng: 73.8567,
        destinationName: 'Hampi',
        destinationLat: 15.335,
        destinationLng: 76.46,
        isMultiDay: true,
        days: [
          {
            dayNumber: 1,
            plannedDate: '2026-12-01T10:00:00.000Z',
            plannedDestinationName: 'Kolhapur',
            plannedLat: 16.705,
            plannedLng: 74.2433,
          },
        ],
      });

      expect(prisma.trip.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 't1' },
          data: expect.objectContaining({
            originName: 'Pune',
            destinationName: 'Hampi',
            isMultiDay: true,
            days: {
              deleteMany: {},
              create: [
                expect.objectContaining({
                  dayNumber: 1,
                  plannedDestinationName: 'Kolhapur',
                }),
              ],
            },
          }),
        }),
      );
    });
  });
});
