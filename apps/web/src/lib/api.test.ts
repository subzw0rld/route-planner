import { describe, expect, it, vi } from 'vitest';
import { decodePolyline } from './polyline';
import { notifyTravelEvent } from './notifications';
import {
  apiClient,
  ApiError,
  buildMediaUrl,
  clearStoredTokens,
  getStoredTokens,
  setStoredTokens,
} from './api';

describe('Web Utilities & API Client (BDD)', () => {
  it('decodes Google encoded polylines accurately and handles empty input', () => {
    expect(decodePolyline('')).toEqual([]);
    const pts = decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@');
    expect(pts).toHaveLength(3);
    expect(pts[0].lat).toBeCloseTo(38.5, 1);
    expect(pts[0].lng).toBeCloseTo(-120.2, 1);
  });

  it('stores, reads, clears auth tokens and builds authenticated media URLs', () => {
    clearStoredTokens();
    expect(getStoredTokens()).toEqual({ token: null, refreshToken: null });
    expect(buildMediaUrl(null)).toBe('');
    expect(buildMediaUrl('https://cdn.example.com/v.mp4')).toBe('https://cdn.example.com/v.mp4');

    setStoredTokens('tok-1', 'rt-1');
    expect(getStoredTokens()).toEqual({ token: 'tok-1', refreshToken: 'rt-1' });
    expect(buildMediaUrl('/api/uploads/media/a.mp3')).toContain('/api/uploads/media/a.mp3?token=tok-1');
    expect(buildMediaUrl('api/uploads/media/a.mp3?v=1')).toContain('&token=tok-1');

    clearStoredTokens();
    expect(buildMediaUrl('/api/uploads/media/a.mp3')).toBe('http://localhost:4000/api/uploads/media/a.mp3');
  });

  it('invokes every apiClient endpoint, retries 401 with refreshToken, and throws ApiError on failures', async () => {
    setStoredTokens('expired-tok', 'valid-rt');
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce({
        ok: false,
        status: 401,
        json: async () => ({ message: 'Unauthorized' }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ token: 'fresh-tok', refreshToken: 'fresh-rt' }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ year: 2026, totalTrips: 2, totalDistanceKm: 300, averageFuelConsumption: 18 }),
      } as Response);

    const summary = await apiClient.getDashboardSummary(2026);
    expect(summary.totalTrips).toBe(2);
    expect(getStoredTokens().token).toBe('fresh-tok');

    fetchSpy.mockImplementation(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ ok: true }),
    }) as Response);

    await apiClient.checkEmail('a@b.com');
    await apiClient.register({ email: 'a@b.com', password: 'Password123!' });
    await apiClient.login({ identifier: 'a@b.com', password: 'Password123!' });
    await apiClient.googleLogin('id-tok');
    await apiClient.forgotPassword('a@b.com');
    await apiClient.resetPassword({ token: 't', newPassword: 'Password123!' });
    await apiClient.logout('rt');
    await apiClient.getProfile();
    await apiClient.getDashboardSummary();
    await apiClient.getTravelTimeline('t1');
    await apiClient.listTrips({ status: 'COMPLETED', year: 2026, q: 'Goa' });
    await apiClient.listTrips();
    await apiClient.getTrip('t1');
    await apiClient.createTrip({ originName: 'A' });
    await apiClient.updateTrip('t1', { customName: 'B' });
    await apiClient.deleteTrip('t1');
    await apiClient.computeRoutes({ origin: { lat: 1, lng: 2 }, destination: { lat: 3, lng: 4 } });
    await apiClient.autocompletePlaces('Mumbai', 's1');
    await apiClient.autocompletePlaces('Mumbai');
    await apiClient.getPlaceDetails('p1', 's1');
    await apiClient.getPlaceDetails('p1');
    await apiClient.reverseGeocode(19, 72);
    await apiClient.shareTrip('t1', { collaboratorEmails: ['b@c.com'], role: 'EDITOR' });
    await apiClient.markDayCheckpoint('t1', 'd1');
    await apiClient.rerouteDayStop('t1', 'd1', { actualStopName: 'Stop' });
    await apiClient.addAoi('t1', { title: 'Spot', comment: 'Nice', latitude: 19, longitude: 72 });
    await apiClient.deleteAoi('t1', 'a1');
    await apiClient.addJournal('t1', { type: 'TEXT', textContent: 'Hi', latitude: 19, longitude: 72 });
    await apiClient.deleteJournal('t1', 'j1');
    await apiClient.recordOdometer('t1', { distanceKm: 50, imageUrl: '/img.jpg' });
    await apiClient.endTripWithOdometer('t1', { distanceKm: 100, avgFuelConsumption: 18, imageUrl: '/img.jpg' });
    await apiClient.uploadMedia(new Blob(['audio'], { type: 'audio/webm' }));
    await apiClient.uploadOdometerImage(new Blob(['img'], { type: 'image/jpeg' }));

    fetchSpy.mockResolvedValueOnce({
      ok: false,
      status: 404,
      json: async () => ({ message: 'Trip not found', error: 'TRIP_NOT_FOUND' }),
    } as Response);
    await expect(apiClient.getTrip('missing')).rejects.toBeInstanceOf(ApiError);

    fetchSpy.mockResolvedValueOnce({
      ok: false,
      status: 401,
      json: async () => ({ message: 'Expired' }),
    } as Response).mockResolvedValueOnce({
      ok: false,
      status: 401,
      json: async () => ({ message: 'Invalid refresh' }),
    } as Response);
    await expect(apiClient.getProfile()).rejects.toBeInstanceOf(ApiError);
  });

  it('handles browser notifications gracefully across permission states', async () => {
    const notifMock = vi.fn();
    Object.defineProperty(window, 'Notification', {
      configurable: true,
      value: Object.assign(notifMock, {
        permission: 'granted',
        requestPermission: vi.fn(async () => 'granted'),
      }),
    });

    await notifyTravelEvent('Day Reached', 'Pinned checkpoint');
    expect(notifMock).toHaveBeenCalledWith('Day Reached', { body: 'Pinned checkpoint' });

    Object.defineProperty(window, 'Notification', {
      configurable: true,
      value: Object.assign(notifMock, {
        permission: 'default',
        requestPermission: vi.fn(async () => 'granted'),
      }),
    });
    await notifyTravelEvent('Trip End', 'Snap odometer');
    expect(notifMock).toHaveBeenCalledTimes(2);

    Object.defineProperty(window, 'Notification', {
      configurable: true,
      value: Object.assign(notifMock, {
        permission: 'denied',
        requestPermission: vi.fn(async () => 'denied'),
      }),
    });
    await notifyTravelEvent('Ignored', 'Should not fire');
    expect(notifMock).toHaveBeenCalledTimes(2);
  });
});
