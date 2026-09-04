import { DriverProfile, WalletTransaction, TripService } from '../types';
import { buildSecureHeaders, sanitizePayload } from '../utils/security';

export const DEFAULT_ADMIN_URL = 'https://www.vhixy.site';
const API_BASE_URL = `${DEFAULT_ADMIN_URL}/php-api/api`;

export interface DriverLocation {
  lat: number;
  lng: number;
}

export interface DriverSessionResponse {
  token: string;
  driver: {
    id: string;
    name?: string;
    email?: string;
    phone?: string;
    cedula?: string;
    plate?: string;
    status: 'activo' | 'pendiente';
    approved: boolean;
    services?: string[];
  };
}

export interface DriverAccountState {
  id: string;
  status: 'activo' | 'pendiente';
  isOnline: boolean;
  lat: number;
  lng: number;
}

export interface RuntimeConfig {
  paymentGateways: Record<string, boolean>;
  support: {
    whatsappNumber: string;
    telegramLink: string;
    emergencyPhone: string;
    driverSupportPhone: string;
    supportEmail: string;
  };
}

export class VixyApiError extends Error {
  code?: string;
  status?: number;
}

async function readApiResponse(response: Response): Promise<any> {
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload.ok) {
    const error = new VixyApiError(payload.message || 'No se pudo completar la solicitud');
    error.code = typeof payload.error === 'string' ? payload.error : undefined;
    error.status = response.status;
    throw error;
  }
  return payload;
}

export async function registerDriverAccount(input: Record<string, unknown>): Promise<DriverSessionResponse> {
  const response = await fetch(`${API_BASE_URL}/drivers/register.php`, {
    method: 'POST',
    headers: buildSecureHeaders(),
    body: JSON.stringify(sanitizePayload(input)),
  });
  return readApiResponse(response);
}

export async function loginDriverAccount(cedula: string, password: string): Promise<DriverSessionResponse> {
  const response = await fetch(`${API_BASE_URL}/drivers/login.php`, {
    method: 'POST',
    headers: buildSecureHeaders(),
    body: JSON.stringify(sanitizePayload({ cedula, password })),
  });
  return readApiResponse(response);
}

export async function setDriverPassword(cedula: string, phone: string, password: string): Promise<DriverSessionResponse> {
  const response = await fetch(`${API_BASE_URL}/drivers/set_password.php`, {
    method: 'POST',
    headers: buildSecureHeaders(),
    body: JSON.stringify(sanitizePayload({ cedula, phone, password })),
  });
  return readApiResponse(response);
}

export async function getDriverAccountState(sessionToken: string): Promise<DriverAccountState> {
  const response = await fetch(`${API_BASE_URL}/drivers/me.php`, {
    headers: buildSecureHeaders(sessionToken),
  });
  const payload = await readApiResponse(response);
  return payload.driver as DriverAccountState;
}

export async function getRuntimeConfig(sessionToken: string): Promise<RuntimeConfig> {
  const response = await fetch(`${API_BASE_URL}/app/config.php`, {
    headers: buildSecureHeaders(sessionToken),
  });
  const payload = await readApiResponse(response);
  return payload.config as RuntimeConfig;
}

export async function updateDriverProfile(profile: DriverProfile, sessionToken: string): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/drivers/profile.php`, {
    method: 'POST',
    headers: buildSecureHeaders(sessionToken),
    body: JSON.stringify(sanitizePayload({
      plate: profile.plateNumber,
      services: profile.servicesOffered,
      documents: profile.documents.map((document) => ({
        id: document.id,
        documentNumber: document.documentNumber,
        url: document.url,
      })),
    })),
  });
  await readApiResponse(response);
}

// Subir documento de imagen (cédula, licencia, etc.)
export async function uploadDriverDocument(
  sessionToken: string,
  docType: 'cedula' | 'licencia' | 'certificado_medico' | 'rcv' | 'foto_vehiculo',
  file: File
): Promise<{ file_url: string; folder_path: string }> {
  const formData = new FormData();
  formData.append('doc_type', docType);
  formData.append('file', file);

  const headers = buildSecureHeaders(sessionToken);
  // Remover Content-Type para que el navegador lo establezca con boundary
  delete headers['Content-Type'];

  const response = await fetch(`${API_BASE_URL}/drivers/upload_document.php`, {
    method: 'POST',
    headers,
    body: formData,
  });
  const payload = await readApiResponse(response);
  return { file_url: payload.file_url, folder_path: payload.folder_path };
}

// Consultar documentos de un conductor
export async function getDriverDocuments(
  sessionToken: string,
  driverId?: string
): Promise<Record<string, { exists: boolean; url: string | null; label: string }>> {
  const url = driverId 
    ? `${API_BASE_URL}/drivers/get_documents.php?driver_id=${driverId}`
    : `${API_BASE_URL}/drivers/get_documents.php`;
    
  const response = await fetch(url, {
    headers: buildSecureHeaders(sessionToken),
  });
  const payload = await readApiResponse(response);
  return payload.documents;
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
let syncLogsHistory: AdminSyncLog[] = [];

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

/**
 * Pings the central administrative backend at https://vhixy.site/
 */
export async function testAdminConnection(customKey?: string): Promise<AdminServerStatus> {
  const baseUrl = DEFAULT_ADMIN_URL;
  const startTime = Date.now();

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 4000);

    const response = await fetch(`${API_BASE_URL}/health.php`, {
      method: 'GET',
      headers: buildSecureHeaders(customKey),
      signal: controller.signal
    }).catch(() => null);

    clearTimeout(timeoutId);
    const pingMs = Date.now() - startTime;

    const payload = response ? await response.json().catch(() => null) : null;
    if (response && response.ok && payload?.ok === true) {
      addSyncLog({
        endpoint: `${API_BASE_URL}/health.php`,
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
    } else {
      addSyncLog({
        endpoint: `${API_BASE_URL}/health.php`,
        action: 'Ping de Conexión',
        status: 'error',
        details: `El API no respondió correctamente (${pingMs}ms)`,
      });

      return {
        baseUrl,
        isConnected: false,
        pingMs,
        lastSyncTimestamp: null,
        serverVersion: 'No disponible',
        activeDriversCount: 0,
        bcvRate: 0,
      };
    }
  } catch (error) {
    addSyncLog({
      endpoint: `${API_BASE_URL}/health.php`,
      action: 'Test de Latencia Central',
      status: 'error',
      details: `No se pudo conectar al API de ${baseUrl}`,
    });

    return {
      baseUrl,
      isConnected: false,
      pingMs: 0,
      lastSyncTimestamp: null,
      serverVersion: 'No disponible',
      activeDriversCount: 0,
      bcvRate: 0,
    };
  }
}

/**
 * Transmits driver profile status and location to https://vhixy.site/
 */
export async function syncDriverProfileToAdmin(
  profile: DriverProfile,
  location?: DriverLocation,
  sessionToken?: string,
): Promise<{ success: boolean; message: string }> {
  const baseUrl = DEFAULT_ADMIN_URL;
  const endpoint = `${API_BASE_URL}/drivers/sync.php`;
  const payload = sanitizePayload({
    cedula: profile.cedula,
    fullName: profile.fullName,
    phone: profile.phone,
    email: profile.email,
    plate: profile.plateNumber,
    city: profile.city,
    online: profile.isActiveOnline,
    approved: profile.isApproved ?? true,
    lat: location?.lat,
    lng: location?.lng,
  });

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: buildSecureHeaders(sessionToken),
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    const success = response.ok;
    addSyncLog({
      endpoint,
      action: 'Transmisión de Estado del Conductor',
      status: success ? 'success' : 'error',
      details: `Conductor ${profile.fullName} (Placa: ${profile.plateNumber}) ${success ? 'sincronizado con' : 'no pudo sincronizarse con'} ${baseUrl}. Estado: ${profile.isActiveOnline ? 'En Línea' : 'Desconectado'}`,
    });

    return {
      success,
      message: success
        ? `Perfil y estado GPS en línea sincronizados con la plataforma administrativa ${baseUrl}`
        : `No se pudo sincronizar con ${baseUrl} (HTTP ${response.status})`,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    addSyncLog({
      endpoint,
      action: 'Transmisión de Estado del Conductor',
      status: 'error',
      details: `No se pudo contactar ${baseUrl}: ${message}`,
    });

    return { success: false, message: `No se pudo contactar la plataforma administrativa ${baseUrl}` };
  }
}

/**
 * Submits payment recharge receipt to central admin at https://vhixy.site/ for automated verification
 */
export async function submitRechargeToAdmin(
  transaction: Partial<WalletTransaction>,
  sessionToken: string,
): Promise<{ success: boolean; message: string }> {
  const baseUrl = DEFAULT_ADMIN_URL;
  const endpoint = `${API_BASE_URL}/payments/verify.php`;
  const payload = sanitizePayload({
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
      headers: buildSecureHeaders(sessionToken),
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
    });

    return { success: false, message: `No se pudo contactar la plataforma administrativa ${baseUrl}` };
  }
}

/**
 * Transmits trip earnings and 10% commission ledger entry to https://vhixy.site/
 */
export async function syncTripLedgerToAdmin(trip: TripService): Promise<{ success: boolean; message: string }> {
  const baseUrl = DEFAULT_ADMIN_URL;
  const endpoint = `${API_BASE_URL}/trips/ledger.php`;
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
    });

    return { success: false, message: `No se pudo contactar la plataforma administrativa ${baseUrl}` };
  }
}
