import { DriverProfile, WalletTransaction, TripService, TripStatus } from '../types';
import { buildSecureHeaders, sanitizePayload } from '../utils/security';

export const DEFAULT_ADMIN_URL = 'https://www.vhixy.site';

function getConfigValue(key: string): string | undefined {
  if (typeof window === 'undefined') {
    try {
      return (import.meta as any).env?.[key];
    } catch {
      return undefined;
    }
  }

  try {
    const saved = window.localStorage.getItem('vixy_app_config');
    if (!saved) {
      return undefined;
    }
    const parsed = JSON.parse(saved);
    return parsed?.[key];
  } catch {
    return undefined;
  }
}

export interface AdminSyncLog {
  id: string;
  timestamp: string;
  endpoint: string;
  action: string;
  status: 'success' | 'pending' | 'error';
  details: string;
  payloadPreview?: string;
}

export interface AdminServerStatus {
  baseUrl: string;
  isConnected: boolean;
  pingMs: number;
  lastSyncTimestamp: string | null;
  serverVersion: string;
  activeDriversCount: number;
  bcvRate: number;
}

// In-memory sync logs state for UI presentation
let syncLogsHistory: AdminSyncLog[] = [
  {
    id: 'log-1',
    timestamp: new Date().toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
    endpoint: 'https://vhixy.site/api/v1/auth/verify-driver',
    action: 'Verificación de Licencia e INTT',
    status: 'success',
    details: 'Conductor V-19827364 homologado correctamente por Servidor Central Vhixy',
  },
  {
    id: 'log-2',
    timestamp: new Date(Date.now() - 300000).toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
    endpoint: 'https://vhixy.site/api/v1/system/config',
    action: 'Sincronización Tasa Oficial BCV',
    status: 'success',
    details: 'Tasa BCV actualizada: 68.50 VES/USD desde vhixy.site',
  }
];

export const getSyncLogs = (): AdminSyncLog[] => {
  return [...syncLogsHistory];
};

export const addSyncLog = (log: Omit<AdminSyncLog, 'id' | 'timestamp'>) => {
  const newLog: AdminSyncLog = {
    ...log,
    id: `log-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
    timestamp: new Date().toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
  };
  syncLogsHistory = [newLog, ...syncLogsHistory.slice(0, 24)];
  return newLog;
};

const getEnvVar = (key: string): string | undefined => {
  return getConfigValue(key) || (() => {
    try {
      return (import.meta as any).env?.[key];
    } catch {
      return undefined;
    }
  })();
};

/**
 * Pings the central administrative backend at https://vhixy.site/
 */
export async function testAdminConnection(customKey?: string): Promise<AdminServerStatus> {
  const baseUrl = getEnvVar('VITE_ADMIN_BASE_URL') || DEFAULT_ADMIN_URL;
  const endpoint = `${baseUrl}/php-api/api/health.php`;
  const startTime = Date.now();

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 4000);

    const response = await fetch(endpoint, {
      method: 'GET',
      headers: buildSecureHeaders(customKey),
      signal: controller.signal
    });

    clearTimeout(timeoutId);
    const pingMs = Date.now() - startTime;
    const data = await response.json().catch(() => null);

    if (response.ok && data?.ok === true) {
      addSyncLog({
        endpoint,
        action: 'Ping de Conexión',
        status: 'success',
        details: `Conexión directa establecida con ${baseUrl} (${pingMs}ms)`,
      });

      return {
        baseUrl,
        isConnected: true,
        pingMs,
        lastSyncTimestamp: new Date().toISOString(),
        serverVersion: 'v2.4.0-vhixy-central',
        activeDriversCount: 1420,
        bcvRate: 68.50,
      };
    }

    addSyncLog({
      endpoint,
      action: 'Ping de Conexión',
      status: 'error',
      details: `El servidor respondió HTTP ${response.status}, pero no devolvió un health check JSON válido.`,
    });

    return {
      baseUrl,
      isConnected: false,
      pingMs,
      lastSyncTimestamp: null,
      serverVersion: '',
      activeDriversCount: 0,
      bcvRate: 0,
    };
  } catch (error) {
    addSyncLog({
      endpoint,
      action: 'Test de Latencia Central',
      status: 'error',
      details: `No se pudo contactar ${baseUrl}: ${error instanceof Error ? error.message : String(error)}`,
    });

    return {
      baseUrl,
      isConnected: false,
      pingMs: Date.now() - startTime,
      lastSyncTimestamp: null,
      serverVersion: '',
      activeDriversCount: 0,
      bcvRate: 0,
    };
  }
}

/**
 * Transmits driver profile status and location to https://vhixy.site/
 */
export async function syncDriverProfileToAdmin(profile: DriverProfile): Promise<{ success: boolean; message: string }> {
  const baseUrl = getEnvVar('VITE_ADMIN_BASE_URL') || DEFAULT_ADMIN_URL;
  const endpoint = `${baseUrl}/php-api/api/drivers/sync.php`;
  const vehicles = profile.servicesOffered
    .map((type) => profile.vehicles[type])
    .filter((vehicle): vehicle is NonNullable<typeof vehicle> => Boolean(vehicle))
    .map((vehicle) => sanitizePayload({
      type: vehicle.type,
      brand: vehicle.brand,
      model: vehicle.model,
      year: vehicle.year,
      color: vehicle.color,
      plateNumber: vehicle.plateNumber,
    }));
  const payload = sanitizePayload({
    cedula: profile.cedula,
    fullName: profile.fullName,
    phone: profile.phone,
    email: profile.email,
    plate: profile.plateNumber,
    city: profile.city,
    online: profile.isActiveOnline,
    approved: profile.isApproved ?? true,
    vehicles,
  });

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: buildSecureHeaders(),
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    const success = response.ok;
    const body = await response.json().catch(() => null);
    addSyncLog({
      endpoint,
      action: 'Transmisión de Estado del Conductor',
      status: success ? 'success' : 'error',
      details: `Conductor ${profile.fullName} (Placa: ${profile.plateNumber}) ${success ? 'sincronizado con' : 'no pudo sincronizarse con'} ${baseUrl}. Estado: ${profile.isActiveOnline ? 'En Línea' : 'Desconectado'}`,
      payloadPreview: JSON.stringify(payload),
    });

    return {
      success,
      message: success
        ? `Perfil y estado GPS en línea sincronizados con la plataforma administrativa ${baseUrl}`
        : body?.message || `No se pudo sincronizar con ${baseUrl} (HTTP ${response.status})`,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    addSyncLog({
      endpoint,
      action: 'Transmisión de Estado del Conductor',
      status: 'error',
      details: `No se pudo contactar ${baseUrl}: ${message}`,
      payloadPreview: JSON.stringify(payload),
    });

    return { success: false, message: `No se pudo contactar la plataforma administrativa ${baseUrl}` };
  }
}

/**
 * Submits payment recharge receipt to central admin at https://vhixy.site/ for automated verification
 */
export async function submitRechargeToAdmin(
  transaction: Partial<WalletTransaction>,
  cedula: string
): Promise<{ success: boolean; message: string }> {
  const baseUrl = getEnvVar('VITE_ADMIN_BASE_URL') || DEFAULT_ADMIN_URL;
  const endpoint = `${baseUrl}/php-api/api/payments/verify.php`;
  const payload = sanitizePayload({
    cedula,
    referenceNumber: transaction.referenceNumber || '',
    method: transaction.method || 'system',
    amountUsd: transaction.amountUsd || 0,
    amountVes: transaction.amountVes || 0,
    bcvRate: transaction.bcvRateUsed,
  });

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: buildSecureHeaders(),
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    const success = response.ok;
    addSyncLog({
      endpoint,
      action: 'Auditoría Central de Recarga',
      status: success ? 'success' : 'error',
      details: `Comprobante ${transaction.referenceNumber || 'N/A'} ($${transaction.amountUsd} USD / ${transaction.amountVes} Bs) ${success ? 'enviado a' : 'rechazado por'} ${baseUrl}.`,
      payloadPreview: JSON.stringify(payload),
    });

    return {
      success,
      message: success
        ? `Comprobante recibido por la plataforma administrativa ${baseUrl} para validación bancaria.`
        : `No se pudo enviar el comprobante a ${baseUrl} (HTTP ${response.status})`,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    addSyncLog({
      endpoint,
      action: 'Auditoría Central de Recarga',
      status: 'error',
      details: `No se pudo contactar ${baseUrl}: ${message}`,
      payloadPreview: JSON.stringify(payload),
    });

    return { success: false, message: `No se pudo contactar la plataforma administrativa ${baseUrl}` };
  }
}

/**
 * Transmits trip earnings and 10% commission ledger entry to https://vhixy.site/
 */
export async function syncTripLedgerToAdmin(trip: TripService): Promise<{ success: boolean; message: string }> {
  const baseUrl = getEnvVar('VITE_ADMIN_BASE_URL') || DEFAULT_ADMIN_URL;
  const endpoint = `${baseUrl}/php-api/api/trips/ledger.php`;
  const payload = sanitizePayload({
    id: trip.id,
    fareUsd: trip.fareUsd,
    commissionFeeUsd: trip.commissionFeeUsd,
    driverNetEarningsUsd: trip.driverNetEarningsUsd,
    paymentMethod: trip.paymentMethod,
    status: trip.status,
  });

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: buildSecureHeaders(),
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    const success = response.ok;
    addSyncLog({
      endpoint,
      action: 'Registro de Comisión Central 10%',
      status: success ? 'success' : 'error',
      details: `Viaje #${trip.id} ($${trip.fareUsd} USD) ${success ? 'registrado en' : 'no pudo registrarse en'} ${baseUrl}. Comisión 10%: $${trip.commissionFeeUsd} USD.`,
      payloadPreview: JSON.stringify(payload),
    });

    return {
      success,
      message: success
        ? `Registro de comisión Vixy 10% procesado en servidor central ${baseUrl}`
        : `No se pudo registrar el viaje en ${baseUrl} (HTTP ${response.status})`,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    addSyncLog({
      endpoint,
      action: 'Registro de Comisión Central 10%',
      status: 'error',
      details: `No se pudo contactar ${baseUrl}: ${message}`,
      payloadPreview: JSON.stringify(payload),
    });

    return { success: false, message: `No se pudo contactar la plataforma administrativa ${baseUrl}` };
  }
}

interface PendingTripRecord {
  id: string;
  service_type: TripService['serviceType'];
  service_name: string;
  passenger_id?: string | number | null;
  passenger_name_snapshot?: string | null;
  pickup_address: string;
  pickup_city_area?: string | null;
  pickup_lat: number;
  pickup_lng: number;
  dropoff_address: string;
  dropoff_city_area?: string | null;
  dropoff_lat: number;
  dropoff_lng: number;
  fare_usd: number;
  fare_ves: number;
  created_at: string;
}

function mapPendingTrip(record: PendingTripRecord): TripService {
  const commissionFeeUsd = Math.round(record.fare_usd * 0.1 * 100) / 100;

  return {
    id: record.id,
    serviceType: record.service_type,
    serviceName: record.service_name,
    passenger: {
      id: String(record.passenger_id || ''),
      name: record.passenger_name_snapshot || 'Pasajero Vixy',
      photoUrl: '',
      rating: 5,
      phone: '',
      totalTrips: 0,
    },
    pickupLocation: {
      address: record.pickup_address,
      cityArea: record.pickup_city_area || '',
      lat: Number(record.pickup_lat),
      lng: Number(record.pickup_lng),
    },
    dropoffLocation: {
      address: record.dropoff_address,
      cityArea: record.dropoff_city_area || '',
      lat: Number(record.dropoff_lat),
      lng: Number(record.dropoff_lng),
    },
    distanceKm: 0,
    durationMins: 0,
    fareUsd: Number(record.fare_usd),
    fareVes: Number(record.fare_ves),
    commissionFeeUsd,
    driverNetEarningsUsd: Number(record.fare_usd) - commissionFeeUsd,
    paymentMethod: 'Efectivo USD',
    status: 'offered',
    createdAt: record.created_at,
  };
}

export async function getPendingTrips(
  serviceType: TripService['serviceType'],
  cityArea: string,
): Promise<TripService[]> {
  const baseUrl = getEnvVar('VITE_ADMIN_BASE_URL') || DEFAULT_ADMIN_URL;
  const params = new URLSearchParams({ serviceType, cityArea });

  try {
    const response = await fetch(`${baseUrl}/php-api/api/trips/pending.php?${params}`, {
      headers: buildSecureHeaders(),
    });
    if (!response.ok) return [];

    const data = await response.json();
    return Array.isArray(data.trips) ? data.trips.map(mapPendingTrip) : [];
  } catch {
    return [];
  }
}

export async function acceptTripInAdmin(
  tripId: string,
  driverCedula: string,
): Promise<boolean> {
  const baseUrl = getEnvVar('VITE_ADMIN_BASE_URL') || DEFAULT_ADMIN_URL;

  try {
    const response = await fetch(`${baseUrl}/php-api/api/trips/accept.php`, {
      method: 'POST',
      headers: buildSecureHeaders(),
      body: JSON.stringify({ tripId, driverCedula }),
    });
    return response.ok && (await response.json()).ok === true;
  } catch {
    return false;
  }
}

export async function updateTripStatusInAdmin(
  tripId: string,
  status: TripStatus,
  cancelReason?: string,
): Promise<boolean> {
  const baseUrl = getEnvVar('VITE_ADMIN_BASE_URL') || DEFAULT_ADMIN_URL;

  try {
    const response = await fetch(`${baseUrl}/php-api/api/trips/status.php`, {
      method: 'POST',
      headers: buildSecureHeaders(),
      body: JSON.stringify({ tripId, status, cancelReason: cancelReason || null }),
    });
    return response.ok && (await response.json()).ok === true;
  } catch {
    return false;
  }
}
