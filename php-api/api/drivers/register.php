<?php
declare(strict_types=1);

require_once __DIR__ . '/../../config/bootstrap.php';

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    vixy_json_error(405, 'method_not_allowed', 'Usa POST');
}

vixy_enforce_rate_limit('driver_register', 5, 60);
$input = vixy_json_input();
$name = vixy_clean_string($input['fullName'] ?? '', 150);
$cedula = strtoupper(vixy_clean_string($input['cedula'] ?? '', 20));
$phone = vixy_clean_string($input['phone'] ?? '', 30);
$email = strtolower(vixy_clean_string($input['email'] ?? '', 150));
$password = (string) ($input['password'] ?? '');
$plate = strtoupper(vixy_clean_string($input['plate'] ?? '', 20));
$services = is_array($input['services'] ?? null) ? $input['services'] : [];

if ($name === '' || !preg_match('/^[VE]-?[0-9.]{5,15}$/', $cedula) || $phone === '' || !filter_var($email, FILTER_VALIDATE_EMAIL) || strlen($password) < 10 || $plate === '') {
    vixy_json_error(422, 'validation_error', 'Completa los datos requeridos; la contraseña debe tener al menos 10 caracteres');
}

$serviceMap = ['moto' => 'mototaxi', 'taxi' => 'taxi', 'delivery' => 'delivery'];
$normalizedServices = array_values(array_unique(array_filter(array_map(
    static fn ($service): ?string => is_string($service) && isset($serviceMap[$service]) ? $serviceMap[$service] : null,
    $services
))));
if ($normalizedServices === []) {
    vixy_json_error(422, 'validation_error', 'Selecciona al menos un servicio');
}

$pdo = vixy_db();
$existing = $pdo->prepare('SELECT id FROM drivers WHERE doc_cedula_number = :cedula OR email = :email LIMIT 1');
$existing->execute(['cedula' => $cedula, 'email' => $email]);
if ($existing->fetch()) {
    vixy_json_error(409, 'already_registered', 'La cédula o correo ya está registrado');
}

$driverId = 'drv-' . bin2hex(random_bytes(16));
$token = rtrim(strtr(base64_encode(random_bytes(48)), '+/', '-_'), '=');
$username = 'drv' . preg_replace('/\D+/', '', $cedula);
$category = $normalizedServices[0];

try {
    $pdo->beginTransaction();
    $stmt = $pdo->prepare(
        'INSERT INTO drivers (id, name, username, email, phone, category, status, registered_at, doc_cedula_number, doc_plate_number, password_hash, auth_token, last_login_at)
         VALUES (:id, :name, :username, :email, :phone, :category, "pendiente", CURDATE(), :cedula, :plate, :password_hash, :token, NOW())'
    );
    $stmt->execute([
        'id' => $driverId,
        'name' => $name,
        'username' => $username,
        'email' => $email,
        'phone' => $phone,
        'category' => $category,
        'cedula' => $cedula,
        'plate' => $plate,
        'password_hash' => password_hash($password, PASSWORD_DEFAULT),
        'token' => $token,
    ]);
    $serviceStmt = $pdo->prepare('INSERT INTO driver_services (driver_id, service_type) VALUES (:driver_id, :service_type)');
    foreach ($normalizedServices as $service) {
        $serviceStmt->execute(['driver_id' => $driverId, 'service_type' => $service]);
    }
    $logStmt = $pdo->prepare('INSERT INTO driver_activity_logs (driver_id, driver_name, action, details, ip_address) VALUES (:id, :name, "register", "Registro desde Vixy Driver", :ip)');
    $logStmt->execute(['id' => $driverId, 'name' => $name, 'ip' => $_SERVER['REMOTE_ADDR'] ?? null]);
    $pdo->commit();
} catch (Throwable $exception) {
    if ($pdo->inTransaction()) $pdo->rollBack();
    vixy_json_error(500, 'registration_failed', 'No se pudo crear el registro del conductor');
}

vixy_json_response(['ok' => true, 'token' => $token, 'driver' => ['id' => $driverId, 'status' => 'pendiente', 'approved' => false]] , 201);