<?php
declare(strict_types=1);

require_once __DIR__ . '/../../config/bootstrap.php';

vixy_require_auth();

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    vixy_json_error(405, 'method_not_allowed', 'Usa POST');
}

$input = vixy_json_input();
$passengerUid = vixy_clean_string($input['passengerUid'] ?? '', 60);
$amountUsd = (float) ($input['amountUsd'] ?? 0);
if ($passengerUid === '' || $amountUsd <= 0) {
    vixy_json_error(422, 'validation_error', 'passengerUid y amountUsd (> 0) son obligatorios');
}

$pdo = vixy_db();
$passengerStmt = $pdo->prepare('SELECT id FROM vixy_passengers WHERE passenger_uid = :uid LIMIT 1');
$passengerStmt->execute(['uid' => $passengerUid]);
$passengerId = $passengerStmt->fetchColumn();
if (!$passengerId) {
    vixy_json_error(404, 'passenger_not_found', 'Pasajero no encontrado');
}

$transactionId = 'ptxn-' . bin2hex(random_bytes(8));
$method = vixy_clean_string($input['method'] ?? 'system', 20);
$allowedMethods = ['pago_movil', 'zinli', 'binance', 'paypal', 'system'];
$stmt = $pdo->prepare(
    'INSERT INTO vixy_passenger_transactions
        (id, passenger_id, type, amount_usd, amount_ves, bcv_rate_used, method, reference_number, description, status)
     VALUES (:id, :passenger_id, "recharge", :amount_usd, :amount_ves, :bcv_rate, :method, :reference_number, :description, "pending")'
);
$stmt->execute([
    'id' => $transactionId,
    'passenger_id' => $passengerId,
    'amount_usd' => $amountUsd,
    'amount_ves' => (float) ($input['amountVes'] ?? 0),
    'bcv_rate' => isset($input['bcvRate']) ? (float) $input['bcvRate'] : null,
    'method' => in_array($method, $allowedMethods, true) ? $method : 'system',
    'reference_number' => vixy_clean_string($input['referenceNumber'] ?? '', 60) ?: null,
    'description' => 'Recarga reportada desde app pasajero',
]);

vixy_json_response(['ok' => true, 'transactionId' => $transactionId, 'status' => 'pending']);