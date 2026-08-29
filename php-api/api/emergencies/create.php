<?php
declare(strict_types=1);

require_once __DIR__ . '/../../config/bootstrap.php';

vixy_require_auth();

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    vixy_json_error(405, 'method_not_allowed', 'Usa POST');
}

$input = vixy_json_input();

$cedula = vixy_clean_string($input['cedula'] ?? '', 20);
$type = vixy_clean_string($input['type'] ?? '', 20);
$lat = isset($input['lat']) ? (float) $input['lat'] : null;
$lng = isset($input['lng']) ? (float) $input['lng'] : null;
$tripId = vixy_clean_string($input['tripId'] ?? '', 60) ?: null;
$notes = vixy_clean_string($input['notes'] ?? '', 255) ?: null;

$allowedTypes = ['robo', 'accidente', 'sos', 'mecanico'];
if ($cedula === '' || !in_array($type, $allowedTypes, true) || $lat === null || $lng === null) {
    vixy_json_error(422, 'validation_error', 'cedula, type (robo|accidente|sos|mecanico), lat y lng son obligatorios');
}

$pdo = vixy_db();

$driverStmt = $pdo->prepare('SELECT id FROM vixy_drivers WHERE cedula = :cedula LIMIT 1');
$driverStmt->execute(['cedula' => $cedula]);
$driver = $driverStmt->fetch();

if (!$driver) {
    vixy_json_error(404, 'driver_not_found', 'Conductor no encontrado');
}

$alertId = 'emg-' . bin2hex(random_bytes(10));

// Estado en inglés a propósito: admin_conductor_realtime.php (vixy-admin) traduce
// 'pending' -> 'pendiente' para el panel; si se guarda en español no lo reconoce.
$insert = $pdo->prepare(
    'INSERT INTO vixy_emergency_alerts (id, driver_id, trip_id, type, lat, lng, status, notes)
     VALUES (:id, :driver_id, :trip_id, :type, :lat, :lng, "pending", :notes)'
);
$insert->execute([
    'id' => $alertId,
    'driver_id' => $driver['id'],
    'trip_id' => $tripId,
    'type' => $type,
    'lat' => $lat,
    'lng' => $lng,
    'notes' => $notes,
]);

$logStmt = $pdo->prepare(
    'INSERT INTO vixy_sync_logs (app_source, endpoint, action, status, details)
     VALUES ("driver-app", "/api/emergencies/create.php", "Alerta de emergencia", "success", :details)'
);
$logStmt->execute(['details' => "Conductor {$cedula} activó alerta {$type} en ({$lat}, {$lng})"]);

vixy_json_response(['ok' => true, 'alertId' => $alertId, 'message' => 'Alerta transmitida a la Central Vixy'], 201);
