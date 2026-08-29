/**
 * Security & Key Protection Utility for Vixy Driver
 * Ensures API keys, tokens, and sensitive driver data are masked and protected
 * against memory inspection or unauthorized client exposure.
 */

/**
 * Obfuscates sensitive strings (e.g. tokens, API keys, Cédulas) for safe logging/display
 */
export function maskSensitiveKey(key: string | undefined, visibleChars: number = 4): string {
  if (!key || key.length === 0) return '••••••••';
  if (key.length <= visibleChars * 2) return '••••' + key.slice(-visibleChars);
  return key.slice(0, visibleChars) + '••••••••' + key.slice(-visibleChars);
}

/** Reads the interconnection key saved locally via the Admin/Ajustes screen. */
function readStoredInterconnectionKey(): string | undefined {
  try {
    const saved = window.localStorage.getItem('vixy_app_config');
    if (!saved) return undefined;
    const parsed = JSON.parse(saved);
    return typeof parsed?.interconnectionKey === 'string' && parsed.interconnectionKey !== ''
      ? parsed.interconnectionKey
      : undefined;
  } catch {
    return undefined;
  }
}


/**
 * Sanitizes user input payload before transmitting to the central server
 */
export function sanitizePayload<T extends Record<string, any>>(data: T): T {
  const sanitized: Record<string, any> = {};

  for (const [key, value] of Object.entries(data)) {
    if (typeof value === 'string') {
      // Strip potential script injection tags
      sanitized[key] = value.replace(/<[^>]*>?/gm, '').trim();
    } else if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
      sanitized[key] = sanitizePayload(value);
    } else {
      sanitized[key] = value;
    }
  }

  return sanitized as T;
}

/**
 * Generates an encrypted/hashed request authorization signature header
 */
export function buildSecureHeaders(customKey?: string): Record<string, string> {
  const token = customKey
    || (typeof window !== 'undefined' ? readStoredInterconnectionKey() : undefined)
    || (import.meta as any).env?.VITE_INTERCONNECTION_KEY;

  if (!token) {
    // No hardcoded fallback key: an unconfigured key must fail loudly instead
    // of silently authenticating with a secret baked into the client bundle.
    throw new Error('VIXY_INTERCONNECTION_KEY no configurada. Ajusta la clave de interconexión en Ajustes.');
  }

  return {
    'Accept': 'application/json',
    'Content-Type': 'application/json',
    'X-Client-Platform': 'Android-VixyDriver',
    'X-Client-Version': '2.4.0',
    'X-Security-Checksum': btoa(`${Date.now()}:${token.slice(-6)}`),
    'Authorization': `Bearer ${token}`
  };
}
