'use client';

import React, { useState } from 'react';
import { Camera, CheckCircle2, X } from 'lucide-react';
import { apiClient, ApiError } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export interface OdometerModalProps {
  tripId: string;
  tripName: string;
  onClose: () => void;
  onSaved: () => void;
}

export function OdometerModal({ tripId, tripName, onClose, onSaved }: OdometerModalProps) {
  const [imageUrl, setImageUrl] = useState('/api/uploads/media/manual-odometer.jpg');
  const [distanceKm, setDistanceKm] = useState('');
  const [avgFuel, setAvgFuel] = useState('');
  const [label, setLabel] = useState('');
  const [isTotalOdometer, setIsTotalOdometer] = useState(false);
  const [notes, setNotes] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setUploading(true);
    try {
      const res = await apiClient.uploadOdometerImage(file, file.name);
      setImageUrl(res.imageUrl);
      if (res.extraction.distanceKm !== null) {
        setDistanceKm(String(res.extraction.distanceKm));
      }
      if (res.extraction.avgFuelConsumption !== null) {
        setAvgFuel(String(res.extraction.avgFuelConsumption));
      }
      setNotes(res.extraction.notes);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to upload odometer photo');
    } finally {
      setUploading(false);
    }
  };

  const handleSave = async (action: 'START' | 'SEGMENT' | 'END') => {
    setError(null);
    const distNum = Number(distanceKm);
    const fuelNum = avgFuel ? Number(avgFuel) : null;

    if (Number.isNaN(distNum) || distNum <= 0) {
      setError('Please enter a valid positive distance in km.');
      return;
    }
    if (action === 'END' && (!fuelNum || Number.isNaN(fuelNum) || fuelNum <= 0)) {
      setError('Average fuel consumption (km/L) is required to complete the trip.');
      return;
    }

    setSaving(true);
    try {
      if (action === 'END') {
        await apiClient.endTripWithOdometer(tripId, {
          imageUrl,
          distanceKm: distNum,
          avgFuelConsumption: fuelNum,
          isTotalOdometer,
          verifiedByUser: true,
        });
      } else {
        await apiClient.recordOdometer(tripId, {
          readingKind: action,
          label: label || (action === 'START' ? 'Trip Start Reading' : '2-Point Segment Check'),
          imageUrl,
          distanceKm: distNum,
          avgFuelConsumption: fuelNum,
          verifiedByUser: true,
        });
      }
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to save odometer reading');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Odometer Capture"
      className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="bg-white rounded-2xl border border-teal-100 shadow-2xl max-w-md w-full p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-bold text-sm text-slate-900">Odometer Extraction</h3>
            <p className="text-xs text-slate-500">{tripName}</p>
          </div>
          <button
            type="button"
            aria-label="Close odometer modal"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <label className="soft-coastal-bg rounded-xl border border-dashed border-teal-300 p-4 flex flex-col items-center justify-center gap-1.5 cursor-pointer hover:border-teal-500 transition">
          <Camera className="w-6 h-6 text-teal-700" />
          <span className="text-xs font-semibold text-teal-800">
            {uploading ? 'Extracting readings with Gemini Vision...' : 'Upload or Snap Odometer Photo'}
          </span>
          <span className="text-xs text-slate-500">Extracts distance (km) &amp; average (km/L)</span>
          <input
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => void handleFileChange(e)}
          />
        </label>

        {notes && (
          <div className="flex items-center gap-2 rounded-xl bg-teal-50 border border-teal-100 px-3 py-2 text-xs text-teal-800">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{notes}</span>
          </div>
        )}

        {error && (
          <div role="alert" className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700">
            {error}
          </div>
        )}

        <div className="space-y-3">
          <div>
            <label htmlFor="odo-label" className="text-xs font-semibold text-slate-700 block mb-1">
              Checkpoint / Segment Label (optional for 2-point checks)
            </label>
            <Input
              id="odo-label"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g., Pune to Ratnagiri stretch"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="odo-distance" className="text-xs font-semibold text-slate-700 block mb-1">
                Distance (km)
              </label>
              <Input
                id="odo-distance"
                type="number"
                step="0.1"
                value={distanceKm}
                onChange={(e) => setDistanceKm(e.target.value)}
                placeholder="214.5"
              />
            </div>
            <div>
              <label htmlFor="odo-fuel" className="text-xs font-semibold text-slate-700 block mb-1">
                Average (km/L)
              </label>
              <Input
                id="odo-fuel"
                type="number"
                step="0.1"
                value={avgFuel}
                onChange={(e) => setAvgFuel(e.target.value)}
                placeholder="18.6"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-600">
            <input
              type="checkbox"
              checked={isTotalOdometer}
              onChange={(e) => setIsTotalOdometer(e.target.checked)}
              className="rounded border-teal-300 text-teal-600 focus:ring-teal-500"
            />
            Compute distance delta from Start Odometer reading
          </label>
        </div>

        <div className="flex flex-wrap gap-2 pt-1">
          <Button
            type="button"
            variant="outline"
            className="flex-1"
            disabled={saving}
            onClick={() => void handleSave('START')}
          >
            Save Start Reading
          </Button>
          <Button
            type="button"
            variant="sky"
            className="flex-1"
            disabled={saving}
            onClick={() => void handleSave('SEGMENT')}
          >
            Save 2-Point Check
          </Button>
          <Button
            type="button"
            className="w-full"
            disabled={saving}
            onClick={() => void handleSave('END')}
          >
            Complete Trip &amp; Record End Odometer
          </Button>
        </div>
      </div>
    </div>
  );
}
