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
$stmt = $pdo->prepare('SELECT ' . VIXY_DRIVER_SAFE_COLUMNS . ' FROM drivers WHERE doc_cedula_number = :cedula OR username = :username LIMIT 1');
$stmt->execute(['cedula' => $cedula, 'username' => vixy_username_from_cedula($cedula)]);
$driver = $stmt->fetch();

if (!$driver) {
    vixy_json_error(404, 'driver_not_found', 'Conductor no encontrado');
}

vixy_json_response(['ok' => true, 'driver' => vixy_driver_to_profile($pdo, $driver)]);
