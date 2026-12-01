import type { FastifyInstance } from 'fastify';
import {
  ComputeRoutesSchema,
  CreateAoiSchema,
  CreateJournalSchema,
  CreateTripSchema,
  EndTripOdometerSchema,
  ListTripsQuerySchema,
  RecordOdometerSchema,
  RerouteDayStopSchema,
  ShareTripSchema,
  UpdateAoiSchema,
  UpdateJournalSchema,
  UpdateTripDaySchema,
  UpdateTripSchema,
} from '@route-planner/shared';
import type { TripsService } from '../services/trips.service.js';
import type { RoutesService } from '../services/routes.service.js';

export function registerTripsRoutes(
  app: FastifyInstance,
  tripsService: TripsService,
  routesService: RoutesService,
) {
  app.post(
    '/api/trips/routes/compute',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const body = ComputeRoutesSchema.parse(request.body);
      const result = await routesService.computeRoutes(body);
      return reply.send(result);
    },
  );

  app.get('/api/trips/shared/:shareToken', async (request, reply) => {
    const { shareToken } = request.params as { shareToken: string };
    const trip = await tripsService.getSharedTrip(shareToken);
    return reply.send({ trip });
  });

  app.post('/api/trips', { preHandler: [app.authenticate] }, async (request, reply) => {
    const body = CreateTripSchema.parse(request.body);
    const trip = await tripsService.createTrip(request.user.sub, body);
    return reply.code(201).send({ trip });
  });

  app.get('/api/trips', { preHandler: [app.authenticate] }, async (request, reply) => {
    const query = ListTripsQuerySchema.parse(request.query);
    const trips = await tripsService.listTrips(request.user.sub, query);
    return reply.send({ trips });
  });

  app.get('/api/trips/:id', { preHandler: [app.authenticate] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const trip = await tripsService.getTrip(id, request.user.sub);
    return reply.send({ trip });
  });

  app.patch('/api/trips/:id', { preHandler: [app.authenticate] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = UpdateTripSchema.parse(request.body);
    const trip = await tripsService.updateTrip(id, request.user.sub, body);
    return reply.send({ trip });
  });

  app.delete('/api/trips/:id', { preHandler: [app.authenticate] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const result = await tripsService.deleteTrip(id, request.user.sub);
    return reply.send(result);
  });

  app.post('/api/trips/:id/share', { preHandler: [app.authenticate] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = ShareTripSchema.parse(request.body);
    const shared = await tripsService.shareTrip(id, request.user.sub, body);
    return reply.send(shared);
  });

  app.post(
    '/api/trips/join/:token',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const { token } = request.params as { token: string };
      const result = await tripsService.joinTripByToken(request.user.sub, token);
      return reply.send(result);
    },
  );

  app.patch(
    '/api/trips/:id/days/:dayId',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const { id, dayId } = request.params as { id: string; dayId: string };
      const body = UpdateTripDaySchema.parse(request.body);
      const day = await tripsService.updateTripDay(id, dayId, request.user.sub, body);
      return reply.send({ day });
    },
  );

  app.delete(
    '/api/trips/:id/days/:dayId',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const { id, dayId } = request.params as { id: string; dayId: string };
      const result = await tripsService.deleteTripDay(id, dayId, request.user.sub);
      return reply.send(result);
    },
  );

  app.post(
    '/api/trips/:id/days/:dayId/checkpoint',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const { id, dayId } = request.params as { id: string; dayId: string };
      const day = await tripsService.markDayCheckpoint(id, dayId, request.user.sub);
      return reply.send({ day });
    },
  );

  app.patch(
    '/api/trips/:id/days/:dayId/reroute-stop',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const { id, dayId } = request.params as { id: string; dayId: string };
      const body = RerouteDayStopSchema.parse(request.body);
      const result = await tripsService.rerouteDayStop(id, dayId, request.user.sub, body);
      return reply.send(result);
    },
  );

  app.post('/api/trips/:id/aoi', { preHandler: [app.authenticate] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = CreateAoiSchema.parse(request.body);
    const areaOfInterest = await tripsService.addAreaOfInterest(id, request.user.sub, body);
    return reply.code(201).send({ areaOfInterest });
  });

  app.patch(
    '/api/trips/:id/aoi/:aoiId',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const { id, aoiId } = request.params as { id: string; aoiId: string };
      const body = UpdateAoiSchema.parse(request.body);
      const areaOfInterest = await tripsService.updateAreaOfInterest(
        id,
        aoiId,
        request.user.sub,
        body,
      );
      return reply.send({ areaOfInterest });
    },
  );

  app.delete(
    '/api/trips/:id/aoi/:aoiId',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const { id, aoiId } = request.params as { id: string; aoiId: string };
      const result = await tripsService.deleteAreaOfInterest(id, aoiId, request.user.sub);
      return reply.send(result);
    },
  );

  app.post(
    '/api/trips/:id/journal',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const body = CreateJournalSchema.parse(request.body);
      const journalEntry = await tripsService.addJournalEntry(id, request.user.sub, body);
      return reply.code(201).send({ journalEntry });
    },
  );

  app.patch(
    '/api/trips/:id/journal/:journalId',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const { id, journalId } = request.params as { id: string; journalId: string };
      const body = UpdateJournalSchema.parse(request.body);
      const journalEntry = await tripsService.updateJournalEntry(
        id,
        journalId,
        request.user.sub,
        body,
      );
      return reply.send({ journalEntry });
    },
  );

  app.delete(
    '/api/trips/:id/journal/:journalId',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const { id, journalId } = request.params as { id: string; journalId: string };
      const result = await tripsService.deleteJournalEntry(id, journalId, request.user.sub);
      return reply.send(result);
    },
  );

  app.post(
    '/api/trips/:id/odometer',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const body = RecordOdometerSchema.parse(request.body);
      const odometerRecord = await tripsService.recordOdometer(id, request.user.sub, body);
      return reply.code(201).send({ odometerRecord });
    },
  );

  app.post('/api/trips/:id/end', { preHandler: [app.authenticate] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = EndTripOdometerSchema.parse(request.body);
    const result = await tripsService.completeTripWithOdometer(id, request.user.sub, body);
    return reply.send(result);
  });
}
