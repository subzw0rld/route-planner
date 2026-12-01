import { randomBytes } from 'node:crypto';
import type { Prisma, PrismaClient } from '@prisma/client';
import {
  formatTripName,
  type CreateAoiInput,
  type CreateJournalInput,
  type CreateTripInput,
  type EndTripOdometerInput,
  type ListTripsQuery,
  type RecordOdometerInput,
  type RerouteDayStopInput,
  type ShareTripInput,
  type UpdateAoiInput,
  type UpdateJournalInput,
  type UpdateTripDayInput,
  type UpdateTripInput,
} from '@route-planner/shared';
import type { CacheClient } from '../lib/redis.js';
import { AppError } from '../lib/errors.js';

export function toRouteSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export interface TripsServiceDeps {
  prisma: PrismaClient;
  cache: CacheClient;
}

export class TripsService {
  private readonly prisma: PrismaClient;
  private readonly cache: CacheClient;

  constructor(deps: TripsServiceDeps) {
    this.prisma = deps.prisma;
    this.cache = deps.cache;
  }

  private async assertTripAccess(tripId: string, userId: string, requireEditor = false) {
    const trip = await this.prisma.trip.findFirst({
      where: {
        id: tripId,
        OR: [
          { ownerId: userId },
          {
            collaborators: {
              some: requireEditor
                ? { userId, role: 'EDITOR' }
                : { userId },
            },
          },
        ],
      },
      include: {
        days: { orderBy: { dayNumber: 'asc' } },
        areasOfInterest: { orderBy: { createdAt: 'asc' } },
        journalEntries: { orderBy: { recordedAt: 'asc' } },
        odometerRecords: { orderBy: { capturedAt: 'desc' } },
        owner: {
          select: { id: true, name: true, username: true, email: true },
        },
        collaborators: {
          include: {
            user: {
              select: { id: true, name: true, username: true, email: true },
            },
          },
        },
      },
    });

    if (!trip) {
      throw new AppError('Trip not found or access denied', 404, 'TRIP_NOT_FOUND');
    }
    return trip;
  }

  async createTrip(userId: string, input: CreateTripInput) {
    const startedAt = input.startedAt ? new Date(input.startedAt) : new Date();
    const formattedName = formatTripName({
      customName: input.customName,
      originName: input.originName,
      destinationName: input.destinationName,
      date: startedAt,
    });

    const duplicate = await this.prisma.trip.findFirst({
      where: {
        formattedName: { equals: formattedName, mode: 'insensitive' },
      },
      select: { id: true },
    });
    if (duplicate) {
      throw new AppError(
        'A route with this name already exists. Please choose a unique route name.',
        409,
        'TRIP_NAME_EXISTS',
      );
    }

    const trip = await this.prisma.trip.create({
      data: {
        ownerId: userId,
        customName: input.customName?.trim() || null,
        formattedName,
        originName: input.originName.trim(),
        originLat: input.originLat,
        originLng: input.originLng,
        destinationName: input.destinationName.trim(),
        destinationLat: input.destinationLat,
        destinationLng: input.destinationLng,
        isMultiDay: input.isMultiDay,
        startedAt,
        selectedRoutePolyline: input.selectedRoutePolyline ?? null,
        selectedRouteMetadata: (input.selectedRouteMetadata ?? undefined) as
          | Prisma.InputJsonValue
          | undefined,
        totalDistanceKm: input.totalDistanceKm ?? 0,
        days: input.days.length
          ? {
              create: input.days.map((d) => ({
                dayNumber: d.dayNumber,
                plannedDate: new Date(d.plannedDate),
                plannedDestinationName: d.plannedDestinationName.trim(),
                plannedLat: d.plannedLat,
                plannedLng: d.plannedLng,
                notes: d.notes ?? null,
              })),
            }
          : undefined,
      },
      include: {
        days: { orderBy: { dayNumber: 'asc' } },
      },
    });

    await this.cache.delByPattern(`dashboard:${userId}:*`);
    return trip;
  }

  async listTrips(userId: string, query: ListTripsQuery = {}) {
    const yearFilter =
      query.year !== undefined
        ? {
            startedAt: {
              gte: new Date(Date.UTC(query.year, 0, 1, 0, 0, 0)),
              lt: new Date(Date.UTC(query.year + 1, 0, 1, 0, 0, 0)),
            },
          }
        : {};

    const searchFilter = query.q
      ? {
          OR: [
            { formattedName: { contains: query.q, mode: 'insensitive' as const } },
            { originName: { contains: query.q, mode: 'insensitive' as const } },
            { destinationName: { contains: query.q, mode: 'insensitive' as const } },
          ],
        }
      : {};

    return this.prisma.trip.findMany({
      where: {
        AND: [
          {
            OR: [
              { ownerId: userId },
              { collaborators: { some: { userId } } },
            ],
          },
          query.status ? { status: query.status } : {},
          yearFilter,
          searchFilter,
        ],
      },
      orderBy: { startedAt: 'desc' },
      include: {
        days: { orderBy: { dayNumber: 'asc' } },
        _count: {
          select: {
            areasOfInterest: true,
            journalEntries: true,
          },
        },
      },
    });
  }

  async getTrip(tripId: string, userId: string) {
    return this.assertTripAccess(tripId, userId, false);
  }

  async updateTrip(tripId: string, userId: string, input: UpdateTripInput) {
    const existing = await this.assertTripAccess(tripId, userId, true);

    const nextOriginName = input.originName ?? existing.originName;
    const nextDestinationName = input.destinationName ?? existing.destinationName;

    const nextFormattedName =
      input.customName !== undefined
        ? formatTripName({
            customName: input.customName,
            originName: nextOriginName,
            destinationName: nextDestinationName,
            date: existing.startedAt,
          })
        : undefined;

    if (nextFormattedName !== undefined) {
      const duplicate = await this.prisma.trip.findFirst({
        where: {
          id: { not: tripId },
          formattedName: { equals: nextFormattedName, mode: 'insensitive' },
        },
        select: { id: true },
      });
      if (duplicate) {
        throw new AppError(
          'A route with this name already exists. Please choose a unique route name.',
          409,
          'TRIP_NAME_EXISTS',
        );
      }
    }

    const updated = await this.prisma.trip.update({
      where: { id: tripId },
      data: {
        customName: input.customName !== undefined ? input.customName?.trim() || null : undefined,
        formattedName: nextFormattedName,
        originName: input.originName,
        originLat: input.originLat,
        originLng: input.originLng,
        destinationName: input.destinationName,
        destinationLat: input.destinationLat,
        destinationLng: input.destinationLng,
        isMultiDay: input.isMultiDay,
        status: input.status,
        selectedRoutePolyline: input.selectedRoutePolyline,
        selectedRouteMetadata:
          input.selectedRouteMetadata !== undefined
            ? ((input.selectedRouteMetadata ?? undefined) as Prisma.InputJsonValue | undefined)
            : undefined,
        totalDistanceKm: input.totalDistanceKm,
        days:
          input.isMultiDay === false
            ? { deleteMany: {} }
            : input.days !== undefined
              ? {
                  deleteMany: {},
                  create: input.days.map((d) => ({
                    dayNumber: d.dayNumber,
                    plannedDate: new Date(d.plannedDate),
                    plannedDestinationName: d.plannedDestinationName,
                    plannedLat: d.plannedLat,
                    plannedLng: d.plannedLng,
                    notes: d.notes,
                  })),
                }
              : undefined,
      },
    });

    await this.cache.delByPattern(`dashboard:${existing.ownerId}:*`);
    return updated;
  }

  async deleteTrip(tripId: string, userId: string) {
    const trip = await this.assertTripAccess(tripId, userId, true);
    if (trip.ownerId !== userId) {
      throw new AppError('Only the trip owner can delete this trip', 403, 'FORBIDDEN');
    }

    await this.prisma.trip.delete({ where: { id: tripId } });
    await this.cache.delByPattern(`dashboard:${trip.ownerId}:*`);
    return { deleted: true, tripId };
  }

  async shareTrip(tripId: string, userId: string, input: ShareTripInput) {
    const trip = await this.assertTripAccess(tripId, userId, true);
    const shareToken = trip.shareToken ?? randomBytes(12).toString('hex');

    const updated = await this.prisma.trip.update({
      where: { id: tripId },
      data: { shareToken },
    });

    const effectiveToken = updated.shareToken ?? shareToken;
    await this.cache.set(
      `share:${effectiveToken}`,
      { tripId: updated.id, role: input.role ?? 'EDITOR' },
      7 * 24 * 60 * 60,
    );

    for (const rawEmail of input.collaboratorEmails ?? []) {
      const invitedEmail = rawEmail.trim().toLowerCase();
      const matchedUser = await this.prisma.user.findUnique({ where: { email: invitedEmail } });
      await this.prisma.tripCollaborator.upsert({
        where: {
          tripId_invitedEmail: { tripId, invitedEmail },
        },
        update: {
          role: input.role,
          userId: matchedUser?.id ?? null,
        },
        create: {
          tripId,
          invitedEmail,
          userId: matchedUser?.id ?? null,
          role: input.role,
        },
      });
    }

    return {
      shareToken: updated.shareToken,
      tripId: updated.id,
      routeSlug: toRouteSlug(trip.formattedName ?? updated.formattedName ?? ''),
    };
  }

  async joinTripByToken(userId: string, token: string) {
    const cached = await this.cache.get<{ tripId: string; role: 'VIEWER' | 'EDITOR' }>(
      `share:${token}`,
    );
    if (!cached) {
      throw new AppError('Share link is invalid or has expired', 404, 'SHARE_LINK_INVALID');
    }

    const trip = await this.prisma.trip.findUnique({
      where: { id: cached.tripId },
      select: { id: true, ownerId: true },
    });
    if (!trip) {
      throw new AppError('Trip not found', 404, 'TRIP_NOT_FOUND');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, name: true, phone: true },
    });
    if (!user) {
      throw new AppError('User not found', 404, 'USER_NOT_FOUND');
    }

    if (trip.ownerId !== userId) {
      const existingCollab = await this.prisma.tripCollaborator.findFirst({
        where: { tripId: trip.id, userId },
      });
      if (!existingCollab) {
        const invitedEmail = (user.email ?? user.phone ?? user.id).trim().toLowerCase();
        await this.prisma.tripCollaborator.upsert({
          where: {
            tripId_invitedEmail: { tripId: trip.id, invitedEmail },
          },
          update: {
            userId,
            role: cached.role,
          },
          create: {
            tripId: trip.id,
            userId,
            invitedEmail,
            role: cached.role,
          },
        });
      }
    }

    return { tripId: trip.id, joined: true };
  }

  async getSharedTrip(shareToken: string) {
    const trip = await this.prisma.trip.findUnique({
      where: { shareToken },
      include: {
        days: { orderBy: { dayNumber: 'asc' } },
        areasOfInterest: { orderBy: { createdAt: 'asc' } },
        journalEntries: { orderBy: { recordedAt: 'asc' } },
      },
    });

    if (!trip) {
      throw new AppError('Shared route not found', 404, 'SHARED_TRIP_NOT_FOUND');
    }

    return trip;
  }

  async updateTripDay(
    tripId: string,
    dayId: string,
    userId: string,
    input: UpdateTripDayInput,
  ) {
    await this.assertTripAccess(tripId, userId, true);
    const day = await this.prisma.tripDay.findFirst({ where: { id: dayId, tripId } });
    if (!day) {
      throw new AppError('Trip day not found', 404, 'TRIP_DAY_NOT_FOUND');
    }

    return this.prisma.tripDay.update({
      where: { id: dayId },
      data: {
        plannedDate: input.plannedDate ? new Date(input.plannedDate) : undefined,
        plannedDestinationName: input.plannedDestinationName?.trim(),
        plannedLat: input.plannedLat,
        plannedLng: input.plannedLng,
        notes: input.notes !== undefined ? input.notes : undefined,
      },
    });
  }

  async deleteTripDay(tripId: string, dayId: string, userId: string) {
    await this.assertTripAccess(tripId, userId, true);
    const day = await this.prisma.tripDay.findFirst({ where: { id: dayId, tripId } });
    if (!day) {
      throw new AppError('Trip day not found', 404, 'TRIP_DAY_NOT_FOUND');
    }

    await this.prisma.tripDay.delete({ where: { id: dayId } });
    return { deleted: true, dayId };
  }

  async markDayCheckpoint(tripId: string, dayId: string, userId: string) {
    await this.assertTripAccess(tripId, userId, true);
    const day = await this.prisma.tripDay.findFirst({ where: { id: dayId, tripId } });
    if (!day) {
      throw new AppError('Trip day not found', 404, 'TRIP_DAY_NOT_FOUND');
    }

    return this.prisma.tripDay.update({
      where: { id: dayId },
      data: {
        isDestinationReached: true,
        checkpointReachedAt: new Date(),
      },
    });
  }

  async rerouteDayStop(
    tripId: string,
    dayId: string,
    userId: string,
    input: RerouteDayStopInput,
  ) {
    await this.assertTripAccess(tripId, userId, true);

    return this.prisma.$transaction(async (tx) => {
      const currentDay = await tx.tripDay.findFirst({ where: { id: dayId, tripId } });
      if (!currentDay) {
        throw new AppError('Trip day not found', 404, 'TRIP_DAY_NOT_FOUND');
      }

      const subsequentDays = await tx.tripDay.findMany({
        where: { tripId, dayNumber: { gt: currentDay.dayNumber } },
        orderBy: { dayNumber: 'desc' },
      });

      const oneDayMs = 24 * 60 * 60 * 1000;
      for (const day of subsequentDays) {
        await tx.tripDay.update({
          where: { id: day.id },
          data: {
            dayNumber: day.dayNumber + 1,
            plannedDate: new Date(day.plannedDate.getTime() + oneDayMs),
          },
        });
      }

      const updatedCurrentDay = await tx.tripDay.update({
        where: { id: currentDay.id },
        data: {
          actualStopName: input.actualStopName.trim(),
          actualStopLat: input.actualStopLat,
          actualStopLng: input.actualStopLng,
          isDestinationReached: true,
          checkpointReachedAt: new Date(),
          notes: input.notes ?? currentDay.notes,
        },
      });

      const nextDate = input.nextDayPlannedDate
        ? new Date(input.nextDayPlannedDate)
        : new Date(currentDay.plannedDate.getTime() + oneDayMs);

      const nextDestinationName =
        input.nextDayDestinationName?.trim() || currentDay.plannedDestinationName;
      const nextLat = input.nextDayLat ?? currentDay.plannedLat;
      const nextLng = input.nextDayLng ?? currentDay.plannedLng;

      const nextDay = await tx.tripDay.create({
        data: {
          tripId,
          dayNumber: currentDay.dayNumber + 1,
          plannedDate: nextDate,
          plannedDestinationName: nextDestinationName,
          plannedLat: nextLat,
          plannedLng: nextLng,
          notes: `Rescheduled from Day ${currentDay.dayNumber} stop (${input.actualStopName.trim()})`,
        },
      });

      return { currentDay: updatedCurrentDay, nextDay };
    });
  }

  async addAreaOfInterest(tripId: string, userId: string, input: CreateAoiInput) {
    await this.assertTripAccess(tripId, userId, true);
    return this.prisma.areaOfInterest.create({
      data: {
        tripId,
        userId,
        title: input.title.trim(),
        comment: input.comment.trim(),
        latitude: input.latitude,
        longitude: input.longitude,
      },
    });
  }

  async updateAreaOfInterest(
    tripId: string,
    aoiId: string,
    userId: string,
    input: UpdateAoiInput,
  ) {
    await this.assertTripAccess(tripId, userId, true);
    const existing = await this.prisma.areaOfInterest.findFirst({ where: { id: aoiId, tripId } });
    if (!existing) {
      throw new AppError('Area of interest not found', 404, 'AOI_NOT_FOUND');
    }

    return this.prisma.areaOfInterest.update({
      where: { id: aoiId },
      data: {
        title: input.title?.trim(),
        comment: input.comment?.trim(),
        latitude: input.latitude,
        longitude: input.longitude,
      },
    });
  }

  async deleteAreaOfInterest(tripId: string, aoiId: string, userId: string) {
    await this.assertTripAccess(tripId, userId, true);
    const existing = await this.prisma.areaOfInterest.findFirst({ where: { id: aoiId, tripId } });
    if (!existing) {
      throw new AppError('Area of interest not found', 404, 'AOI_NOT_FOUND');
    }

    await this.prisma.areaOfInterest.delete({ where: { id: aoiId } });
    return { deleted: true, aoiId };
  }

  async addJournalEntry(tripId: string, userId: string, input: CreateJournalInput) {
    await this.assertTripAccess(tripId, userId, true);
    return this.prisma.journalEntry.create({
      data: {
        tripId,
        tripDayId: input.tripDayId ?? null,
        userId,
        type: input.type,
        textContent: input.textContent ?? null,
        mediaUrl: input.mediaUrl ?? null,
        latitude: input.latitude,
        longitude: input.longitude,
        recordedAt: input.recordedAt ? new Date(input.recordedAt) : new Date(),
      },
    });
  }

  async updateJournalEntry(
    tripId: string,
    journalId: string,
    userId: string,
    input: UpdateJournalInput,
  ) {
    await this.assertTripAccess(tripId, userId, true);
    const existing = await this.prisma.journalEntry.findFirst({ where: { id: journalId, tripId } });
    if (!existing) {
      throw new AppError('Journal entry not found', 404, 'JOURNAL_NOT_FOUND');
    }

    return this.prisma.journalEntry.update({
      where: { id: journalId },
      data: {
        tripDayId: input.tripDayId !== undefined ? input.tripDayId : undefined,
        textContent: input.textContent !== undefined ? input.textContent : undefined,
        latitude: input.latitude,
        longitude: input.longitude,
      },
    });
  }

  async deleteJournalEntry(tripId: string, journalId: string, userId: string) {
    await this.assertTripAccess(tripId, userId, true);
    const existing = await this.prisma.journalEntry.findFirst({ where: { id: journalId, tripId } });
    if (!existing) {
      throw new AppError('Journal entry not found', 404, 'JOURNAL_NOT_FOUND');
    }

    await this.prisma.journalEntry.delete({ where: { id: journalId } });
    return { deleted: true, journalId };
  }

  async recordOdometer(tripId: string, userId: string, input: RecordOdometerInput) {
    await this.assertTripAccess(tripId, userId, true);
    return this.prisma.odometerRecord.create({
      data: {
        tripId,
        tripDayId: input.tripDayId ?? null,
        userId,
        readingKind: input.readingKind ?? 'SEGMENT',
        label: input.label ?? null,
        imageUrl: input.imageUrl,
        extractedDistanceKm: input.distanceKm,
        extractedAvgFuel: input.avgFuelConsumption ?? null,
        latitude: input.latitude ?? null,
        longitude: input.longitude ?? null,
        rawExtraction: (input.rawExtraction ?? undefined) as Prisma.InputJsonValue | undefined,
        verifiedByUser: input.verifiedByUser ?? true,
      },
    });
  }

  async completeTripWithOdometer(
    tripId: string,
    userId: string,
    input: EndTripOdometerInput,
  ) {
    const trip = await this.assertTripAccess(tripId, userId, true);

    const result = await this.prisma.$transaction(async (tx) => {
      let computedDistanceKm = input.distanceKm;
      if (input.isTotalOdometer && tx.odometerRecord?.findFirst) {
        const startRecord = await tx.odometerRecord.findFirst({
          where: { tripId, readingKind: 'START' },
          orderBy: { capturedAt: 'asc' },
        });
        if (startRecord?.extractedDistanceKm != null) {
          computedDistanceKm = Math.max(0, Number((input.distanceKm - startRecord.extractedDistanceKm).toFixed(2)));
        }
      }

      const odometerRecord = await tx.odometerRecord.create({
        data: {
          tripId,
          tripDayId: input.tripDayId ?? null,
          userId,
          readingKind: 'END',
          imageUrl: input.imageUrl,
          extractedDistanceKm: computedDistanceKm,
          extractedAvgFuel: input.avgFuelConsumption,
          rawExtraction: (input.rawExtraction ?? undefined) as Prisma.InputJsonValue | undefined,
          verifiedByUser: input.verifiedByUser,
        },
      });

      const updatedTrip = await tx.trip.update({
        where: { id: tripId },
        data: {
          status: 'COMPLETED',
          endedAt: new Date(),
          totalDistanceKm: computedDistanceKm,
          avgFuelConsumption: input.avgFuelConsumption,
        },
      });

      return { trip: updatedTrip, odometerRecord };
    });

    await this.cache.delByPattern(`dashboard:${trip.ownerId}:*`);
    return result;
  }
}
