<?php
declare(strict_types=1);

require_once __DIR__ . '/../../config/bootstrap.php';

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'GET') {
    vixy_json_error(405, 'method_not_allowed', 'Usa GET');
}

$driver = vixy_require_driver_auth();
$stmt = vixy_db()->prepare('SELECT id, status, is_online, lat, lng FROM drivers WHERE id = :id LIMIT 1');
$stmt->execute(['id' => $driver['id']]);
$current = $stmt->fetch();

if (!$current) {
    vixy_json_error(401, 'unauthorized', 'La cuenta no está disponible');
}

vixy_json_response(['ok' => true, 'driver' => [
    'id' => $current['id'],
    'status' => $current['status'],
    'isOnline' => (bool) $current['is_online'],
    'lat' => (float) $current['lat'],
    'lng' => (float) $current['lng'],
]]);