import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { DashboardService } from '../services/dashboard.service.js';

const SummaryQuerySchema = z.object({
  year: z.coerce.number().int().min(2000).max(2100).optional(),
});

export function registerDashboardRoutes(
  app: FastifyInstance,
  dashboardService: DashboardService,
) {
  app.get(
    '/api/dashboard/summary',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const query = SummaryQuerySchema.parse(request.query);
      const summary = await dashboardService.getSummary(request.user.sub, query.year);
      return reply.send(summary);
    },
  );

  app.get(
    '/api/dashboard/trips/:id/timeline',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const timeline = await dashboardService.getTravelTimeline(id, request.user.sub);
      return reply.send(timeline);
    },
  );
}
