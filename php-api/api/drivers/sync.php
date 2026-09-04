<?php
declare(strict_types=1);

require_once __DIR__ . '/../../config/bootstrap.php';

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    vixy_json_error(405, 'method_not_allowed', 'Usa POST');
}

$driver = vixy_require_driver_auth();
$input = vixy_json_input();
$latitude = isset($input['lat']) ? (float) $input['lat'] : null;
$longitude = isset($input['lng']) ? (float) $input['lng'] : null;

if (($latitude === null) !== ($longitude === null) || ($latitude !== null && (!is_finite($latitude) || !is_finite($longitude) || $latitude < -90 || $latitude > 90 || $longitude < -180 || $longitude > 180))) {
    vixy_json_error(422, 'validation_error', 'Las coordenadas GPS no son válidas');
}

$pdo = vixy_db();
$online = !empty($input['online']) && $driver['status'] === 'activo';
$stmt = $pdo->prepare('UPDATE drivers SET lat = COALESCE(:latitude, lat), lng = COALESCE(:longitude, lng), is_online = :online, last_active = NOW(), updated_at = NOW() WHERE id = :id');

$stmt->execute([
    'latitude' => $latitude,
    'longitude' => $longitude,
    'online' => $online ? 1 : 0,
    'id' => $driver['id'],
]);

if ($latitude !== null) {
    $historyStmt = $pdo->prepare('INSERT INTO driver_location_history (driver_id, lat, lng, is_online) VALUES (:driver_id, :latitude, :longitude, :online)');
    $historyStmt->execute([
        'driver_id' => $driver['id'],
        'latitude' => $latitude,
        'longitude' => $longitude,
        'online' => $online ? 1 : 0,
    ]);
}

vixy_json_response([
    'ok' => true,
    'approved' => $driver['status'] === 'activo',
    'online' => $online,
]);
