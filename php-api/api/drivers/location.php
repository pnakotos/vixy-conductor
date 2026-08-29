<?php
declare(strict_types=1);

require_once __DIR__ . '/../../config/bootstrap.php';

vixy_require_auth();

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    vixy_json_error(405, 'method_not_allowed', 'Usa POST');
}

$input = vixy_json_input();
$cedula = vixy_clean_string($input['cedula'] ?? '', 20);
$lat = isset($input['lat']) ? (float) $input['lat'] : null;
$lng = isset($input['lng']) ? (float) $input['lng'] : null;
$online = !empty($input['online']);
$tripId = vixy_clean_string($input['tripId'] ?? '', 60) ?: null;

if ($cedula === '' || $lat === null || $lng === null) {
    vixy_json_error(422, 'validation_error', 'cedula, lat y lng son obligatorios');
}
if ($lat < -90 || $lat > 90 || $lng < -180 || $lng > 180) {
    vixy_json_error(422, 'validation_error', 'Coordenadas GPS fuera de rango');
}

$pdo = vixy_db();

$driverStmt = $pdo->prepare('SELECT id, status FROM drivers WHERE doc_cedula_number = :cedula OR username = :username LIMIT 1');
$driverStmt->execute(['cedula' => $cedula, 'username' => vixy_username_from_cedula($cedula)]);
$driver = $driverStmt->fetch();

if (!$driver) {
    vixy_json_error(404, 'driver_not_found', 'Conductor no encontrado');
}

$onlineFlag = ($driver['status'] === 'activo') && $online ? 1 : 0;

$update = $pdo->prepare('UPDATE drivers SET lat = :lat, lng = :lng, is_online = :online, last_active = NOW() WHERE id = :id');
$update->execute(['lat' => $lat, 'lng' => $lng, 'online' => $onlineFlag, 'id' => $driver['id']]);

$history = $pdo->prepare(
    'INSERT INTO driver_location_history (driver_id, lat, lng, is_online, ride_id)
     VALUES (:driver_id, :lat, :lng, :online, :ride_id)'
);
$history->execute([
    'driver_id' => $driver['id'],
    'lat' => $lat,
    'lng' => $lng,
    'online' => $onlineFlag,
    'ride_id' => $tripId,
]);

vixy_json_response(['ok' => true, 'isOnline' => (bool) $onlineFlag]);

