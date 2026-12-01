import type { PrismaClient } from '@prisma/client';
import type { CacheClient } from '../lib/redis.js';
import { AppError } from '../lib/errors.js';

export interface DashboardSummary {
  year: number;
  totalTrips: number;
  totalDistanceKm: number;
  averageFuelConsumption: number | null;
}

export interface TimelineItem {
  id: string;
  kind: 'ORIGIN' | 'CHECKPOINT' | 'AOI' | 'JOURNAL' | 'ODOMETER' | 'DESTINATION';
  timestamp: Date;
  title: string;
  subtitle?: string | null;
  journalType?: 'TEXT' | 'AUDIO' | 'VIDEO';
  mediaUrl?: string | null;
  lat: number;
  lng: number;
}

export interface DashboardServiceDeps {
  prisma: PrismaClient;
  cache: Pick<CacheClient, 'get' | 'set'>;
}

export class DashboardService {
  private readonly prisma: PrismaClient;
  private readonly cache: Pick<CacheClient, 'get' | 'set'>;

  constructor(deps: DashboardServiceDeps) {
    this.prisma = deps.prisma;
    this.cache = deps.cache;
  }

  async getSummary(userId: string, year = new Date().getFullYear()): Promise<DashboardSummary> {
    const cacheKey = `dashboard:${userId}:${year}`;
    const cached = await this.cache.get<DashboardSummary>(cacheKey);
    if (cached) return cached;

    const startOfYear = new Date(Date.UTC(year, 0, 1, 0, 0, 0));
    const endOfYear = new Date(Date.UTC(year + 1, 0, 1, 0, 0, 0));

    const trips = await this.prisma.trip.findMany({
      where: {
        ownerId: userId,
        status: 'COMPLETED',
        startedAt: {
          gte: startOfYear,
          lt: endOfYear,
        },
      },
      select: {
        id: true,
        totalDistanceKm: true,
        avgFuelConsumption: true,
      },
    });

    const totalDistanceKm = Number(
      trips.reduce((sum, trip) => sum + (trip.totalDistanceKm || 0), 0).toFixed(2),
    );

    const weightedTrips = trips.filter(
      (t): t is { id: string; totalDistanceKm: number; avgFuelConsumption: number } =>
        typeof t.avgFuelConsumption === 'number' &&
        t.avgFuelConsumption > 0 &&
        typeof t.totalDistanceKm === 'number' &&
        t.totalDistanceKm > 0,
    );

    let averageFuelConsumption: number | null = null;
    if (weightedTrips.length > 0) {
      const weightedSum = weightedTrips.reduce(
        (sum, t) => sum + t.avgFuelConsumption * t.totalDistanceKm,
        0,
      );
      const totalWeightedDistance = weightedTrips.reduce(
        (sum, t) => sum + t.totalDistanceKm,
        0,
      );
      averageFuelConsumption = Number((weightedSum / totalWeightedDistance).toFixed(2));
    }

    const summary: DashboardSummary = {
      year,
      totalTrips: trips.length,
      totalDistanceKm,
      averageFuelConsumption,
    };

    await this.cache.set(cacheKey, summary, 300);
    return summary;
  }

  async getTravelTimeline(tripId: string, userId: string) {
    const trip = await this.prisma.trip.findFirst({
      where: {
        id: tripId,
        OR: [{ ownerId: userId }, { collaborators: { some: { userId } } }],
      },
      include: {
        days: { orderBy: { dayNumber: 'asc' } },
        areasOfInterest: { orderBy: { createdAt: 'asc' } },
        journalEntries: { orderBy: { recordedAt: 'asc' } },
        odometerRecords: { orderBy: { capturedAt: 'asc' } },
      },
    });

    if (!trip) {
      throw new AppError('Trip not found', 404, 'TRIP_NOT_FOUND');
    }

    const timelineItems: TimelineItem[] = [
      {
        id: `origin-${trip.id}`,
        kind: 'ORIGIN',
        timestamp: trip.startedAt,
        title: `Departed ${trip.originName}`,
        subtitle: trip.formattedName,
        lat: trip.originLat,
        lng: trip.originLng,
      },
    ];

    for (const day of trip.days) {
      if (day.checkpointReachedAt) {
        timelineItems.push({
          id: `day-${day.id}`,
          kind: 'CHECKPOINT',
          timestamp: day.checkpointReachedAt,
          title: `Day ${day.dayNumber}: ${day.actualStopName || day.plannedDestinationName}`,
          subtitle: day.notes,
          lat: day.actualStopLat ?? day.plannedLat,
          lng: day.actualStopLng ?? day.plannedLng,
        });
      }
    }

    for (const aoi of trip.areasOfInterest) {
      timelineItems.push({
        id: `aoi-${aoi.id}`,
        kind: 'AOI',
        timestamp: aoi.createdAt,
        title: aoi.title,
        subtitle: aoi.comment,
        lat: aoi.latitude,
        lng: aoi.longitude,
      });
    }

    for (const entry of trip.journalEntries) {
      timelineItems.push({
        id: `journal-${entry.id}`,
        kind: 'JOURNAL',
        timestamp: entry.recordedAt,
        title: `${entry.type} Journal Entry`,
        subtitle: entry.textContent,
        journalType: entry.type,
        mediaUrl: entry.mediaUrl,
        lat: entry.latitude,
        lng: entry.longitude,
      });
    }

    for (const odo of trip.odometerRecords ?? []) {
      timelineItems.push({
        id: `odo-${odo.id}`,
        kind: 'ODOMETER',
        timestamp: odo.capturedAt,
        title: odo.label || `Odometer (${odo.readingKind})`,
        subtitle: `${odo.extractedDistanceKm ?? 0} km${odo.extractedAvgFuel ? ` • ${odo.extractedAvgFuel} km/L` : ''}`,
        mediaUrl: odo.imageUrl,
        lat: odo.latitude ?? trip.destinationLat,
        lng: odo.longitude ?? trip.destinationLng,
      });
    }

    timelineItems.sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());

    if (trip.endedAt) {
      timelineItems.push({
        id: `dest-${trip.id}`,
        kind: 'DESTINATION',
        timestamp: trip.endedAt,
        title: `Arrived at ${trip.destinationName}`,
        subtitle: `${trip.totalDistanceKm} km${trip.avgFuelConsumption ? ` • ${trip.avgFuelConsumption} km/L` : ''}`,
        lat: trip.destinationLat,
        lng: trip.destinationLng,
      });
    }

    return {
      tripId: trip.id,
      formattedName: trip.formattedName,
      status: trip.status,
      selectedRoutePolyline: trip.selectedRoutePolyline,
      startedAt: trip.startedAt,
      endedAt: trip.endedAt,
      origin: {
        name: trip.originName,
        lat: trip.originLat,
        lng: trip.originLng,
      },
      destination: {
        name: trip.destinationName,
        lat: trip.destinationLat,
        lng: trip.destinationLng,
      },
      days: trip.days,
      areasOfInterest: trip.areasOfInterest,
      odometerRecords: trip.odometerRecords ?? [],
      entries: trip.journalEntries.map((entry) => ({
        id: entry.id,
        type: entry.type,
        textContent: entry.textContent,
        mediaUrl: entry.mediaUrl,
        latitude: entry.latitude,
        longitude: entry.longitude,
        recordedAt: entry.recordedAt,
      })),
      timelineItems,
    };
  }
}
