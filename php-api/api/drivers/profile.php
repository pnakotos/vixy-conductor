<?php
declare(strict_types=1);

require_once __DIR__ . '/../../config/bootstrap.php';

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    vixy_json_error(405, 'method_not_allowed', 'Usa POST');
}

$driver = vixy_require_driver_auth();
$input = vixy_json_input();
$plate = strtoupper(vixy_clean_string($input['plate'] ?? '', 20));
$services = is_array($input['services'] ?? null) ? $input['services'] : [];
$documents = is_array($input['documents'] ?? null) ? $input['documents'] : [];

if ($plate === '' || count($services) === 0) {
    vixy_json_error(422, 'validation_error', 'Placa y al menos un servicio son obligatorios');
}

$serviceMap = ['moto' => 'mototaxi', 'taxi' => 'taxi', 'delivery' => 'delivery'];
$normalizedServices = array_values(array_unique(array_filter(array_map(
    static fn ($service): ?string => is_string($service) && isset($serviceMap[$service]) ? $serviceMap[$service] : null,
    $services
))));
if ($normalizedServices === []) {
    vixy_json_error(422, 'validation_error', 'Servicios no válidos');
}

$fields = ['doc_cedula_number' => null, 'doc_licencia_number' => null, 'doc_rcv_url' => null, 'doc_plate_number' => $plate];
foreach ($documents as $document) {
    if (!is_array($document)) continue;
    $id = $document['id'] ?? '';
    $number = vixy_clean_string($document['documentNumber'] ?? '', 60);
    if ($id === 'doc-cedula' && $number !== '') $fields['doc_cedula_number'] = $number;
    if ($id === 'doc-licencia' && $number !== '') $fields['doc_licencia_number'] = $number;
    if ($id === 'doc-rcv') $fields['doc_rcv_url'] = vixy_clean_string($document['url'] ?? '', 500) ?: null;
}

$pdo = vixy_db();
try {
    $pdo->beginTransaction();
    $update = $pdo->prepare('UPDATE drivers SET doc_plate_number = :plate, doc_cedula_number = COALESCE(:cedula, doc_cedula_number), doc_licencia_number = COALESCE(:license, doc_licencia_number), doc_rcv_url = COALESCE(:rcv, doc_rcv_url), doc_folder_path = COALESCE(doc_folder_path, CONCAT("uploads/drivers/", id, "/")), updated_at = NOW() WHERE id = :id');
    $update->execute(['plate' => $fields['doc_plate_number'], 'cedula' => $fields['doc_cedula_number'], 'license' => $fields['doc_licencia_number'], 'rcv' => $fields['doc_rcv_url'], 'id' => $driver['id']]);
    $pdo->prepare('DELETE FROM driver_services WHERE driver_id = :id')->execute(['id' => $driver['id']]);
    $serviceStmt = $pdo->prepare('INSERT INTO driver_services (driver_id, service_type) VALUES (:driver_id, :service_type)');
    foreach ($normalizedServices as $service) $serviceStmt->execute(['driver_id' => $driver['id'], 'service_type' => $service]);
    $pdo->commit();
} catch (Throwable $exception) {
    if ($pdo->inTransaction()) $pdo->rollBack();
    vixy_json_error(500, 'profile_update_failed', 'No se pudo actualizar el perfil');
}

vixy_json_response(['ok' => true, 'message' => 'Perfil enviado para revisión administrativa', 'folder_path' => 'uploads/drivers/' . $driver['id'] . '/']);