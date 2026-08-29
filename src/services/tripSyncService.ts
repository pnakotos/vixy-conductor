import { DriverProfile, ServiceType, TripService, TripStatus, DriverDocument, WalletTransaction } from '../types';
import { buildSecureHeaders, sanitizePayload } from '../utils/security';

const API_BASE_URL = (import.meta.env.VITE_ADMIN_BASE_URL || 'https://www.vhixy.site').replace(/\/$/, '');

async function apiRequest(path: string, init: RequestInit = {}) {
  const response = await fetch(`${API_BASE_URL}/php-api/api/${path}`, {
    ...init,
    headers: { ...buildSecureHeaders(), ...(init.headers || {}) },
  });
  const body = await response.json().catch(() => null);
  if (!response.ok || body?.ok === false) {
    throw new Error(body?.message || `API error ${response.status}`);
  }
  return body;
}

export interface DriverAuthResult {
  authToken: string;
  driver: Record<string, any>;
}

/** Real password-based registration against MySQL (vhixy.site); account starts unapproved. */
export async function registerDriverAccount(data: {
  cedula: string; password: string; fullName: string; phone: string; email?: string; plate: string; city?: string; servicesOffered: ServiceType[];
}): Promise<DriverAuthResult> {
  const body = await apiRequest('drivers/session.php', {
    method: 'POST',
    body: JSON.stringify(sanitizePayload({ action: 'register', ...data })),
  });
  return { authToken: body.authToken, driver: body.driver };
}

/** Real password-based login against MySQL (vhixy.site). */
export async function loginDriverAccount(cedula: string, password: string): Promise<DriverAuthResult> {
  const body = await apiRequest('drivers/session.php', {
    method: 'POST',
    body: JSON.stringify(sanitizePayload({ action: 'login', cedula, password })),
  });
  return { authToken: body.authToken, driver: body.driver };
}

/** Persists a real GPS heartbeat + history point in vixy_driver_locations. */
export async function reportDriverLocation(
  cedula: string,
  position: { lat: number; lng: number },
  online: boolean,
  tripId?: string,
): Promise<boolean> {
  try {
    await apiRequest('drivers/location.php', {
      method: 'POST',
      body: JSON.stringify(sanitizePayload({ cedula, lat: position.lat, lng: position.lng, online, tripId: tripId || undefined })),
    });
    return true;
  } catch {
    return false;
  }
}

/** Logs a real trip rejection event (vixy_trip_events) so it's auditable in the admin panel. */
export async function rejectRideOnServer(tripId: string, driverCedula: string, reason?: string): Promise<void> {
  try {
    await apiRequest('trips/reject.php', { method: 'POST', body: JSON.stringify({ tripId, driverCedula, reason }) });
  } catch {
    // Best-effort audit log; the ride was already removed from this driver's UI.
  }
}

/** Persists the passenger's post-trip rating/comment on the shared trip row. */
export async function submitPassengerRatingToServer(tripId: string, rating: number, feedback: string): Promise<boolean> {
  try {
    await apiRequest('trips/rate.php', { method: 'POST', body: JSON.stringify({ tripId, rating, feedback }) });
    return true;
  } catch {
    return false;
  }
}

/** Transmits a real emergency alert (SOS/robo/accidente/mecánico) with live GPS to the central API. */
export async function reportEmergencyToServer(
  cedula: string,
  type: 'robo' | 'accidente' | 'sos' | 'mecanico',
  position: { lat: number; lng: number },
  tripId?: string,
  notes?: string,
): Promise<{ success: boolean; alertId?: string; message: string }> {
  try {
    const body = await apiRequest('emergencies/create.php', {
      method: 'POST',
      body: JSON.stringify(sanitizePayload({ cedula, type, lat: position.lat, lng: position.lng, tripId, notes })),
    });
    return { success: true, alertId: body.alertId, message: body.message || 'Alerta transmitida' };
  } catch (error) {
    return { success: false, message: error instanceof Error ? error.message : 'No se pudo transmitir la alerta' };
  }
}

/** Loads the driver's real wallet balance + full transaction history from MySQL. */
export async function fetchWalletSummary(cedula: string): Promise<{ balanceUsd: number; transactions: WalletTransaction[] } | null> {
  try {
    const body = await apiRequest(`wallet/summary.php?cedula=${encodeURIComponent(cedula)}`);
    const transactions: WalletTransaction[] = (body.transactions || []).map((row: Record<string, any>) => ({
      id: row.id,
      date: String(row.created_at).split(' ')[0] || '',
      time: String(row.created_at).split(' ')[1]?.slice(0, 5) || '',
      type: row.type,
      amountUsd: Number(row.amount_usd),
      amountVes: row.amount_ves !== null ? Number(row.amount_ves) : undefined,
      bcvRateUsed: row.bcv_rate_used !== null ? Number(row.bcv_rate_used) : undefined,
      method: row.method || undefined,
      referenceNumber: row.reference_number || undefined,
      description: row.description || '',
      status: row.status,
    }));
    return { balanceUsd: Number(body.balanceUsd), transactions };
  } catch {
    return null;
  }
}

/** Reads editable contact values published by the central administrative web. */
export async function fetchSystemConfig(): Promise<Record<string, string>> {
  try {
    const body = await apiRequest('system/config.php');
    return body.config && typeof body.config === 'object' ? body.config : {};
  } catch {
    return {};
  }
}

/** Uploads the driver's real profile photo (stored on the server, not a hand-typed URL). */
export async function uploadDriverPhoto(cedula: string, fileBase64: string): Promise<string | null> {
  try {
    const body = await apiRequest('drivers/documents.php', {
      method: 'POST',
      body: JSON.stringify({ cedula, kind: 'photo', fileBase64 }),
    });
    return `${API_BASE_URL}/php-api/${body.url}`;
  } catch {
    return null;
  }
}

/** Uploads a real legal document (licencia, cédula, certificado médico, RCV, etc.); left "pending" for admin review. */
export async function uploadDriverDocument(cedula: string, doc: DriverDocument, fileBase64: string): Promise<boolean> {
  try {
    await apiRequest('drivers/documents.php', {
      method: 'POST',
      body: JSON.stringify(sanitizePayload({
        cedula,
        kind: 'document',
        name: doc.name,
        legalBasis: doc.legalBasis,
        documentNumber: doc.documentNumber,
        degree: doc.degree,
        requiredFor: doc.requiredFor.join(','),
        fileBase64,
      })),
    });
    return true;
  } catch {
    return false;
  }
}

function rowToTrip(row: Record<string, any>): TripService {
  return {
    id: row.id,
    serviceType: row.service_type,
    serviceName: row.service_name,
    passenger: { id: String(row.passenger_id || ''), name: row.passenger_name_snapshot || 'Pasajero Vixy', photoUrl: '', rating: 5, phone: '', totalTrips: 0 },
    pickupLocation: { address: row.pickup_address || '', cityArea: row.pickup_city_area || '', lat: Number(row.pickup_lat), lng: Number(row.pickup_lng) },
    dropoffLocation: { address: row.dropoff_address || '', cityArea: row.dropoff_city_area || '', lat: Number(row.dropoff_lat), lng: Number(row.dropoff_lng) },
    distanceKm: Number(row.distance_km || 0), durationMins: Number(row.duration_mins || 0),
    fareUsd: Number(row.fare_usd || 0), fareVes: Number(row.fare_ves || 0),
    commissionFeeUsd: Number(row.fare_usd || 0) * 0.1, driverNetEarningsUsd: Number(row.fare_usd || 0) * 0.9,
    paymentMethod: row.payment_method === 'Pago Móvil VES' ? 'Pago Móvil VES' : 'Efectivo USD',
    status: row.status, createdAt: row.created_at,
  };
}

/** Publishes the driver's live status/location to MySQL (vhixy.site) through PHP. */
export async function syncDriverPresenceToServer(
  profile: DriverProfile,
  position: { lat: number; lng: number },
): Promise<void> {
  try {
    await apiRequest('drivers/sync.php', { method: 'POST', body: JSON.stringify(sanitizePayload({ cedula: profile.cedula, fullName: profile.fullName, phone: profile.phone, email: profile.email, plate: profile.plateNumber, city: profile.city, online: profile.isActiveOnline, approved: profile.isApproved === true, lat: position.lat, lng: position.lng, vehicles: [] })) });
  } catch {
    // Connectivity is retried by the caller's next GPS heartbeat.
  }
}

/**
 * Polls MySQL (via php-api) for passenger ride requests still searching for
 * a driver, filtered to the service types this driver offers, and reports
 * each one through onRide (one at a time).
 */
export function subscribeToIncomingRides(
  driverServiceTypes: ServiceType[],
  onRide: (trip: TripService) => void,
): () => void {
  let stopped = false;
  const poll = async () => {
    try {
      const data = await apiRequest('trips/pending.php');
      if (!stopped) data.trips?.filter((row: Record<string, any>) => driverServiceTypes.includes(row.service_type)).forEach((row: Record<string, any>) => onRide(rowToTrip(row)));
    } catch { /* retry on next interval */ }
  };
  poll();
  const interval = window.setInterval(poll, 3000);
  return () => { stopped = true; window.clearInterval(interval); };
}

/** Accepts a ride using the server-side row lock in trips/accept.php. */
export async function acceptRideOnServer(tripId: string, profile: DriverProfile): Promise<boolean> {
  try {
    await apiRequest('trips/accept.php', { method: 'POST', body: JSON.stringify({ tripId, driverCedula: profile.cedula }) });
    return true;
  } catch {
    return false;
  }
}

/** Reflects a driver-side trip status change in the shared MySQL trip row. */
export async function updateRideStatusOnServer(
  tripId: string,
  status: TripStatus,
  cancelReason?: string,
): Promise<boolean> {
  try {
    await apiRequest('trips/status.php', { method: 'POST', body: JSON.stringify({ tripId, status, cancelReason }) });
    return true;
  } catch {
    return false;
  }
}
