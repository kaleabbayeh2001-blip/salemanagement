/**
 * useGpsCapture
 *
 * Acquires a fresh, high-accuracy GPS fix and rejects stale / low-accuracy
 * readings.
 *
 * Strategy:
 *  1. Start watchPosition with maximumAge:0 so the browser never serves a
 *     cached position.
 *  2. Accept the first reading whose accuracy ≤ ACCURACY_THRESHOLD_M.
 *  3. Keep watching up to TIMEOUT_MS; on timeout accept the best reading if
 *     accuracy ≤ MAX_ACCURACY_M, otherwise fail with a clear message.
 *  4. Expose `liveAccuracy` (updated continuously during capture) so the UI
 *     can show "Acquiring GPS fix… current accuracy ±Xm" and offer a
 *     "Use this fix (±Xm)" button.
 *
 * Accuracy thresholds (tightened for outlet registration precision):
 *   ≤ 20 m  → accept immediately — GPS chip lock (outdoor, open sky)
 *   ≤ 50 m  → accept immediately — assisted GPS, good enough
 *   50–80 m → warn but allow save — marginal, usually still usable
 *   > 150 m → reject — cell-tower fallback or indoor signal
 */

import { useState, useRef, useCallback } from 'react';

const ACCURACY_THRESHOLD_M = 20;   // accept immediately if accuracy ≤ this (was 50)
const WARN_ACCURACY_M      = 50;   // show warning if accuracy is between this and threshold (was 150)
const MAX_ACCURACY_M       = 150;  // never save a reading worse than this (was 300)
const TIMEOUT_MS           = 30_000; // give up after 30 s (was 20 s — more time to find a good fix)

export interface GpsCaptureState {
  /** true while actively waiting for a fix */
  capturing: boolean;
  /** accuracy in metres of the last accepted fix, null if no fix yet */
  gpsAccuracy: number | null;
  /**
   * Best accuracy seen so far DURING capture — updated as readings arrive.
   * Use to show "Acquiring GPS fix… current accuracy ±Xm" and a
   * "Use this fix (±Xm)" manual-accept button.
   * Null when not currently capturing.
   */
  liveAccuracy: number | null;
  /** human-readable error, empty string when none */
  error: string;
  /** warning message (poor accuracy but still usable), empty string when none */
  warning: string;
}

export interface GpsCaptureResult {
  state: GpsCaptureState;
  /** Call this when the user taps "Capture GPS" */
  capture: () => void;
  /**
   * Call this to manually accept the current live reading without waiting
   * for the full timeout — only valid while state.capturing is true and
   * state.liveAccuracy is not null.
   */
  useCurrent: () => void;
}

export function useGpsCapture(
  onSuccess: (lat: number, lng: number, accuracy: number) => void,
): GpsCaptureResult {
  const [state, setState] = useState<GpsCaptureState>({
    capturing: false,
    gpsAccuracy: null,
    liveAccuracy: null,
    error: '',
    warning: '',
  });

  const watchIdRef  = useRef<number | null>(null);
  const timerRef    = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bestPosRef  = useRef<GeolocationPosition | null>(null);

  const cleanup = useCallback(() => {
    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const accept = useCallback((pos: GeolocationPosition) => {
    cleanup();
    const acc = Math.round(pos.coords.accuracy);
    const warning =
      acc > WARN_ACCURACY_M
        ? `Low accuracy (±${acc} m). Move outdoors and retry for a better fix.`
        : '';
    setState({ capturing: false, gpsAccuracy: acc, liveAccuracy: null, error: '', warning });
    onSuccess(pos.coords.latitude, pos.coords.longitude, acc);
  }, [cleanup, onSuccess]);

  const capture = useCallback(() => {
    if (!navigator.geolocation) {
      setState(s => ({
        ...s,
        error: 'GPS is not available on this device.',
        capturing: false,
        liveAccuracy: null,
      }));
      return;
    }

    cleanup();
    bestPosRef.current = null;

    setState({ capturing: true, gpsAccuracy: null, liveAccuracy: null, error: '', warning: '' });

    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        // Track the best (most accurate) fix seen so far
        if (
          bestPosRef.current === null ||
          pos.coords.accuracy < bestPosRef.current.coords.accuracy
        ) {
          bestPosRef.current = pos;
          // Update liveAccuracy so UI can display progress
          setState(s => s.capturing ? { ...s, liveAccuracy: Math.round(pos.coords.accuracy) } : s);
        }

        if (pos.coords.accuracy <= ACCURACY_THRESHOLD_M) {
          accept(pos);
        }
        // Otherwise keep watching; timeout will force-accept the best we have
      },
      (err) => {
        cleanup();
        const messages: Record<number, string> = {
          1: 'Location permission denied. Allow location access in your browser settings.',
          2: 'GPS signal unavailable. Move outdoors and try again.',
          3: 'GPS timed out. Move to an open area and try again.',
        };
        setState(s => ({
          ...s,
          capturing: false,
          liveAccuracy: null,
          error: messages[err.code] ?? `GPS error: ${err.message}`,
        }));
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: TIMEOUT_MS },
    );

    // Hard timeout: use best reading if it meets the threshold, else fail
    timerRef.current = setTimeout(() => {
      cleanup();
      if (bestPosRef.current) {
        const acc = Math.round(bestPosRef.current.coords.accuracy);
        if (acc <= MAX_ACCURACY_M) {
          accept(bestPosRef.current);
        } else {
          setState(s => ({
            ...s,
            capturing: false,
            liveAccuracy: null,
            error: `Could not get a good fix (best was ±${acc} m). Move outdoors, away from buildings, and try again.`,
          }));
        }
      } else {
        setState(s => ({
          ...s,
          capturing: false,
          liveAccuracy: null,
          error: 'No GPS signal received. Move outdoors and try again.',
        }));
      }
    }, TIMEOUT_MS);
  }, [cleanup, accept]);

  /**
   * Manually accept the current live reading — called when user taps
   * "Use this fix (±Xm)" during capture.
   */
  const useCurrent = useCallback(() => {
    if (bestPosRef.current) {
      const acc = Math.round(bestPosRef.current.coords.accuracy);
      if (acc <= MAX_ACCURACY_M) {
        accept(bestPosRef.current);
      } else {
        cleanup();
        setState(s => ({
          ...s,
          capturing: false,
          liveAccuracy: null,
          error: `Current fix is too inaccurate (±${acc} m). Move outdoors and try again.`,
        }));
      }
    }
  }, [accept, cleanup]);

  return { state, capture, useCurrent };
}
