import { useEffect, useRef, useState } from 'react';
import api from '../api/client';

interface LocationTrackingOptions {
  /** How often (ms) to send a ping even if position hasn't changed. Default 60 000 ms. */
  intervalMs?: number;
  /** Optional delivery ID to attach to each ping. */
  deliveryId?: string | null;
}

interface TrackingStatus {
  active: boolean;
  error: string | null;
  lastPingAt: Date | null;
}

/**
 * Watches the device's GPS position and periodically POSTs it to
 * POST /api/tracking/location.  Works for both SALES_PERSON and ORDER_BOOKER roles.
 *
 * Call this once at the top of a dashboard that should stay tracked while
 * the page is open.  The watcher stops automatically on unmount.
 */
export function useLocationTracking({
  intervalMs = 60_000,
  deliveryId = null,
}: LocationTrackingOptions = {}): TrackingStatus {
  const [status, setStatus] = useState<TrackingStatus>({
    active: false,
    error: null,
    lastPingAt: null,
  });

  // Keep a stable ref to the latest deliveryId without restarting the watcher
  const deliveryIdRef = useRef(deliveryId);
  useEffect(() => { deliveryIdRef.current = deliveryId; }, [deliveryId]);

  useEffect(() => {
    if (!navigator.geolocation) {
      setStatus(s => ({ ...s, error: 'Geolocation is not supported by this browser.' }));
      return;
    }

    let watchId: number | null = null;
    // Holds the most recent position so the interval timer can send it
    let lastPosition: GeolocationPosition | null = null;
    let sendTimer: ReturnType<typeof setInterval> | null = null;
    let mounted = true;

    const sendPosition = async (position: GeolocationPosition) => {
      if (!mounted) return;
      try {
        await api.post('/tracking/location', {
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          accuracy: position.coords.accuracy ?? null,
          heading: position.coords.heading ?? null,
          speed: position.coords.speed ?? null,
          deliveryId: deliveryIdRef.current ?? null,
        });
        if (mounted) {
          setStatus({ active: true, error: null, lastPingAt: new Date() });
        }
      } catch (err: any) {
        if (mounted) {
          // Non-fatal – keep trying; surface the error for display
          const msg = err?.response?.data?.error || err?.message || 'Failed to send location';
          setStatus(s => ({ ...s, error: msg }));
        }
      }
    };

    // Called each time the device reports a new position
    const onPosition = (position: GeolocationPosition) => {
      lastPosition = position;
      sendPosition(position);
    };

    const onError = (err: GeolocationPositionError) => {
      if (!mounted) return;
      const messages: Record<number, string> = {
        1: 'Location permission denied. Please allow location access.',
        2: 'Location unavailable.',
        3: 'Location request timed out.',
      };
      setStatus(s => ({ ...s, active: false, error: messages[err.code] || 'Unknown geolocation error.' }));
    };

    watchId = navigator.geolocation.watchPosition(onPosition, onError, {
      enableHighAccuracy: true,
      maximumAge: 10_000,
      timeout: 15_000,
    });

    // Heartbeat: re-send the last known position on each interval even if
    // the device hasn't moved (keeps the "last seen" timestamp fresh)
    sendTimer = setInterval(() => {
      if (lastPosition && mounted) {
        sendPosition(lastPosition);
      }
    }, intervalMs);

    return () => {
      mounted = false;
      if (watchId !== null) navigator.geolocation.clearWatch(watchId);
      if (sendTimer !== null) clearInterval(sendTimer);
    };
  }, [intervalMs]); // Only restart if intervalMs changes

  return status;
}
