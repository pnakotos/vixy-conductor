import { DriverProfile } from '../types';
import { buildSecureHeaders, maskSensitiveKey } from '../utils/security';
import { loadAppConfig } from '../config/appConfig';

export type DiagnosticStatus = 'idle' | 'running' | 'success' | 'warning' | 'error';

export interface DiagnosticResult {
  id: string;
  label: string;
  description: string;
  method: string;
  endpoint: string;
  status: DiagnosticStatus;
  httpStatus?: number;
  latencyMs?: number;
  message: string;
  responsePreview?: string;
}

interface RunOptions {
  method?: 'GET' | 'POST';
  body?: Record<string, unknown>;
}

/** Performs one raw HTTP call and captures timing/status without throwing, for diagnostic display. */
async function probe(baseUrl: string, path: string, opts: RunOptions = {}): Promise<{
  ok: boolean; httpStatus: number; latencyMs: number; message: string; responsePreview: string;
}> {
  const url = `${baseUrl}/php-api/api/${path}`;
  const startedAt = performance.now();

  try {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 8000);

    const response = await fetch(url, {
      method: opts.method || 'GET',
      headers: { ...buildSecureHeaders(), ...(opts.body ? { 'Content-Type': 'application/json' } : {}) },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      signal: controller.signal,
    });
    window.clearTimeout(timeoutId);

    const latencyMs = Math.round(performance.now() - startedAt);
    const text = await response.text();
    let parsed: any = null;
    try { parsed = JSON.parse(text); } catch { /* non-JSON response */ }

    const preview = text.length > 400 ? `${text.slice(0, 400)}…` : text;
    const ok = response.ok && parsed?.ok !== false;
    const message = ok
      ? (parsed?.message || 'Respuesta OK')
      : (parsed?.message || `HTTP ${response.status}`);

    return { ok, httpStatus: response.status, latencyMs, message, responsePreview: preview };
  } catch (error) {
    const latencyMs = Math.round(performance.now() - startedAt);
    const message = error instanceof Error && error.name === 'AbortError'
      ? 'Tiempo de espera agotado (sin respuesta del servidor en 8s)'
      : error instanceof Error ? error.message : 'No se pudo contactar el servidor';
    return { ok: false, httpStatus: 0, latencyMs, message, responsePreview: message };
  }
}

export interface DiagnosticDefinition {
  id: string;
  label: string;
  description: string;
  method: string;
  endpoint: string;
  writesData: boolean;
  run: () => Promise<Omit<DiagnosticResult, 'id' | 'label' | 'description' | 'method' | 'endpoint'>>;
}

/** Builds the full battery of live connectivity checks against php-api (vhixy.site). */
export function buildDiagnostics(
  profile: DriverProfile,
  position: { lat: number; lng: number },
): DiagnosticDefinition[] {
  const config = loadAppConfig();
  const baseUrl = config.adminBaseUrl.replace(/\/$/, '');
  const cedula = profile.cedula || '';

  const toResult = (r: Awaited<ReturnType<typeof probe>>): Omit<DiagnosticResult, 'id' | 'label' | 'description' | 'method' | 'endpoint'> => ({
    status: r.ok ? 'success' : 'error',
    httpStatus: r.httpStatus,
    latencyMs: r.latencyMs,
    message: r.message,
    responsePreview: r.responsePreview,
  });

  const tests: DiagnosticDefinition[] = [
    {
      id: 'config',
      label: 'Configuración local',
      description: 'Verifica que exista una clave de interconexión y una URL de servidor configuradas antes de probar la red.',
      method: '—',
      endpoint: baseUrl,
      writesData: false,
      run: async () => {
        const hasKey = Boolean(config.interconnectionKey || (import.meta as any).env?.VITE_INTERCONNECTION_KEY);
        if (!hasKey) {
          return { status: 'error', message: 'No hay clave de interconexión configurada (VITE_INTERCONNECTION_KEY o Ajustes).', responsePreview: '' };
        }
        return {
          status: 'success',
          message: `Servidor: ${baseUrl} · Clave: ${maskSensitiveKey(config.interconnectionKey)}`,
          responsePreview: '',
        };
      },
    },
    {
      id: 'health',
      label: 'Ping al servidor central',
      description: 'Comprueba que https://vhixy.site/php-api/api/health.php responde (sin depender de la base de datos).',
      method: 'GET',
      endpoint: 'health.php',
      writesData: false,
      run: async () => toResult(await probe(baseUrl, 'health.php')),
    },
    {
      id: 'driver-lookup',
      label: 'Lectura del conductor en MySQL',
      description: 'Busca este conductor (por cédula) en vixy_drivers para confirmar que la app y el servidor leen la misma base.',
      method: 'GET',
      endpoint: `drivers/status.php?cedula=${cedula}`,
      writesData: false,
      run: async () => {
        if (!cedula) return { status: 'warning', message: 'No hay conductor con sesión iniciada para probar.', responsePreview: '' };
        return toResult(await probe(baseUrl, `drivers/status.php?cedula=${encodeURIComponent(cedula)}`));
      },
    },
    {
      id: 'trips-pending',
      label: 'Canal de solicitudes de viaje',
      description: 'Consulta vixy_trips en busca de viajes ofrecidos; confirma que el polling de solicitudes entrantes funciona.',
      method: 'GET',
      endpoint: 'trips/pending.php',
      writesData: false,
      run: async () => toResult(await probe(baseUrl, 'trips/pending.php')),
    },
    {
      id: 'wallet-summary',
      label: 'Saldo y pagos (billetera real)',
      description: 'Lee el saldo y las transacciones reales del conductor desde vixy_wallet_transactions.',
      method: 'GET',
      endpoint: `wallet/summary.php?cedula=${cedula}`,
      writesData: false,
      run: async () => {
        if (!cedula) return { status: 'warning', message: 'No hay conductor con sesión iniciada para probar.', responsePreview: '' };
        return toResult(await probe(baseUrl, `wallet/summary.php?cedula=${encodeURIComponent(cedula)}`));
      },
    },
    {
      id: 'gps-emit',
      label: 'Emisión real de GPS',
      description: 'Envía un punto de ubicación real (vixy_driver_locations) para confirmar que las solicitudes de la app SÍ llegan y se guardan en el servidor.',
      method: 'POST',
      endpoint: 'drivers/location.php',
      writesData: true,
      run: async () => {
        if (!cedula) return { status: 'warning', message: 'No hay conductor con sesión iniciada para probar.', responsePreview: '' };
        return toResult(await probe(baseUrl, 'drivers/location.php', {
          method: 'POST',
          body: { cedula, lat: position.lat, lng: position.lng, online: profile.isActiveOnline },
        }));
      },
    },
  ];

  return tests;
}
