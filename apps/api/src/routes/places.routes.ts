import type { FastifyInstance } from 'fastify';
import {
  PlaceDetailsQuerySchema,
  PlacesAutocompleteQuerySchema,
  ReverseGeocodeQuerySchema,
} from '@route-planner/shared';
import type { PlacesService } from '../services/places.service.js';

export function registerPlacesRoutes(app: FastifyInstance, placesService: PlacesService) {
  app.get(
    '/api/places/autocomplete',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const query = PlacesAutocompleteQuerySchema.parse(request.query);
      const result = await placesService.autocomplete(query.input, query.sessionToken);
      return reply.send(result);
    },
  );

  app.get(
    '/api/places/details',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const query = PlaceDetailsQuerySchema.parse(request.query);
      const result = await placesService.getPlaceDetails(query.placeId, query.sessionToken);
      return reply.send(result);
    },
  );

  app.get(
    '/api/places/reverse',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const query = ReverseGeocodeQuerySchema.parse(request.query);
      const result = await placesService.reverseGeocode(query.lat, query.lng);
      return reply.send(result);
    },
  );
}
