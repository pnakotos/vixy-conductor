<?php
declare(strict_types=1);

require_once __DIR__ . '/../../config/bootstrap.php';

vixy_require_auth();

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'GET') {
    vixy_json_error(405, 'method_not_allowed', 'Usa GET');
}

$cedula = vixy_clean_string($_GET['cedula'] ?? '', 20);
if ($cedula === '') {
    vixy_json_error(422, 'validation_error', 'cedula es obligatoria');
}

$pdo = vixy_db();

$driverStmt = $pdo->prepare('SELECT id FROM vixy_drivers WHERE cedula = :cedula LIMIT 1');
$driverStmt->execute(['cedula' => $cedula]);
$driver = $driverStmt->fetch();

if (!$driver) {
    vixy_json_error(404, 'driver_not_found', 'Conductor no encontrado');
}

$balanceStmt = $pdo->prepare(
    "SELECT COALESCE(SUM(amount_usd), 0) AS balance FROM vixy_wallet_transactions
      WHERE driver_id = :driver_id AND status = 'completed'"
);
$balanceStmt->execute(['driver_id' => $driver['id']]);
$balance = (float) $balanceStmt->fetchColumn();

$txStmt = $pdo->prepare(
    'SELECT id, type, amount_usd, amount_ves, bcv_rate_used, method, reference_number, description, status, created_at
       FROM vixy_wallet_transactions
      WHERE driver_id = :driver_id
      ORDER BY created_at DESC
      LIMIT 100'
);
$txStmt->execute(['driver_id' => $driver['id']]);
$transactions = $txStmt->fetchAll();

vixy_json_response([
    'ok' => true,
    'balanceUsd' => $balance,
    'transactions' => $transactions,
]);
