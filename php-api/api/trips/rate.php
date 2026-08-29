<?php
declare(strict_types=1);

require_once __DIR__ . '/../../config/bootstrap.php';

vixy_require_auth();

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    vixy_json_error(405, 'method_not_allowed', 'Usa POST');
}

$input = vixy_json_input();
$tripId = vixy_clean_string($input['tripId'] ?? '', 60);
$rating = isset($input['rating']) ? (int) $input['rating'] : 0;
$feedback = vixy_clean_string($input['feedback'] ?? '', 500);

if ($tripId === '' || $rating < 1 || $rating > 5) {
    vixy_json_error(422, 'validation_error', 'tripId y rating (1-5) son obligatorios');
}

$pdo = vixy_db();
$stmt = $pdo->prepare(
    'UPDATE vixy_trips SET passenger_rating = :rating, passenger_feedback = :feedback WHERE id = :id'
);
$stmt->execute(['rating' => $rating, 'feedback' => $feedback !== '' ? $feedback : null, 'id' => $tripId]);

if ($stmt->rowCount() === 0) {
    vixy_json_error(404, 'trip_not_found', 'El viaje no existe');
}

vixy_json_response(['ok' => true]);
