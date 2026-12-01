import React from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { AuthProvider } from './auth-provider';
import { TripPlannerView } from './trip-planner-view';
import { OdometerModal } from './odometer-modal';
import { apiClient, ApiError } from '@/lib/api';

const pushMock = vi.fn();
const routerMock = { push: pushMock, replace: vi.fn() };
vi.mock('next/navigation', () => ({
  useRouter: () => routerMock,
  usePathname: () => '/trips/new',
}));

describe('Feature: Custom Map Route Planner, Multi-Day Checkpoints, AOI & Journals (BDD)', () => {
  beforeEach(() => {
    window.localStorage.setItem('rp_access_token', 'jwt-1');
    vi.spyOn(apiClient, 'getProfile').mockResolvedValue({
      user: { id: 'u1', email: 'alice@example.com', username: 'alice', name: 'Alice', avatarUrl: null },
    });
  });

  it('searches places, builds multi-day itinerary, computes neutral routes, drops waypoints, and saves', async () => {
    const user = userEvent.setup();
    vi.spyOn(apiClient, 'autocompletePlaces')
      .mockResolvedValueOnce({
        suggestions: [
          { placeId: 'p-orig', primaryText: 'Mumbai', secondaryText: 'India', description: 'Mumbai, India' },
        ],
      })
      .mockResolvedValueOnce({
        suggestions: [
          { placeId: 'p-dest', primaryText: 'Goa', secondaryText: 'India', description: 'Goa, India' },
        ],
      });
    vi.spyOn(apiClient, 'getPlaceDetails')
      .mockResolvedValueOnce({
        place: { placeId: 'p-orig', name: 'Mumbai', formattedAddress: 'Mumbai, India', lat: 19.076, lng: 72.8777 },
      })
      .mockResolvedValueOnce({
        place: { placeId: 'p-dest', name: 'Goa', formattedAddress: 'Goa, India', lat: 15.2993, lng: 74.124 },
      });

    vi.spyOn(apiClient, 'computeRoutes').mockResolvedValueOnce({
      routes: [
        {
          routeId: 'route-1',
          description: 'NH66 Coastal Route',
          distanceMeters: 584000,
          durationSeconds: 36900,
          encodedPolyline: '_p~iF~ps|U_ulLnnqC',
          waypoints: [],
        },
        {
          routeId: 'route-2',
          description: 'NH48 Inland Highway',
          distanceMeters: 548000,
          durationSeconds: 34800,
          encodedPolyline: '_p~iF~ps|U_mqNvxq`@',
          waypoints: [],
        },
      ],
      cached: false,
    });
    const createSpy = vi.spyOn(apiClient, 'createTrip').mockResolvedValueOnce({
      trip: { id: 't-new' },
    } as never);

    render(
      <AuthProvider>
        <TripPlannerView />
      </AuthProvider>,
    );

    await screen.findByText(/Plan a New Trip/i);

    await user.type(screen.getByLabelText(/^Origin$/i), 'Mu');
    await user.click(await screen.findByText('Mumbai, India'));

    await user.type(screen.getByLabelText(/Final Destination/i), 'Go');
    await user.click(await screen.findByText('Goa, India'));

    // Enable multi-day, add/edit/remove a day stop
    await user.click(screen.getByLabelText(/Multi-Day Trip Itinerary/i));
    await user.click(screen.getByRole('button', { name: /Add Day Stop/i }));
    expect(screen.getByText('Day 1')).toBeInTheDocument();
    const dayInput = screen.getByPlaceholderText(/Day planned stop/i);
    await user.clear(dayInput);
    await user.type(dayInput, 'Ratnagiri');
    await user.click(screen.getByRole('button', { name: /Add Day Stop/i }));
    expect(screen.getByText('Day 2')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Load Route Options/i }));

    expect(await screen.findByText('NH66 Coastal Route')).toBeInTheDocument();
    expect(screen.getByText('NH48 Inland Highway')).toBeInTheDocument();
    expect(screen.queryByText(/recommended|best route|fastest/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /NH48 Inland Highway/i }));
    await user.click(screen.getByTestId('route-line-route-1'));
    await user.click(screen.getByTestId('custom-map-canvas'));
    expect(await screen.findByText(/Custom Waypoints \(1\)/i)).toBeInTheDocument();

    await user.type(screen.getByLabelText(/Custom Trip Name/i), 'Konkan Escapade');
    expect(screen.getByText(/Konkan Escapade \d{2}-\d{2}-\d{2} \d{2}:\d{2}/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Save Route/i }));
    await waitFor(() => expect(createSpy).toHaveBeenCalled());
    expect(await screen.findByText(/Your route has been saved\./i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^OK$/i }));
    expect(pushMock).toHaveBeenCalledWith('/trips/t-new');
  });

  it('supports checkpoint pinning, rerouting stop, AOI pinning, audio/text journals, odometer, and sharing on saved trip', async () => {
    const user = userEvent.setup();
    vi.spyOn(apiClient, 'getTrip').mockResolvedValue({
      trip: {
        id: 't1',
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
        totalDistanceKm: 584,
        startedAt: '2026-11-28T07:30:00Z',
        selectedRoutePolyline: '_p~iF~ps|U_ulLnnqC',
        selectedRouteMetadata: {
          routeId: 'route-1',
          distanceMeters: 584000,
          durationSeconds: 36900,
          summary: 'Coastal',
          waypoints: [],
        },
        days: [
          {
            id: 'd1',
            tripId: 't1',
            dayNumber: 1,
            plannedDate: '2026-11-28T08:00:00Z',
            plannedDestinationName: 'Ratnagiri',
            plannedLat: 16.99,
            plannedLng: 73.31,
            isDestinationReached: false,
          },
        ],
        areasOfInterest: [],
        journalEntries: [],
      },
    });

    const cpSpy = vi.spyOn(apiClient, 'markDayCheckpoint').mockResolvedValueOnce({} as never);
    const rerouteSpy = vi.spyOn(apiClient, 'rerouteDayStop').mockResolvedValueOnce({} as never);
    const aoiSpy = vi.spyOn(apiClient, 'addAoi').mockResolvedValueOnce({} as never);
    const uploadSpy = vi.spyOn(apiClient, 'uploadMedia').mockResolvedValueOnce({
      filename: 'voice.mp3',
      url: '/api/uploads/media/voice.mp3',
      mimeType: 'audio/mpeg',
      sizeBytes: 120,
    });
    const journalSpy = vi.spyOn(apiClient, 'addJournal').mockResolvedValue({} as never);
    const shareSpy = vi.spyOn(apiClient, 'shareTrip').mockResolvedValueOnce({
      shareToken: 'tok-share-1',
      tripId: 't1',
      routeSlug: 'mumbai-goa-28-11-26-07-30',
    });

    render(
      <AuthProvider>
        <TripPlannerView tripId="t1" />
      </AuthProvider>,
    );

    expect(await screen.findByText(/Day 1 • Ratnagiri/i)).toBeInTheDocument();

    // Reroute modal
    await user.click(screen.getByRole('button', { name: /Reroute Stop/i }));
    await user.type(screen.getByPlaceholderText(/e\.g\., Chiplun/i), 'Chiplun');
    await user.click(screen.getByRole('button', { name: /Confirm Stop & Shift Itinerary/i }));
    await waitFor(() => expect(rerouteSpy).toHaveBeenCalled());

    // Checkpoint pin
    await user.click(screen.getByRole('button', { name: /Mark Reached/i }));
    await waitFor(() => expect(cpSpy).toHaveBeenCalledWith('t1', 'd1'));

    // AOI pin
    await user.click(screen.getByRole('button', { name: /^\+ AOI$/i }));
    await user.type(screen.getByPlaceholderText(/Title/i), 'Cliff Viewpoint');
    await user.type(screen.getByPlaceholderText(/Custom comment/i), 'Amazing sunset');
    await user.click(screen.getByRole('button', { name: /Save AOI Pin/i }));
    await waitFor(() => expect(aoiSpy).toHaveBeenCalled());

    // Audio journal upload
    await user.click(screen.getByRole('button', { name: /^Audio$/i }));
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    await user.upload(fileInput, new File(['audio-bytes'], 'voice.mp3', { type: 'audio/mpeg' }));
    await user.click(screen.getByRole('button', { name: /Pin Journal to Route/i }));
    await waitFor(() => expect(uploadSpy).toHaveBeenCalled());
    await waitFor(() => expect(journalSpy).toHaveBeenCalled());

    // Share modal (switch role to VIEWER and generate shareable link without email input)
    await user.click(screen.getByRole('button', { name: /Share/i }));
    expect(screen.queryByPlaceholderText(/friend@example.com/i)).not.toBeInTheDocument();
    await user.selectOptions(screen.getByRole('dialog').querySelector('select')!, 'VIEWER');
    await user.click(screen.getByRole('button', { name: /Generate Shareable Link/i }));
    await waitFor(() =>
      expect(shareSpy).toHaveBeenCalledWith('t1', { collaboratorEmails: [], role: 'VIEWER' }),
    );
    expect(
      await screen.findByText(/\/trips\/join\/mumbai-goa-28-11-26-07-30\?token=tok-share-1/i),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Copy Link/i })).toBeInTheDocument();

    // Update saved trip, switch map modes, open Video / Odometer / Timeline
    const updateSpy = vi.spyOn(apiClient, 'updateTrip').mockResolvedValueOnce({} as never);
    await user.click(screen.getByRole('button', { name: /Update Route/i }));
    await waitFor(() => expect(updateSpy).toHaveBeenCalled());

    await user.click(screen.getByRole('button', { name: /Map Click: \+ AOI/i }));
    await user.click(screen.getByTestId('custom-map-canvas'));
    expect(await screen.findByText(/Pin Area of Interest/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^Video$/i }));
    expect(await screen.findByText(/Add VIDEO Journal Entry/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^Odometer$/i }));
    expect(await screen.findByText(/Odometer Extraction/i)).toBeInTheDocument();
    await user.click(screen.getByLabelText(/Close odometer modal/i));

    await user.click(screen.getByRole('button', { name: /^Timeline$/i }));
    expect(pushMock).toHaveBeenCalledWith('/trips/t1/timeline');
  });

  it('handles live MediaRecorder recording, computeRoutes fallback, waypoint/day removal, and modal close buttons', async () => {
    const user = userEvent.setup();
    const stopTrack = vi.fn();
    let recInstance: {
      ondataavailable?: (ev: { data: Blob }) => void;
      onstop?: () => void;
      start: () => void;
      stop: () => void;
    } | null = null;

    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn(async () => ({
          getTracks: () => [{ stop: stopTrack }],
        })),
      },
    });
    Object.defineProperty(window, 'MediaRecorder', {
      configurable: true,
      value: vi.fn(() => {
        recInstance = {
          start: vi.fn(),
          stop: vi.fn(() => {
            recInstance?.ondataavailable?.({ data: new Blob(['rec'], { type: 'audio/webm' }) });
            recInstance?.onstop?.();
          }),
        };
        return recInstance;
      }),
    });

    vi.spyOn(apiClient, 'computeRoutes').mockRejectedValueOnce(new ApiError('No key', 503));

    const { unmount } = render(
      <AuthProvider>
        <TripPlannerView />
      </AuthProvider>,
    );

    await screen.findByText(/Plan a New Trip/i);

    // Add and remove day draft + change date
    await user.click(screen.getByLabelText(/Multi-Day Trip Itinerary/i));
    await user.click(screen.getByRole('button', { name: /Add Day Stop/i }));
    const dateInput = document.querySelector('input[type="date"]') as HTMLInputElement;
    await user.clear(dateInput);
    await user.type(dateInput, '2026-12-01');
    const dayCard = screen.getByText('Day 1').closest('div');
    const removeDayBtn = dayCard?.querySelector('button');
    if (removeDayBtn) await user.click(removeDayBtn);
    expect(screen.queryByText('Day 1')).not.toBeInTheDocument();

    // Route fallback when computeRoutes rejects + waypoint add/remove
    vi.spyOn(apiClient, 'autocompletePlaces')
      .mockResolvedValueOnce({ suggestions: [{ placeId: 'p-mum', description: 'Mumbai, India' }] })
      .mockResolvedValueOnce({ suggestions: [{ placeId: 'p-goa', description: 'Goa, India' }] });
    vi.spyOn(apiClient, 'getPlaceDetails')
      .mockResolvedValueOnce({ place: { placeId: 'p-mum', name: 'Mumbai', formattedAddress: 'Mumbai, India', lat: 19.076, lng: 72.8777 } })
      .mockResolvedValueOnce({ place: { placeId: 'p-goa', name: 'Goa', formattedAddress: 'Goa, India', lat: 15.2993, lng: 74.124 } });
    await user.type(screen.getByLabelText(/^Origin$/i), 'Mu');
    await user.click(await screen.findByText('Mumbai, India'));
    await user.type(screen.getByLabelText(/Final Destination/i), 'Go');
    await user.click(await screen.findByText('Goa, India'));
    await user.click(screen.getByRole('button', { name: /Load Route Options/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/local direct preview route/i);

    await user.click(screen.getByTestId('custom-map-canvas'));
    const wpChip = await screen.findByText(/Stop 1 \(/i);
    const removeWpBtn = wpChip.querySelector('button');
    if (removeWpBtn) await user.click(removeWpBtn);
    expect(screen.queryByText(/Custom Waypoints/i)).not.toBeInTheDocument();
    unmount();

    // Saved trip: MediaRecorder live audio/video + modal close buttons
    vi.spyOn(apiClient, 'getTrip').mockResolvedValue({
      trip: {
        id: 't2',
        ownerId: 'u1',
        formattedName: 'Pune - Satara 28-11-26 08:00',
        originName: 'Pune',
        originLat: 18.52,
        originLng: 73.85,
        destinationName: 'Satara',
        destinationLat: 17.68,
        destinationLng: 74.01,
        isMultiDay: true,
        status: 'PLANNED',
        totalDistanceKm: 110,
        startedAt: '2026-11-28T08:00:00Z',
        days: [
          {
            id: 'd2',
            tripId: 't2',
            dayNumber: 1,
            plannedDate: '2026-11-28T08:00:00Z',
            plannedDestinationName: 'Wai',
            plannedLat: 17.95,
            plannedLng: 73.89,
            isDestinationReached: false,
          },
        ],
        areasOfInterest: [],
        journalEntries: [],
      },
    });

    render(
      <AuthProvider>
        <TripPlannerView tripId="t2" />
      </AuthProvider>,
    );

    await screen.findByText(/Day 1 • Wai/i);

    await user.click(screen.getByRole('button', { name: /^Audio$/i }));
    await user.click(screen.getByRole('button', { name: /Record Live/i }));
    await user.click(screen.getByRole('button', { name: /^Stop$/i }));
    expect(await screen.findByText(/Media ready for upload/i)).toBeInTheDocument();
    const journalModal = screen.getByRole('dialog');
    await user.click(within(journalModal).getByRole('button', { name: 'VIDEO' }));
    await user.click(within(journalModal).getByRole('button', { name: 'TEXT' }));
    const closeJournalBtn = journalModal.querySelector('button');
    if (closeJournalBtn) await user.click(closeJournalBtn);

    // Open & close Reroute and Share modals
    await user.click(screen.getByRole('button', { name: /Reroute Stop/i }));
    const rerouteDialog = screen.getByRole('dialog');
    await user.click(rerouteDialog.querySelector('button')!);

    await user.click(screen.getByRole('button', { name: /Share/i }));
    const shareDialog = screen.getByRole('dialog');
    await user.click(shareDialog.querySelector('button')!);

    // Trigger MediaRecorder permission error fallback + Map Click: + Journal mode
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn(async () => {
          throw new Error('Denied');
        }),
      },
    });
    await user.click(screen.getByRole('button', { name: /^Audio$/i }));
    await user.click(screen.getByRole('button', { name: /Record Live/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/permission denied/i);
    await user.click(screen.getByRole('dialog').querySelector('button')!);

    await user.click(screen.getByRole('button', { name: /Map Click: \+ Journal/i }));
    await user.click(screen.getByTestId('custom-map-canvas'));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    await user.click(screen.getByRole('dialog').querySelector('button')!);
  });

  it('handles unauthenticated redirect, validation errors, missing mediaDevices, and PLANNED/null-route edge cases', async () => {
    const user = userEvent.setup();
    vi.spyOn(apiClient, 'getTrip').mockRejectedValueOnce(new ApiError('Trip missing', 404));
    const { unmount } = render(
      <AuthProvider>
        <TripPlannerView tripId="missing-trip" />
      </AuthProvider>,
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('Trip missing');
    unmount();

    // Missing origin/dest validation on Save Route + autocomplete/details errors
    vi.spyOn(apiClient, 'autocompletePlaces').mockRejectedValueOnce(new Error('No places'));
    const { unmount: unmountNew } = render(
      <AuthProvider>
        <TripPlannerView />
      </AuthProvider>,
    );
    await screen.findByText(/Plan a New Trip/i);
    await user.click(screen.getByRole('button', { name: /Save Route/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/required before saving/i);
    await user.click(screen.getByRole('button', { name: /Load Route Options/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Select both Origin and Destination/i);
    // Validation & API failure branches
    vi.spyOn(apiClient, 'autocompletePlaces').mockResolvedValueOnce({
      suggestions: [{ placeId: 'p-bad', primaryText: 'Bad', secondaryText: '', description: 'Bad Place' }],
    });
    vi.spyOn(apiClient, 'getPlaceDetails').mockRejectedValueOnce(new ApiError('No coords', 404));
    await user.type(screen.getByLabelText(/^Origin$/i), 'Ba');
    await user.click(await screen.findByText('Bad Place'));
    expect(await screen.findByRole('alert')).toHaveTextContent('No coords');

    vi.spyOn(apiClient, 'autocompletePlaces')
      .mockResolvedValueOnce({ suggestions: [{ placeId: 'p-mum', description: 'Mumbai, India' }] })
      .mockResolvedValueOnce({ suggestions: [{ placeId: 'p-goa', description: 'Goa, India' }] });
    vi.spyOn(apiClient, 'getPlaceDetails')
      .mockResolvedValueOnce({ place: { placeId: 'p-mum', name: 'Mumbai', formattedAddress: 'Mumbai, India', lat: 19.076, lng: 72.8777 } })
      .mockResolvedValueOnce({ place: { placeId: 'p-goa', name: 'Goa', formattedAddress: 'Goa, India', lat: 15.2993, lng: 74.124 } });
    await user.clear(screen.getByLabelText(/^Origin$/i));
    await user.type(screen.getByLabelText(/^Origin$/i), 'Mu');
    await user.click(await screen.findByText('Mumbai, India'));
    await user.type(screen.getByLabelText(/Final Destination/i), 'Go');
    await user.click(await screen.findByText('Goa, India'));
    vi.spyOn(apiClient, 'createTrip').mockRejectedValueOnce(new ApiError('Create failed', 400));
    await user.click(screen.getByRole('button', { name: /Save Route/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Create failed');
    unmountNew();

    // Missing mediaDevices + geolocation callback + addJournal error on saved trip
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: undefined });
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: vi.fn((cb: (pos: { coords: { latitude: number; longitude: number } }) => void) =>
          cb({ coords: { latitude: 18.5, longitude: 73.8 } }),
        ),
      },
    });
    vi.spyOn(apiClient, 'getTrip').mockResolvedValueOnce({
      trip: {
        id: 't3',
        ownerId: 'u1',
        formattedName: 'Pune - Goa 29-11-26 07:00',
        originName: 'Pune',
        originLat: 18.52,
        originLng: 73.85,
        destinationName: 'Goa',
        destinationLat: 15.29,
        destinationLng: 74.12,
        isMultiDay: false,
        status: 'PLANNED',
        totalDistanceKm: 440,
        startedAt: '2026-11-29T07:00:00Z',
        days: [],
        areasOfInterest: [],
        journalEntries: [],
      },
    });
    const { unmount: unmountT3 } = render(
      <AuthProvider>
        <TripPlannerView tripId="t3" />
      </AuthProvider>,
    );
    await screen.findByRole('heading', { name: /Pune - Goa/i });
    await user.click(screen.getByRole('button', { name: /^Audio$/i }));
    await user.click(screen.getByRole('button', { name: /Record Live/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/recording is unavailable/i);
    vi.spyOn(apiClient, 'addJournal').mockRejectedValueOnce(new ApiError('Journal rejected', 400));
    await user.click(screen.getByRole('button', { name: /Pin Journal to Route/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Journal rejected');
    await user.click(screen.getByRole('dialog').querySelector('button')!);

    // Start & Save PLANNED trip + Odometer onSaved callback
    vi.spyOn(apiClient, 'updateTrip').mockResolvedValueOnce({} as never);
    await user.click(screen.getByRole('button', { name: /Start & Save Trip/i }));
    await user.click(screen.getByRole('button', { name: /^Odometer$/i }));
    await user.type(screen.getByLabelText(/^Distance \(km\)$/i), '440');
    await user.type(screen.getByLabelText(/^Average \(km\/L\)$/i), '18.5');
    vi.spyOn(apiClient, 'endTripWithOdometer').mockResolvedValueOnce({} as never);
    await user.click(screen.getByRole('button', { name: /Complete Trip & Record End Odometer/i }));
    unmountT3();

    // Unauthenticated redirect
    window.localStorage.clear();
    render(
      <AuthProvider>
        <TripPlannerView />
      </AuthProvider>,
    );
    await waitFor(() => expect(pushMock).toHaveBeenCalledWith('/login'));
  });

  it('handles OdometerModal image extraction, validation, and trip completion', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onSaved = vi.fn();

    vi.spyOn(apiClient, 'uploadOdometerImage')
      .mockRejectedValueOnce(new ApiError('Invalid image', 415))
      .mockResolvedValueOnce({
        imageUrl: '/api/uploads/media/odo.jpg',
        extraction: {
          distanceKm: 410.2,
          avgFuelConsumption: 18.9,
          notes: 'Extracted via Gemini Vision',
          needsManualConfirmation: true,
        },
      });
    const endSpy = vi.spyOn(apiClient, 'endTripWithOdometer').mockResolvedValueOnce({} as never);

    render(
      <OdometerModal
        tripId="t1"
        tripName="Test Trip"
        onClose={onClose}
        onSaved={onSaved}
      />,
    );

    // Validation alert when distance is missing
    await user.click(screen.getByRole('button', { name: /Complete Trip & Record End Odometer/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/valid positive distance/i);

    // Missing fuel validation when completing trip
    await user.type(screen.getByLabelText(/^Distance \(km\)$/i), '100');
    await user.click(screen.getByRole('button', { name: /Complete Trip & Record End Odometer/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Average fuel consumption/i);
    await user.clear(screen.getByLabelText(/^Distance \(km\)$/i));

    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    await user.upload(fileInput, new File(['bad'], 'bad.jpg', { type: 'image/jpeg' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid image');

    await user.upload(fileInput, new File(['good'], 'odo.jpg', { type: 'image/jpeg' }));
    expect(await screen.findByText('Extracted via Gemini Vision')).toBeInTheDocument();

    await user.click(screen.getByLabelText(/Compute distance delta/i));
    await user.click(screen.getByRole('button', { name: /Complete Trip & Record End Odometer/i }));
    await waitFor(() => expect(endSpy).toHaveBeenCalled());
    expect(onSaved).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();

    const recordSpy = vi.spyOn(apiClient, 'recordOdometer').mockResolvedValueOnce({} as never);
    await user.click(screen.getByRole('button', { name: /Save Start Reading/i }));
    await waitFor(() => expect(recordSpy).toHaveBeenCalled());
  });

  it('uses browser current location for Origin when geolocation permission is granted', async () => {
    const user = userEvent.setup();
    const getCurrentPosition = vi.fn((success: PositionCallback) => {
      success({
        coords: {
          latitude: 19.0760987,
          longitude: 72.8774261,
        },
      } as GeolocationPosition);
    });

    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: { getCurrentPosition },
    });

    vi.spyOn(apiClient, 'autocompletePlaces')
      .mockResolvedValueOnce({
        suggestions: [
          { placeId: 'p-orig', primaryText: 'Mumbai', secondaryText: 'India', description: 'Mumbai, India' },
        ],
      })
      .mockResolvedValueOnce({
        suggestions: [
          { placeId: 'p-dest', primaryText: 'Goa', secondaryText: 'India', description: 'Goa, India' },
        ],
      });
    vi.spyOn(apiClient, 'getPlaceDetails').mockResolvedValueOnce({
      place: { placeId: 'p-dest', name: 'Goa', formattedAddress: 'Goa, India', lat: 15.2993, lng: 74.124 },
    });
    const computeSpy = vi.spyOn(apiClient, 'computeRoutes').mockResolvedValueOnce({
      routes: [],
      cached: false,
    });

    render(
      <AuthProvider>
        <TripPlannerView />
      </AuthProvider>,
    );

    await screen.findByText(/Plan a New Trip/i);

    await user.type(screen.getByLabelText(/^Origin$/i), 'Mu');
    expect(await screen.findByText('Mumbai, India')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Use current location/i }));

    expect(getCurrentPosition).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText(/^Origin$/i)).toHaveValue('Current Location');
    expect(screen.queryByText('Mumbai, India')).not.toBeInTheDocument();

    await user.type(screen.getByLabelText(/Final Destination/i), 'Go');
    await user.click(await screen.findByText('Goa, India'));
    await user.click(screen.getByRole('button', { name: /Load Route Options/i }));

    await waitFor(() =>
      expect(computeSpy).toHaveBeenCalledWith({
        origin: { lat: 19.0761, lng: 72.87743 },
        destination: { lat: 15.2993, lng: 74.124 },
        waypoints: [],
      }),
    );
  });

  it('handles denied and unavailable browser geolocation gracefully', async () => {
    const user = userEvent.setup();
    const getCurrentPosition = vi
      .fn()
      .mockImplementationOnce((_success: PositionCallback, error: PositionErrorCallback) => {
        error({ code: 1, message: 'User denied Geolocation' } as GeolocationPositionError);
      })
      .mockImplementationOnce((_success: PositionCallback, error: PositionErrorCallback) => {
        error({ code: 2, message: 'Position unavailable' } as GeolocationPositionError);
      });

    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: { getCurrentPosition },
    });

    render(
      <AuthProvider>
        <TripPlannerView />
      </AuthProvider>,
    );

    await screen.findByText(/Plan a New Trip/i);

    await user.click(screen.getByRole('button', { name: /Use current location/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Location permission denied/i);

    await user.click(screen.getByRole('button', { name: /Use current location/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Current location is unavailable/i);

    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: undefined,
    });
    await user.click(screen.getByRole('button', { name: /Use current location/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Geolocation is not supported/i);
  });

  it('polls saved trip every 8 seconds and shows live notification when a new collaborator joins', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const baseTrip = {
        id: 't-poll',
        ownerId: 'u1',
        formattedName: 'Coastal Drive 01-12-26 09:00',
        originName: 'Mumbai',
        originLat: 19.076,
        originLng: 72.8777,
        destinationName: 'Goa',
        destinationLat: 15.2993,
        destinationLng: 74.124,
        isMultiDay: false,
        status: 'IN_PROGRESS' as const,
        totalDistanceKm: 584,
        startedAt: '2026-12-01T09:00:00Z',
        days: [],
        areasOfInterest: [],
        journalEntries: [],
        collaborators: [],
      };

      const getTripSpy = vi
        .spyOn(apiClient, 'getTrip')
        .mockResolvedValueOnce({ trip: baseTrip } as never)
        .mockResolvedValueOnce({
          trip: {
            ...baseTrip,
            collaborators: [
              {
                id: 'c-new',
                userId: 'u2',
                invitedEmail: 'bob@example.com',
                role: 'EDITOR',
                user: { id: 'u2', name: 'Bob', username: 'bob_travels', email: 'bob@example.com' },
              },
            ],
          },
        } as never);

      const { unmount } = render(
        <AuthProvider>
          <TripPlannerView tripId="t-poll" />
        </AuthProvider>,
      );

      await screen.findByRole('heading', { name: /Coastal Drive 01-12-26 09:00/i });
      expect(getTripSpy).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(8000);

      expect(getTripSpy).toHaveBeenCalledTimes(2);
      expect(await screen.findByRole('status')).toHaveTextContent('Bob has joined the route');
      unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it('allows editing route options and breaking into day-wise stops after saving a trip', async () => {
    const user = userEvent.setup();
    vi.spyOn(apiClient, 'getTrip').mockResolvedValue({
      trip: {
        id: 't-edit',
        ownerId: 'u1',
        formattedName: 'Pune - Goa 01-12-26 10:00',
        originName: 'Pune',
        originLat: 18.5204,
        originLng: 73.8567,
        destinationName: 'Goa',
        destinationLat: 15.2993,
        destinationLng: 74.124,
        isMultiDay: false,
        status: 'PLANNED',
        totalDistanceKm: 450,
        startedAt: '2026-12-01T10:00:00Z',
        selectedRoutePolyline: '_p~iF~ps|U_ulLnnqC',
        selectedRouteMetadata: {
          routeId: 'route-1',
          distanceMeters: 450000,
          durationSeconds: 28000,
          waypoints: [],
        },
        days: [],
        areasOfInterest: [],
        journalEntries: [],
        odometerRecords: [],
        collaborators: [],
      },
    });
    vi.spyOn(apiClient, 'computeRoutes').mockResolvedValueOnce({
      routes: [
        {
          routeId: 'route-2',
          description: 'NH66 Scenic',
          distanceMeters: 465000,
          durationSeconds: 30000,
          encodedPolyline: '_p~iF~ps|U_ulLnnqC',
          waypoints: [],
        },
      ],
    });
    const updateSpy = vi.spyOn(apiClient, 'updateTrip').mockResolvedValueOnce({ trip: {} as never });

    render(
      <AuthProvider>
        <TripPlannerView tripId="t-edit" />
      </AuthProvider>,
    );

    await screen.findByRole('heading', { name: /Pune - Goa 01-12-26 10:00/i });
    expect(screen.getByRole('button', { name: /Load Route Options/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Load Route Options/i }));
    expect(await screen.findByText(/NH66 Scenic/i)).toBeInTheDocument();

    await user.click(screen.getByLabelText(/Multi-Day Trip Itinerary/i));
    await user.click(screen.getByRole('button', { name: /Add Day Stop/i }));
    await user.click(screen.getByRole('button', { name: /Start & Save Trip/i }));

    await waitFor(() =>
      expect(updateSpy).toHaveBeenCalledWith(
        't-edit',
        expect.objectContaining({
          isMultiDay: true,
          days: expect.arrayContaining([
            expect.objectContaining({ dayNumber: 1 }),
          ]),
        }),
      ),
    );
    expect(await screen.findByText(/Your route has been saved\./i)).toBeInTheDocument();
  });
});
