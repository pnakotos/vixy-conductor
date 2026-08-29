<?php
declare(strict_types=1);

require_once __DIR__ . '/../../config/bootstrap.php';

vixy_require_auth();

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    vixy_json_error(405, 'method_not_allowed', 'Usa POST');
}

$input = vixy_json_input();
$tripId = vixy_clean_string($input['tripId'] ?? '', 60);
$driverCedula = vixy_clean_string($input['driverCedula'] ?? '', 20);
$reason = vixy_clean_string($input['reason'] ?? '', 255) ?: null;

if ($tripId === '') {
    vixy_json_error(422, 'validation_error', 'tripId es obligatorio');
}

$pdo = vixy_db();

$driverId = null;
if ($driverCedula !== '') {
    $driverStmt = $pdo->prepare('SELECT id FROM vixy_drivers WHERE cedula = :cedula LIMIT 1');
    $driverStmt->execute(['cedula' => $driverCedula]);
    $driver = $driverStmt->fetch();
    $driverId = $driver['id'] ?? null;
}

$insert = $pdo->prepare(
    'INSERT INTO vixy_trip_events (trip_id, driver_id, event_type, reason)
     VALUES (:trip_id, :driver_id, "rejected", :reason)'
);
$insert->execute(['trip_id' => $tripId, 'driver_id' => $driverId, 'reason' => $reason]);

vixy_json_response(['ok' => true]);
