<?php
declare(strict_types=1);

require_once __DIR__ . '/../../config/bootstrap.php';

vixy_require_auth();

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    vixy_json_error(405, 'method_not_allowed', 'Usa POST');
}

$input = vixy_json_input();

$cedula = vixy_clean_string($input['cedula'] ?? '', 20);
$fullName = vixy_clean_string($input['fullName'] ?? '', 150);
$phone = vixy_clean_string($input['phone'] ?? '', 30);
$email = vixy_clean_string($input['email'] ?? '', 150);
$plate = vixy_clean_string($input['plate'] ?? '', 20);
$city = vixy_clean_string($input['city'] ?? '', 100);
$online = !empty($input['online']);
$lat = isset($input['lat']) ? (float) $input['lat'] : null;
$lng = isset($input['lng']) ? (float) $input['lng'] : null;
$vehicles = is_array($input['vehicles'] ?? null) ? $input['vehicles'] : [];
$servicesOffered = array_values(array_unique(array_map(
    'vixy_clean_string',
    array_column($vehicles, 'type')
)));

if ($cedula === '' || $fullName === '') {
    vixy_json_error(422, 'validation_error', 'cedula y fullName son obligatorios');
}

// Regla de negocio: la placa de un conductor nunca puede coincidir con su cedula.
if ($plate !== '' && strcasecmp($plate, $cedula) === 0) {
    vixy_json_error(422, 'plate_equals_cedula', 'La placa del vehiculo no puede ser igual a la cedula');
}

$pdo = vixy_db();
$username = vixy_username_from_cedula($cedula);

$driverStmt = $pdo->prepare('SELECT id FROM drivers WHERE doc_cedula_number = :cedula OR username = :username LIMIT 1');
$driverStmt->execute(['cedula' => $cedula, 'username' => $username]);
$driverId = $driverStmt->fetchColumn();

if (!$driverId) {
    vixy_json_error(404, 'driver_not_found', 'Conductor no encontrado; regístrate primero desde drivers/session.php');
}

// Regla de negocio: una placa solo puede pertenecer a UN conductor.
if ($plate !== '') {
    $plateCheck = $pdo->prepare('SELECT id FROM drivers WHERE doc_plate_number = :plate AND id <> :id LIMIT 1');
    $plateCheck->execute(['plate' => $plate, 'id' => $driverId]);
    if ($plateCheck->fetch()) {
        vixy_json_error(409, 'plate_already_registered', 'Esa placa ya esta registrada por otro conductor');
    }
}

$firstVehicle = $vehicles[0] ?? [];

try {
    $stmt = $pdo->prepare(
        'UPDATE drivers SET
            name = :name,
            phone = :phone,
            email = COALESCE(NULLIF(:email, \'\'), email),
            location_name = :city,
            is_online = CASE WHEN status = \'activo\' THEN :online ELSE 0 END,
            lat = COALESCE(:lat, lat),
            lng = COALESCE(:lng, lng),
            last_active = NOW(),
            doc_plate_number = COALESCE(NULLIF(:plate, \'\'), doc_plate_number),
            doc_vehicle_model = COALESCE(NULLIF(:model, \'\'), doc_vehicle_model),
            doc_vehicle_year = COALESCE(NULLIF(:year, \'\'), doc_vehicle_year),
            doc_vehicle_color = COALESCE(NULLIF(:color, \'\'), doc_vehicle_color)
         WHERE id = :id'
    );

    $stmt->execute([
        'name' => $fullName,
        'phone' => $phone,
        'email' => $email,
        'city' => $city !== '' ? $city : null,
        'online' => $online ? 1 : 0,
        'lat' => $lat,
        'lng' => $lng,
        'plate' => $plate,
        'model' => vixy_clean_string($firstVehicle['model'] ?? '', 80),
        'year' => is_numeric($firstVehicle['year'] ?? null) ? (string) (int) $firstVehicle['year'] : '',
        'color' => vixy_clean_string($firstVehicle['color'] ?? '', 40),
        'id' => $driverId,
    ]);
} catch (PDOException $e) {
    if ($e->getCode() === '23000') {
        vixy_json_error(409, 'driver_conflict', 'Ese correo ya está en uso por otro conductor');
    }
    vixy_json_error(422, 'driver_sync_rejected', 'No se pudo guardar el conductor: ' . $e->getMessage());
}

// Sincroniza los renglones de servicio ofrecidos (moto/taxi/delivery); "delivery"
// reutiliza la misma placa que taxi/moto, no es un vehículo aparte.
if (count($servicesOffered) > 0) {
    vixy_set_driver_services($pdo, (string) $driverId, $servicesOffered);
}

vixy_json_response([
    'ok' => true,
    'message' => 'Conductor sincronizado correctamente',
]);

