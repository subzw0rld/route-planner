import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { AuthProvider } from './auth-provider';
import { DashboardView } from './dashboard-view';
import { TimelineView } from './timeline-view';
import { apiClient } from '@/lib/api';

const pushMock = vi.fn();
const routerMock = { push: pushMock, replace: vi.fn() };
vi.mock('next/navigation', () => ({
  useRouter: () => routerMock,
  usePathname: () => '/dashboard',
}));

describe('Feature: Dashboard KPIs, Travel History & Synchronized Timeline (BDD)', () => {
  beforeEach(() => {
    window.localStorage.setItem('rp_access_token', 'jwt-1');
    vi.spyOn(apiClient, 'getProfile').mockResolvedValue({
      user: { id: 'u1', email: 'alice@example.com', username: 'alice', name: 'Alice', avatarUrl: null },
    });
  });

  it('displays completed-only yearly KPIs, active trip banner, search/rename/delete, and odometer modal', async () => {
    const user = userEvent.setup();
    vi.spyOn(apiClient, 'getDashboardSummary').mockResolvedValue({
      year: 2026,
      totalTrips: 3,
      totalDistanceKm: 640,
      averageFuelConsumption: 18.4,
    });
    vi.spyOn(apiClient, 'listTrips').mockResolvedValue({
      trips: [
        {
          id: 't-live',
          ownerId: 'u1',
          formattedName: 'Mumbai - Goa 28-11-26 07:30',
          originName: 'Mumbai',
          originLat: 19.076,
          originLng: 72.8777,
          destinationName: 'Goa',
          destinationLat: 15.2993,
          destinationLng: 74.124,
          isMultiDay: true,
          status: 'IN_PROGRESS',
          totalDistanceKm: 210,
          avgFuelConsumption: 17.8,
          startedAt: '2026-11-28T07:30:00Z',
          days: [],
          _count: { areasOfInterest: 2, journalEntries: 3 },
        },
        {
          id: 't-done',
          ownerId: 'u1',
          formattedName: 'Pune - Wai 10-10-26 09:00',
          originName: 'Pune',
          originLat: 18.52,
          originLng: 73.85,
          destinationName: 'Wai',
          destinationLat: 17.95,
          destinationLng: 73.89,
          isMultiDay: false,
          status: 'COMPLETED',
          totalDistanceKm: 85,
          avgFuelConsumption: null,
          startedAt: '2026-10-10T09:00:00Z',
        },
      ],
    });
    const updateSpy = vi.spyOn(apiClient, 'updateTrip').mockResolvedValue({} as never);
    const deleteSpy = vi.spyOn(apiClient, 'deleteTrip').mockResolvedValue({ deleted: true, tripId: 't-live' });
    const odoSpy = vi.spyOn(apiClient, 'recordOdometer').mockResolvedValue({} as never);

    render(
      <AuthProvider>
        <DashboardView />
      </AuthProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('kpi-total-trips')).toHaveTextContent('3'));
    expect(screen.getByTestId('kpi-total-distance')).toHaveTextContent('640');
    expect(screen.getByTestId('kpi-avg-fuel')).toHaveTextContent('18.4');
    expect(screen.getByText(/Live Trip In Progress/i)).toBeInTheDocument();

    // Open odometer modal and record 2-point reading
    await user.click(screen.getByRole('button', { name: /2-Point Odometer Check/i }));
    await user.type(screen.getByLabelText(/^Distance \(km\)$/i), '125');
    await user.type(screen.getByLabelText(/^Average \(km\/L\)$/i), '19.1');
    await user.click(screen.getByRole('button', { name: /Save 2-Point Check/i }));
    await waitFor(() => expect(odoSpy).toHaveBeenCalled());

    // Rename & delete trip
    await user.click(screen.getByLabelText(/Rename Mumbai - Goa/i));
    await user.type(screen.getByPlaceholderText(/Custom trip name/i), 'Konkan Drive');
    await user.click(screen.getByRole('button', { name: /^Save$/i }));
    await waitFor(() => expect(updateSpy).toHaveBeenCalled());

    await user.click(screen.getByLabelText(/Delete Mumbai - Goa/i));
    await waitFor(() => expect(deleteSpy).toHaveBeenCalledWith('t-live'));

    // Filter year, search query, status pill, and empty state
    await user.selectOptions(screen.getByLabelText(/Filter dashboard year/i), '2025');
    await user.type(screen.getByLabelText(/Search travel history/i), 'Goa');
    await user.click(screen.getByRole('button', { name: /^Completed$/i }));
    await user.click(screen.getByRole('button', { name: /^In Progress$/i }));
    await user.click(screen.getByRole('button', { name: /^Planned$/i }));
    await user.click(screen.getByRole('button', { name: /^All$/i }));
    await user.click(screen.getByRole('button', { name: /End Trip & Snap Odometer/i }));
    await user.click(screen.getByLabelText(/Close odometer modal/i));
    await user.click(screen.getByRole('button', { name: /Open Live Map/i }));
    expect(pushMock).toHaveBeenCalledWith('/trips/t-live');
  });

  it('renders empty state CTA when no trips exist and handles timeline error state', async () => {
    const user = userEvent.setup();
    vi.spyOn(apiClient, 'getDashboardSummary').mockResolvedValueOnce({
      year: 2026,
      totalTrips: 0,
      totalDistanceKm: 0,
      averageFuelConsumption: null,
    });
    vi.spyOn(apiClient, 'listTrips').mockResolvedValueOnce({ trips: [] });

    const { unmount } = render(
      <AuthProvider>
        <DashboardView />
      </AuthProvider>,
    );

    expect(await screen.findByText(/No trips match your filters yet/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Plan Your First Trip/i }));
    expect(pushMock).toHaveBeenCalledWith('/trips/new');
    unmount();

    // Unauthenticated DashboardView redirects to /login
    window.localStorage.clear();
    const { unmount: unmountUnauth } = render(
      <AuthProvider>
        <DashboardView />
      </AuthProvider>,
    );
    await waitFor(() => expect(pushMock).toHaveBeenCalledWith('/login'));
    unmountUnauth();

    window.localStorage.setItem('rp_access_token', 'jwt-1');
    vi.spyOn(apiClient, 'getProfile').mockResolvedValueOnce({
      user: { id: 'u1', email: 'alice@example.com', username: 'alice', name: 'Alice', avatarUrl: null },
    });
    vi.spyOn(apiClient, 'getTravelTimeline').mockRejectedValueOnce(new Error('Not found'));
    render(
      <AuthProvider>
        <TimelineView tripId="missing" />
      </AuthProvider>,
    );
    expect(await screen.findByText(/Unable to load travel timeline/i)).toBeInTheDocument();
  });

  it('renders chronological Travel Timeline with audio/video players and map pin sync', async () => {
    const user = userEvent.setup();
    vi.spyOn(apiClient, 'getTravelTimeline').mockResolvedValueOnce({
      tripId: 't1',
      formattedName: 'Konkan Escapade 14-11-26 06:45',
      status: 'COMPLETED',
      selectedRoutePolyline: '_p~iF~ps|U_ulLnnqC',
      startedAt: '2026-11-14T06:45:00Z',
      endedAt: '2026-11-14T18:00:00Z',
      origin: { name: 'Pune', lat: 18.52, lng: 73.85 },
      destination: { name: 'Tarkarli', lat: 16.01, lng: 73.49 },
      days: [],
      areasOfInterest: [],
      odometerRecords: [],
      entries: [
        {
          id: 'j1',
          tripId: 't1',
          type: 'AUDIO',
          textContent: 'Coastline breeze',
          mediaUrl: '/api/uploads/media/note.mp3',
          latitude: 17.5,
          longitude: 73.5,
          recordedAt: '2026-11-14T12:00:00Z',
        },
        {
          id: 'j2',
          tripId: 't1',
          type: 'VIDEO',
          textContent: 'Sunset drive',
          mediaUrl: '/api/uploads/media/sunset.mp4',
          latitude: 16.5,
          longitude: 73.4,
          recordedAt: '2026-11-14T16:00:00Z',
        },
      ],
      timelineItems: [
        {
          id: 'origin-t1',
          kind: 'ORIGIN',
          timestamp: '2026-11-14T06:45:00Z',
          title: 'Departed Pune',
          lat: 18.52,
          lng: 73.85,
        },
        {
          id: 'day-d1',
          kind: 'CHECKPOINT',
          timestamp: '2026-11-14T10:00:00Z',
          title: 'Day 1: Ratnagiri',
          lat: 16.99,
          lng: 73.31,
        },
        {
          id: 'aoi-a1',
          kind: 'AOI',
          timestamp: '2026-11-14T11:00:00Z',
          title: 'Cliff View',
          subtitle: 'Breezy stop',
          lat: 17.2,
          lng: 73.3,
        },
        {
          id: 'journal-j1',
          kind: 'JOURNAL',
          timestamp: '2026-11-14T12:00:00Z',
          title: 'AUDIO Journal Entry',
          subtitle: 'Coastline breeze',
          journalType: 'AUDIO',
          mediaUrl: '/api/uploads/media/note.mp3',
          lat: 17.5,
          lng: 73.5,
        },
        {
          id: 'journal-j2',
          kind: 'JOURNAL',
          timestamp: '2026-11-14T16:00:00Z',
          title: 'VIDEO Journal Entry',
          subtitle: 'Sunset drive',
          journalType: 'VIDEO',
          mediaUrl: '/api/uploads/media/sunset.mp4',
          lat: 16.5,
          lng: 73.4,
        },
      ],
    });

    render(
      <AuthProvider>
        <TimelineView tripId="t1" />
      </AuthProvider>,
    );

    expect(await screen.findByText('Konkan Escapade 14-11-26 06:45')).toBeInTheDocument();
    await user.click(screen.getByText('AUDIO Journal Entry'));
    await user.click(screen.getByRole('button', { name: /Open Trip Map/i }));
    await user.click(screen.getByRole('button', { name: /← Dashboard/i }));
    expect(screen.getByTestId('custom-map-canvas')).toBeInTheDocument();
  });
});
