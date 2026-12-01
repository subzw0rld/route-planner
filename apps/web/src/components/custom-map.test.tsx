import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { CustomMap } from './custom-map';
import { Card, CardContent, CardHeader } from './ui/card';

describe('Feature: CustomMap Rendering (SVG Fallback & Google Maps SDK) + UI Card', () => {
  it('renders markers for waypoints, reached day checkpoints, AOIs, and text/audio/video journals on SVG canvas', async () => {
    const user = userEvent.setup();
    const onMapClick = vi.fn();
    const onSelectRoute = vi.fn();

    render(
      <Card>
        <CardHeader>Map Header</CardHeader>
        <CardContent>
          <CustomMap
            origin={{ name: 'Mumbai', lat: 19.076, lng: 72.8777 }}
            destination={{ name: 'Goa', lat: 15.2993, lng: 74.124 }}
            waypoints={[{ lat: 18.6, lng: 72.9 }]}
            routes={[
              {
                routeId: 'r1',
                description: 'Coastal',
                distanceMeters: 200000,
                durationSeconds: 12000,
                encodedPolyline: '_p~iF~ps|U_ulLnnqC',
                waypoints: [],
              },
            ]}
            selectedRouteId="r1"
            days={[
              {
                id: 'd1',
                tripId: 't1',
                dayNumber: 1,
                plannedDate: '2026-11-28T08:00:00Z',
                plannedDestinationName: 'Ratnagiri',
                plannedLat: 16.99,
                plannedLng: 73.31,
                isDestinationReached: true,
              },
            ]}
            areasOfInterest={[
              {
                id: 'a1',
                tripId: 't1',
                title: 'Beach Cliff',
                comment: 'Great view',
                latitude: 16.5,
                longitude: 73.4,
                createdAt: '2026-11-28T10:00:00Z',
              },
            ]}
            journalEntries={[
              {
                id: 'j1',
                tripId: 't1',
                type: 'TEXT',
                textContent: 'Note',
                latitude: 17.1,
                longitude: 73.3,
                recordedAt: '2026-11-28T11:00:00Z',
              },
              {
                id: 'j2',
                tripId: 't1',
                type: 'AUDIO',
                mediaUrl: '/api/uploads/media/a.mp3',
                latitude: 16.8,
                longitude: 73.35,
                recordedAt: '2026-11-28T12:00:00Z',
              },
              {
                id: 'j3',
                tripId: 't1',
                type: 'VIDEO',
                mediaUrl: '/api/uploads/media/v.mp4',
                latitude: 16.2,
                longitude: 73.45,
                recordedAt: '2026-11-28T13:00:00Z',
              },
            ]}
            highlightedId="journal-j2"
            onMapClick={onMapClick}
            onSelectRoute={onSelectRoute}
          />
        </CardContent>
      </Card>,
    );

    expect(screen.getByText('Map Header')).toBeInTheDocument();
    expect(screen.getByText(/🏁 Day 1/i)).toBeInTheDocument();
    expect(screen.getByText(/📍 Beach Cliff/i)).toBeInTheDocument();
    expect(screen.getByText(/📝 TEXT/i)).toBeInTheDocument();
    expect(screen.getByText(/🎙️ AUDIO/i)).toBeInTheDocument();
    expect(screen.getByText(/🎬 VIDEO/i)).toBeInTheDocument();

    await user.click(screen.getByTestId('route-line-r1'));
    expect(onSelectRoute).toHaveBeenCalled();

    await user.click(screen.getByTestId('custom-map-canvas'));
    expect(onMapClick).toHaveBeenCalled();
  });

  it('initializes Google Maps with disableDefaultUI: true and binds route/map click listeners', () => {
    const prevKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
    process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY = 'test-browser-key';

    const mapListeners: Record<string, (e: { latLng?: { lat: () => number; lng: () => number } }) => void> = {};
    const polyListeners: Record<string, () => void> = {};
    const fitBounds = vi.fn();

    window.google = {
      maps: {
        Map: vi.fn(() => ({
          addListener: (ev: string, cb: (e: { latLng?: { lat: () => number; lng: () => number } }) => void) => {
            mapListeners[ev] = cb;
          },
          fitBounds,
        })) as never,
        Polyline: vi.fn(() => ({
          setMap: vi.fn(),
          addListener: (ev: string, cb: () => void) => {
            polyListeners[ev] = cb;
          },
        })) as never,
        Marker: vi.fn(() => ({ setMap: vi.fn() })) as never,
        LatLngBounds: vi.fn(() => ({ extend: vi.fn() })) as never,
      },
    };

    const onMapClick = vi.fn();
    const onSelectRoute = vi.fn();

    const { rerender } = render(
      <CustomMap
        origin={{ name: 'Mumbai', lat: 19.076, lng: 72.8777 }}
        destination={{ name: 'Goa', lat: 15.2993, lng: 74.124 }}
        waypoints={[{ lat: 18.6, lng: 72.9 }]}
        routes={[
          {
            routeId: 'r1',
            description: 'Coastal',
            distanceMeters: 200000,
            durationSeconds: 12000,
            encodedPolyline: '_p~iF~ps|U_ulLnnqC',
            waypoints: [],
          },
        ]}
        selectedRouteId="r1"
        days={[
          {
            id: 'd1',
            tripId: 't1',
            dayNumber: 1,
            plannedDate: '2026-11-28T08:00:00Z',
            plannedDestinationName: 'Ratnagiri',
            plannedLat: 16.99,
            plannedLng: 73.31,
            isDestinationReached: true,
          },
        ]}
        areasOfInterest={[
          {
            id: 'a1',
            tripId: 't1',
            title: 'Beach',
            comment: 'View',
            latitude: 16.5,
            longitude: 73.4,
            createdAt: '2026-11-28T10:00:00Z',
          },
        ]}
        journalEntries={[
          {
            id: 'j1',
            tripId: 't1',
            type: 'TEXT',
            textContent: 'Note',
            latitude: 17.1,
            longitude: 73.3,
            recordedAt: '2026-11-28T11:00:00Z',
          },
        ]}
        onMapClick={onMapClick}
        onSelectRoute={onSelectRoute}
      />,
    );

    expect(screen.getByTestId('google-map-container')).toBeInTheDocument();
    expect(window.google.maps.Map).toHaveBeenCalledWith(
      expect.any(HTMLElement),
      expect.objectContaining({ disableDefaultUI: true }),
    );
    expect(fitBounds).toHaveBeenCalledWith(
      expect.any(Object),
      { top: 48, right: 48, bottom: 48, left: 48 },
    );

    mapListeners.click?.({ latLng: { lat: () => 18.1, lng: () => 73.2 } });
    expect(onMapClick).toHaveBeenCalledWith({ lat: 18.1, lng: 73.2 });

    polyListeners.click?.();
    expect(onSelectRoute).toHaveBeenCalled();

    rerender(
      <CustomMap
        origin={{ name: 'Mumbai', lat: 19.076, lng: 72.8777 }}
        selectedPolyline="_p~iF~ps|U_ulLnnqC"
      />,
    );

    delete window.google;
    process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY = prevKey;
  });

  it('automatically calls fitBounds with padding and extends bounds for origin, destination, waypoints, and route polylines when routes are loaded', () => {
    const prevKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
    process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY = 'test-browser-key';

    const fitBounds = vi.fn();
    const extend = vi.fn();
    const overlaySetMap = vi.fn();

    window.google = {
      maps: {
        Map: vi.fn(() => ({
          addListener: vi.fn(),
          fitBounds,
        })) as never,
        Polyline: vi.fn(() => ({
          setMap: overlaySetMap,
          addListener: vi.fn(),
        })) as never,
        Marker: vi.fn(() => ({ setMap: overlaySetMap })) as never,
        LatLngBounds: vi.fn(() => ({ extend })) as never,
      },
    };

    const { rerender } = render(
      <CustomMap origin={{ name: 'Mumbai', lat: 19.076, lng: 72.8777 }} />,
    );

    expect(fitBounds).toHaveBeenCalledTimes(1);
    expect(extend).toHaveBeenCalledWith({ lat: 19.076, lng: 72.8777 });

    fitBounds.mockClear();
    extend.mockClear();

    rerender(
      <CustomMap
        origin={{ name: 'Mumbai', lat: 19.076, lng: 72.8777 }}
        destination={{ name: 'Goa', lat: 15.2993, lng: 74.124 }}
        waypoints={[{ lat: 17.5, lng: 73.5 }]}
        routes={[
          {
            routeId: 'r1',
            description: 'Coastal Highway',
            distanceMeters: 580000,
            durationSeconds: 36000,
            encodedPolyline: '_p~iF~ps|U_ulLnnqC_mqNvxq`@',
            waypoints: [{ lat: 16.5, lng: 73.8 }],
          },
        ]}
        selectedRouteId="r1"
      />,
    );

    expect(window.google.maps.Map).toHaveBeenCalledTimes(1);
    expect(overlaySetMap).toHaveBeenCalledWith(null);
    expect(extend).toHaveBeenCalledWith({ lat: 19.076, lng: 72.8777 });
    expect(extend).toHaveBeenCalledWith({ lat: 15.2993, lng: 74.124 });
    expect(extend).toHaveBeenCalledWith({ lat: 17.5, lng: 73.5 });
    expect(extend).toHaveBeenCalledWith({ lat: 16.5, lng: 73.8 });
    // Decoded points from '_p~iF~ps|U_ulLnnqC_mqNvxq`@'
    expect(extend).toHaveBeenCalledWith({ lat: 38.5, lng: -120.2 });
    expect(extend).toHaveBeenCalledWith({ lat: 40.7, lng: -120.95 });
    expect(extend).toHaveBeenCalledWith({ lat: 43.252, lng: -126.453 });
    expect(fitBounds).toHaveBeenCalledTimes(1);
    expect(fitBounds).toHaveBeenCalledWith(
      expect.any(Object),
      { top: 48, right: 48, bottom: 48, left: 48 },
    );

    delete window.google;
    process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY = prevKey;
  });

  it('scales the SVG fallback projection to center a single point and fit all points when routes are loaded', () => {
    const prevKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
    delete process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;

    const { container, rerender } = render(
      <CustomMap origin={{ name: 'Mumbai', lat: 19.076, lng: 72.8777 }} />,
    );

    const originGroupSingle = container.querySelector('g[transform^="translate("]');
    expect(originGroupSingle?.getAttribute('transform')).toBe('translate(500, 320)');

    rerender(
      <CustomMap
        origin={{ name: 'Mumbai', lat: 19.076, lng: 72.8777 }}
        destination={{ name: 'Goa', lat: 15.2993, lng: 74.124 }}
        waypoints={[{ lat: 17.5, lng: 73.5 }]}
        routes={[
          {
            routeId: 'r1',
            description: 'Coastal Highway',
            distanceMeters: 580000,
            durationSeconds: 36000,
            encodedPolyline: '_p~iF~ps|U_ulLnnqC',
            waypoints: [],
          },
        ]}
        selectedRouteId="r1"
      />,
    );

    expect(screen.getByTestId('route-line-r1')).toBeInTheDocument();
    const groups = Array.from(container.querySelectorAll('g[transform^="translate("]'));
    expect(groups.length).toBe(3);

    groups.forEach((g) => {
      const match = g.getAttribute('transform')?.match(/translate\(([^,]+),\s*([^)]+)\)/);
      expect(match).not.toBeNull();
      const x = Number(match![1]);
      const y = Number(match![2]);
      expect(x).toBeGreaterThanOrEqual(80);
      expect(x).toBeLessThanOrEqual(920);
      expect(y).toBeGreaterThanOrEqual(80);
      expect(y).toBeLessThanOrEqual(560);
    });

    process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY = prevKey;
  });

  it('replaces origin marker with planner and co-traveler nickname icons in SVG and Google Maps modes', () => {
    const prevKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
    delete process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;

    const participants = [
      { id: 'u1', nickname: 'Subroto', isOwner: true },
      { id: 'u2', nickname: 'Bob', isOwner: false },
    ];

    const { unmount } = render(
      <CustomMap
        origin={{ name: 'Mumbai', lat: 19.076, lng: 72.8777 }}
        destination={{ name: 'Goa', lat: 15.2993, lng: 74.124 }}
        participants={participants}
      />,
    );

    expect(screen.getByTestId('origin-participant-u1')).toBeInTheDocument();
    expect(screen.getByTestId('origin-participant-u2')).toBeInTheDocument();
    expect(screen.getByText('Subroto')).toBeInTheDocument();
    expect(screen.getByText('Bob')).toBeInTheDocument();
    expect(screen.queryByText('Mumbai')).not.toBeInTheDocument();
    unmount();

    process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY = 'test-browser-key';
    const markerMock = vi.fn(() => ({ setMap: vi.fn() }));
    window.google = {
      maps: {
        Map: vi.fn(() => ({ addListener: vi.fn(), fitBounds: vi.fn() })) as never,
        Polyline: vi.fn(() => ({ setMap: vi.fn(), addListener: vi.fn() })) as never,
        Marker: markerMock as never,
        LatLngBounds: vi.fn(() => ({ extend: vi.fn() })) as never,
      },
    };

    render(
      <CustomMap
        origin={{ name: 'Mumbai', lat: 19.076, lng: 72.8777 }}
        participants={participants}
      />,
    );

    expect(markerMock).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Subroto',
        icon: expect.stringContaining('data:image/svg+xml'),
      }),
    );
    expect(markerMock).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Bob',
        icon: expect.stringContaining('data:image/svg+xml'),
      }),
    );

    delete window.google;
    process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY = prevKey;
  });
});
