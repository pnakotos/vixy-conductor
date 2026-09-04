<?php
declare(strict_types=1);

/**
 * Valida el header Authorization: Bearer <VIXY_INTERCONNECTION_KEY>
 * y, si viene, el checksum X-Security-Checksum generado por
 * `buildSecureHeaders()` en el frontend (src/utils/security.ts):
 *   base64("<timestampMs>:<últimos 6 caracteres de la clave>")
 * Se corta la petición con vixy_json_error() si algo no coincide.
 */
function vixy_require_auth(): void
{
    $configuredKey = getenv('VIXY_INTERCONNECTION_KEY') ?: '';

    if ($configuredKey === '') {
        vixy_json_error(500, 'server_misconfigured', 'VIXY_INTERCONNECTION_KEY no está configurada en el servidor');
    }

    $headers = function_exists('getallheaders') ? (getallheaders() ?: []) : [];
    $headers = array_change_key_case($headers, CASE_LOWER);

    $authHeader = $headers['authorization'] ?? '';
    if (!preg_match('/^Bearer\s+(.+)$/i', $authHeader, $matches) || !hash_equals($configuredKey, trim($matches[1]))) {
        vixy_json_error(401, 'unauthorized', 'Clave de interconexión inválida o ausente');
    }

    $checksum = $headers['x-security-checksum'] ?? '';
    if ($checksum === '') {
        return;
    }

    $decoded = base64_decode($checksum, true);
    if ($decoded === false || !str_contains($decoded, ':')) {
        vixy_json_error(401, 'unauthorized', 'Checksum de seguridad inválido');
    }

    [$timestampMs, $tokenTail] = explode(':', $decoded, 2);
    $ageMs = (int) round(microtime(true) * 1000) - (int) $timestampMs;

    if ($ageMs < 0 || $ageMs > 5 * 60 * 1000) {
        vixy_json_error(401, 'unauthorized', 'Checksum de seguridad expirado');
    }

    if (!hash_equals(substr($configuredKey, -6), $tokenTail)) {
        vixy_json_error(401, 'unauthorized', 'Checksum de seguridad no coincide con la clave');
    }
}

function vixy_bearer_token(): string
{
    $headers = function_exists('getallheaders') ? (getallheaders() ?: []) : [];
    $headers = array_change_key_case($headers, CASE_LOWER);
    $authHeader = $headers['authorization'] ?? '';

    if (!preg_match('/^Bearer\s+([A-Za-z0-9_-]{32,255})$/', $authHeader, $matches)) {
        vixy_json_error(401, 'unauthorized', 'Sesión de conductor inválida o ausente');
    }

    return $matches[1];
}

/** Devuelve únicamente el conductor vinculado al token de sesión recibido. */
function vixy_require_driver_auth(): array
{
    $token = vixy_bearer_token();
    $stmt = vixy_db()->prepare(
        'SELECT id, name, email, phone, category, status, doc_cedula_number, doc_plate_number
         FROM drivers WHERE auth_token = :token LIMIT 1'
    );
    $stmt->execute(['token' => $token]);
    $driver = $stmt->fetch();

    if (!$driver || in_array($driver['status'], ['bloqueado', 'rechazado'], true)) {
        vixy_json_error(401, 'unauthorized', 'La sesión no está autorizada');
    }

    return $driver;
}

function vixy_enforce_rate_limit(string $action, int $limit, int $windowMinutes): void
{
    $ipAddress = $_SERVER['REMOTE_ADDR'] ?? 'unknown';
    $rateKey = hash('sha256', $action . '|' . $ipAddress);
    $pdo = vixy_db();
    $stmt = $pdo->prepare(
        'INSERT INTO api_rate_limits (rate_key, attempts, window_started_at)
         VALUES (:rate_key, 1, NOW())
         ON DUPLICATE KEY UPDATE
           attempts = IF(window_started_at < DATE_SUB(NOW(), INTERVAL :window_minutes MINUTE), 1, attempts + 1),
           window_started_at = IF(window_started_at < DATE_SUB(NOW(), INTERVAL :window_minutes_reset MINUTE), NOW(), window_started_at)'
    );
    $stmt->execute([
        'rate_key' => $rateKey,
        'window_minutes' => $windowMinutes,
        'window_minutes_reset' => $windowMinutes,
    ]);
    $check = $pdo->prepare('SELECT attempts FROM api_rate_limits WHERE rate_key = :rate_key');
    $check->execute(['rate_key' => $rateKey]);
    $attempts = (int) ($check->fetch()['attempts'] ?? 0);
    if ($attempts > $limit) {
        vixy_json_error(429, 'rate_limited', 'Demasiados intentos. Intenta nuevamente más tarde');
    }
}

function vixy_json_error(int $status, string $errorCode, string $message): void
{
    vixy_json_response(['ok' => false, 'error' => $errorCode, 'message' => $message], $status);
}
