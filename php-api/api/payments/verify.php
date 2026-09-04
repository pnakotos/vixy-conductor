<?php
declare(strict_types=1);

require_once __DIR__ . '/../../config/bootstrap.php';

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    vixy_json_error(405, 'method_not_allowed', 'Usa POST');
}

$driver = vixy_require_driver_auth();
$input = vixy_json_input();

$referenceNumber = vixy_clean_string($input['referenceNumber'] ?? '', 60);
$method = vixy_clean_string($input['method'] ?? 'system', 20);
$amountUsd = (float) ($input['amountUsd'] ?? 0);
$amountVes = (float) ($input['amountVes'] ?? 0);
$bcvRate = isset($input['bcvRate']) ? (float) $input['bcvRate'] : null;

if (!is_finite($amountUsd) || $amountUsd <= 0 || $amountUsd > 100000 || !is_finite($amountVes) || $amountVes < 0 || ($bcvRate !== null && (!is_finite($bcvRate) || $bcvRate <= 0))) {
    vixy_json_error(422, 'validation_error', 'Los importes de la recarga no son válidos');
}

$pdo = vixy_db();

$transactionId = 'txn-' . bin2hex(random_bytes(8));

$insertStmt = $pdo->prepare(
    'INSERT INTO driver_wallet_transactions
        (id, driver_id, type, amount_usd, amount_ves, bcv_rate_used, method, reference_number, description, status)
     VALUES
        (:id, :driver_id, "recharge", :amount_usd, :amount_ves, :bcv_rate, :method, :reference_number, :description, "pending")'
);

$insertStmt->execute([
    'id' => $transactionId,
    'driver_id' => $driver['id'],
    'amount_usd' => $amountUsd,
    'amount_ves' => $amountVes,
    'bcv_rate' => $bcvRate,
    'method' => in_array($method, ['pago_movil', 'zinli', 'binance', 'paypal'], true) ? $method : 'system',
    'reference_number' => $referenceNumber !== '' ? $referenceNumber : null,
    'description' => 'Recarga de saldo reportada desde app conductor',
]);

vixy_json_response([
    'ok' => true,
    'message' => 'Comprobante recibido, pendiente de conciliación bancaria',
    'transactionId' => $transactionId,
]);
