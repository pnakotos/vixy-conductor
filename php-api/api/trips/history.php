<?php
declare(strict_types=1);

require_once __DIR__ . '/../../config/bootstrap.php';

vixy_require_auth();

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'GET') {
    vixy_json_error(405, 'method_not_allowed', 'Usa GET');
}

$passengerUid = vixy_clean_string($_GET['passengerUid'] ?? '', 60);
$limit = min(100, max(1, (int) ($_GET['limit'] ?? 50)));
if ($passengerUid === '') {
    vixy_json_error(422, 'validation_error', 'passengerUid es obligatorio');
}

$pdo = vixy_db();
$stmt = $pdo->prepare(
    'SELECT t.*, d.full_name AS driver_name, d.phone AS driver_phone,
            d.plate_number AS driver_plate, d.rating AS driver_rating
     FROM vixy_trips t
     JOIN vixy_passengers p ON p.id = t.passenger_id
     LEFT JOIN vixy_drivers d ON d.id = t.driver_id
     WHERE p.passenger_uid = :passenger_uid
     ORDER BY t.created_at DESC
     LIMIT ' . $limit
);
$stmt->execute(['passenger_uid' => $passengerUid]);

vixy_json_response(['ok' => true, 'trips' => $stmt->fetchAll()]);