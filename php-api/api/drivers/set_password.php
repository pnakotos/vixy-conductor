<?php
declare(strict_types=1);

require_once __DIR__ . '/../../config/bootstrap.php';

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    vixy_json_error(405, 'method_not_allowed', 'Usa POST');
}

vixy_enforce_rate_limit('driver_set_password', 5, 15);
$input = vixy_json_input();
$cedula = strtoupper(vixy_clean_string($input['cedula'] ?? '', 20));
$phone = preg_replace('/\D+/', '', (string) ($input['phone'] ?? ''));
$password = (string) ($input['password'] ?? '');

if ($cedula === '' || $phone === '' || $password === '') {
    vixy_json_error(422, 'validation_error', 'Cédula, teléfono y la nueva clave son obligatorios');
}
if (strlen($password) < 6) {
    vixy_json_error(422, 'validation_error', 'La clave debe tener al menos 6 caracteres (puedes usar tu cédula)');
}

$pdo = vixy_db();
$stmt = $pdo->prepare('SELECT * FROM drivers WHERE doc_cedula_number = :cedula LIMIT 1');
$stmt->execute(['cedula' => $cedula]);
$driver = $stmt->fetch();
if (!$driver) {
    vixy_json_error(404, 'not_found', 'No encontramos una cuenta registrada con esa cédula');
}

$registeredPhone = preg_replace('/\D+/', '', (string) ($driver['phone'] ?? ''));
if ($registeredPhone === '' || $phone !== $registeredPhone) {
    vixy_json_error(401, 'phone_mismatch', 'El teléfono no coincide con el registrado en tu cuenta');
}

if (is_string($driver['password_hash']) && $driver['password_hash'] !== '') {
    vixy_json_error(409, 'password_already_set', 'Tu cuenta ya tiene clave. Inicia sesión normalmente');
}

$token = rtrim(strtr(base64_encode(random_bytes(48)), '+/', '-_'), '=');
$update = $pdo->prepare('UPDATE drivers SET password_hash = :hash, auth_token = :token, last_login_at = NOW() WHERE id = :id');
$update->execute([
    'hash' => password_hash($password, PASSWORD_DEFAULT),
    'token' => $token,
    'id' => $driver['id'],
]);

$logStmt = $pdo->prepare('INSERT INTO driver_activity_logs (driver_id, driver_name, action, details, ip_address) VALUES (:id, :name, "set_password", "Clave creada desde Vixy Driver", :ip)');
$logStmt->execute(['id' => $driver['id'], 'name' => $driver['name'], 'ip' => $_SERVER['REMOTE_ADDR'] ?? null]);

$services = $pdo->prepare('SELECT service_type FROM driver_services WHERE driver_id = :id');
$services->execute(['id' => $driver['id']]);

vixy_json_response(['ok' => true, 'token' => $token, 'driver' => [
    'id' => $driver['id'], 'name' => $driver['name'], 'email' => $driver['email'], 'phone' => $driver['phone'],
    'cedula' => $driver['doc_cedula_number'], 'plate' => $driver['doc_plate_number'], 'status' => $driver['status'],
    'services' => array_column($services->fetchAll(), 'service_type'),
]]);
