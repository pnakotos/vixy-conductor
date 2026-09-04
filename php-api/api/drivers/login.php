<?php
declare(strict_types=1);

require_once __DIR__ . '/../../config/bootstrap.php';

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    vixy_json_error(405, 'method_not_allowed', 'Usa POST');
}

vixy_enforce_rate_limit('driver_login', 10, 15);
$input = vixy_json_input();
$cedula = strtoupper(vixy_clean_string($input['cedula'] ?? '', 20));
$password = (string) ($input['password'] ?? '');
if ($cedula === '' || $password === '') {
    vixy_json_error(422, 'validation_error', 'Cédula y contraseña son obligatorias');
}

$pdo = vixy_db();
$stmt = $pdo->prepare('SELECT * FROM drivers WHERE doc_cedula_number = :cedula LIMIT 1');
$stmt->execute(['cedula' => $cedula]);
$driver = $stmt->fetch();
if (!$driver) {
    vixy_json_error(401, 'invalid_credentials', 'Cédula o contraseña inválida');
}
if (!is_string($driver['password_hash']) || $driver['password_hash'] === '') {
    vixy_json_error(409, 'password_not_set', 'Tu cuenta aún no tiene clave. Créala desde esta pantalla con tu cédula y tu teléfono registrado.');
}
if (!password_verify($password, $driver['password_hash'])) {
    vixy_json_error(401, 'invalid_credentials', 'Cédula o contraseña inválida');
}
if (in_array($driver['status'], ['bloqueado', 'rechazado'], true)) {
    vixy_json_error(403, 'account_unavailable', 'Tu cuenta no está disponible');
}

$token = rtrim(strtr(base64_encode(random_bytes(48)), '+/', '-_'), '=');
$update = $pdo->prepare('UPDATE drivers SET auth_token = :token, last_login_at = NOW() WHERE id = :id');
$update->execute(['token' => $token, 'id' => $driver['id']]);
$services = $pdo->prepare('SELECT service_type FROM driver_services WHERE driver_id = :id');
$services->execute(['id' => $driver['id']]);

vixy_json_response(['ok' => true, 'token' => $token, 'driver' => [
    'id' => $driver['id'], 'name' => $driver['name'], 'email' => $driver['email'], 'phone' => $driver['phone'],
    'cedula' => $driver['doc_cedula_number'], 'plate' => $driver['doc_plate_number'], 'status' => $driver['status'],
    'services' => array_column($services->fetchAll(), 'service_type'),
]]);