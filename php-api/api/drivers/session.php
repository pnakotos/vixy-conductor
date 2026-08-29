<?php
declare(strict_types=1);

require_once __DIR__ . '/../../config/bootstrap.php';

vixy_require_auth();

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    vixy_json_error(405, 'method_not_allowed', 'Usa POST');
}

$input = vixy_json_input();
$action = vixy_clean_string($input['action'] ?? '', 20);

if (!in_array($action, ['register', 'login'], true)) {
    vixy_json_error(422, 'validation_error', 'action debe ser "register" o "login"');
}

$cedula = vixy_clean_string($input['cedula'] ?? '', 20);
$password = is_string($input['password'] ?? null) ? (string) $input['password'] : '';

if ($cedula === '' || $password === '') {
    vixy_json_error(422, 'validation_error', 'cedula y password son obligatorios');
}
if (strlen($password) < 6) {
    vixy_json_error(422, 'weak_password', 'La contraseña debe tener al menos 6 caracteres');
}

$pdo = vixy_db();
$username = vixy_username_from_cedula($cedula);

if ($action === 'register') {
    $fullName = vixy_clean_string($input['fullName'] ?? '', 150);
    $phone = vixy_clean_string($input['phone'] ?? '', 30);
    $email = vixy_clean_string($input['email'] ?? '', 150) ?: vixy_synth_email($cedula);
    $plate = vixy_clean_string($input['plate'] ?? '', 20);
    $city = vixy_clean_string($input['city'] ?? '', 100);
    $services = is_array($input['servicesOffered'] ?? null) ? $input['servicesOffered'] : ['taxi'];

    if ($fullName === '' || $plate === '') {
        vixy_json_error(422, 'validation_error', 'fullName y plate son obligatorios para el registro');
    }
    if (strcasecmp($plate, $cedula) === 0) {
        vixy_json_error(422, 'plate_equals_cedula', 'La placa del vehículo no puede ser igual a la cédula');
    }

    $existing = $pdo->prepare('SELECT id FROM drivers WHERE username = :username OR doc_cedula_number = :cedula LIMIT 1');
    $existing->execute(['username' => $username, 'cedula' => $cedula]);
    if ($existing->fetch()) {
        vixy_json_error(409, 'driver_already_registered', 'Ya existe un conductor registrado con esa cédula. Intenta iniciar sesión.');
    }

    $plateCheck = $pdo->prepare('SELECT id FROM drivers WHERE doc_plate_number = :plate LIMIT 1');
    $plateCheck->execute(['plate' => $plate]);
    if ($plateCheck->fetch()) {
        vixy_json_error(409, 'plate_already_registered', 'Esa placa ya está registrada por otro conductor');
    }

    $id = vixy_driver_id_gen();
    $authToken = bin2hex(random_bytes(32));
    $normalizedServices = array_values(array_intersect($services, ['moto', 'taxi', 'delivery'])) ?: ['taxi'];

    try {
        $pdo->beginTransaction();
        // INSERT con TODAS las columnas requeridas (NOT NULL) del schema real
        $insert = $pdo->prepare(
            'INSERT INTO drivers
                (id, name, username, email, phone, category, status, registered_at, password_hash, auth_token,
                 doc_cedula_number, doc_plate_number)
             VALUES
                (:id, :name, :username, :email, :phone, :category, \'pendiente\', CURDATE(), :password_hash, :auth_token,
                 :cedula, :plate)'
        );
        $insert->execute([
            'id' => $id,
            'name' => $fullName,
            'username' => $username,
            'email' => $email,
            'phone' => $phone,
            'category' => vixy_service_to_category($normalizedServices[0]),
            'password_hash' => password_hash($password, PASSWORD_BCRYPT),
            'auth_token' => $authToken,
            'cedula' => $cedula,
            'plate' => $plate,
        ]);
        
        // Intentar insertar servicios, pero NO bloquear si la tabla no existe
        try {
            vixy_set_driver_services($pdo, $id, $normalizedServices);
        } catch (PDOException $serviceError) {
            error_log('Warning: driver_services insert failed (table may not exist): ' . $serviceError->getMessage());
        }
        
        $pdo->commit();
    } catch (PDOException $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        error_log('vixy register INSERT failed: ' . $e->getMessage());
        if ($e->getCode() === '23000') {
            vixy_json_error(409, 'driver_conflict', 'Cédula, usuario, correo o placa ya registrados');
        }
        $payload = ['ok' => false, 'error' => 'db_error', 'message' => 'No se pudo registrar el conductor'];
        if (getenv('VIXY_DEBUG') === '1') {
            $payload['debug'] = $e->getMessage();
        }
        vixy_json_response($payload, 500);
    }

    $driverStmt = $pdo->prepare('SELECT ' . VIXY_DRIVER_SAFE_COLUMNS . ' FROM drivers WHERE id = ?');
    $driverStmt->execute([$id]);
    $driver = $driverStmt->fetch();

    vixy_json_response([
        'ok' => true,
        'message' => 'Registro exitoso. Tu cuenta queda pendiente de aprobación por el panel administrativo.',
        'authToken' => $authToken,
        'driver' => vixy_driver_to_profile($pdo, $driver),
    ]);
}

// action === 'login'
$stmt = $pdo->prepare('SELECT ' . VIXY_DRIVER_SAFE_COLUMNS . ', password_hash FROM drivers WHERE username = :username OR doc_cedula_number = :cedula LIMIT 1');
$stmt->execute(['username' => $username, 'cedula' => $cedula]);
$driver = $stmt->fetch();

if (!$driver) {
    vixy_json_error(404, 'driver_not_found', 'La cédula no está registrada. Regístrate primero.');
}
if ($driver['status'] === 'bloqueado') {
    vixy_json_error(403, 'driver_blocked', 'Tu cuenta está bloqueada. Contacta al soporte de Vixy.');
}
if ($driver['status'] === 'rechazado') {
    vixy_json_error(403, 'driver_rejected', 'Tu solicitud fue rechazada. Contacta al soporte de Vixy.');
}

if ($driver['password_hash'] === null || $driver['password_hash'] === '') {
    // Cuenta creada antes de tener contraseña propia: se "reclama" fijándola en este primer login.
    $passwordHash = password_hash($password, PASSWORD_BCRYPT);
} elseif (!password_verify($password, $driver['password_hash'])) {
    vixy_json_error(401, 'invalid_credentials', 'Contraseña incorrecta');
} else {
    $passwordHash = $driver['password_hash'];
}

$authToken = bin2hex(random_bytes(32));
$update = $pdo->prepare(
    'UPDATE drivers SET password_hash = :password_hash, auth_token = :auth_token, last_login_at = NOW(), last_active = NOW() WHERE id = :id'
);
$update->execute(['password_hash' => $passwordHash, 'auth_token' => $authToken, 'id' => $driver['id']]);

vixy_json_response([
    'ok' => true,
    'message' => 'Inicio de sesión exitoso',
    'authToken' => $authToken,
    'driver' => vixy_driver_to_profile($pdo, $driver),
]);

