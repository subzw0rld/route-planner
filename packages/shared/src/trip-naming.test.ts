import { describe, expect, it } from 'vitest';
import { formatTripDateTimeSuffix, formatTripName } from './trip-naming.js';

describe('Feature: Trip Naming Convention (BDD)', () => {
  describe('Scenario: Formatting the date-time suffix in dd-mm-yy HH:mm format', () => {
    it('Given a Date with single-digit day, month, hour, and minute, When formatted, Then it zero-pads to dd-mm-yy HH:mm', () => {
      const date = new Date(2026, 0, 5, 7, 4); // 05 Jan 2026 07:04
      expect(formatTripDateTimeSuffix(date)).toBe('05-01-26 07:04');
    });

    it('Given a Date with double-digit day, month, hour, and minute, When formatted, Then it outputs dd-mm-yy HH:mm', () => {
      const date = new Date(2026, 10, 25, 19, 45); // 25 Nov 2026 19:45
      expect(formatTripDateTimeSuffix(date)).toBe('25-11-26 19:45');
    });
  });

  describe('Scenario: Saving a trip without a custom name', () => {
    it('Given Origin and Destination without customName, When named, Then it produces "Origin - Destination dd-mm-yy HH:mm"', () => {
      const date = new Date(2026, 10, 25, 19, 30);
      expect(
        formatTripName({
          originName: 'Mumbai',
          destinationName: 'Pune',
          date,
        }),
      ).toBe('Mumbai - Pune 25-11-26 19:30');
    });

    it('Given whitespace-only customName, When named, Then it falls back to Origin - Destination with suffix', () => {
      const date = new Date(2026, 10, 25, 9, 5);
      expect(
        formatTripName({
          customName: '   ',
          originName: ' Delhi ',
          destinationName: ' Agra ',
          date,
        }),
      ).toBe('Delhi - Agra 25-11-26 09:05');
    });
  });

  describe('Scenario: Saving a trip with a custom name', () => {
    it('Given a customName, When named, Then it always appends the dd-mm-yy HH:mm suffix', () => {
      const date = new Date(2026, 10, 25, 19, 30);
      expect(
        formatTripName({
          customName: 'Konkan Coastal Ride',
          originName: 'Mumbai',
          destinationName: 'Goa',
          date,
        }),
      ).toBe('Konkan Coastal Ride 25-11-26 19:30');
    });

    it('Given a customName that already ends with the same date-time suffix, When named, Then it avoids duplicating the suffix', () => {
      const date = new Date(2026, 10, 25, 19, 30);
      expect(
        formatTripName({
          customName: 'Konkan Coastal Ride 25-11-26 19:30',
          originName: 'Mumbai',
          destinationName: 'Goa',
          date,
        }),
      ).toBe('Konkan Coastal Ride 25-11-26 19:30');
    });
  });
});
