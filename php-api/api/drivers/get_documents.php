<?php
declare(strict_types=1);

require_once __DIR__ . '/../../config/bootstrap.php';

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'GET') {
    vixy_json_error(405, 'method_not_allowed', 'Usa GET');
}

// Puede ser consultado por el conductor (su propio perfil) o por admin
$driverId = $_GET['driver_id'] ?? '';
$token = $_GET['token'] ?? '';

$pdo = vixy_db();

// Si viene driver_id, es consulta de admin (sin token de conductor)
// Si no, el conductor consulta sus propios documentos
if ($driverId === '') {
    $driver = vixy_require_driver_auth();
    $driverId = $driver['id'];
} else {
    // Aquí podrías agregar validación de admin si es necesario
    $driverId = vixy_clean_string($driverId, 40);
}

$stmt = $pdo->prepare('SELECT id, name, doc_folder_path, doc_cedula_number, doc_licencia_number, doc_plate_number FROM drivers WHERE id = :id LIMIT 1');
$stmt->execute(['id' => $driverId]);
$driver = $stmt->fetch();

if (!$driver) {
    vixy_json_error(404, 'not_found', 'Conductor no encontrado');
}

$folderPath = $driver['doc_folder_path'] ?? 'uploads/drivers/' . $driverId . '/';
$serverPath = $_SERVER['DOCUMENT_ROOT'] . '/' . $folderPath;

// Escanear archivos existentes en la carpeta
$documents = [];
$docTypes = [
    'cedula' => 'Cédula de Identidad',
    'licencia' => 'Licencia de Conducir',
    'certificado_medico' => 'Certificado Médico',
    'rcv' => 'RCV (Seguro)',
    'foto_vehiculo' => 'Foto del Vehículo'
];

foreach ($docTypes as $key => $label) {
    $found = false;
    foreach (['jpg', 'png', 'webp'] as $ext) {
        $filename = $key . '.' . $ext;
        $fullPath = $serverPath . $filename;
        if (file_exists($fullPath)) {
            $documents[$key] = [
                'exists' => true,
                'url' => '/' . $folderPath . $filename,
                'label' => $label,
                'size' => filesize($fullPath),
                'modified' => date('Y-m-d H:i:s', filemtime($fullPath))
            ];
            $found = true;
            break;
        }
    }
    if (!$found) {
        $documents[$key] = [
            'exists' => false,
            'url' => null,
            'label' => $label,
            'size' => 0,
            'modified' => null
        ];
    }
}

vixy_json_response([
    'ok' => true,
    'driver' => [
        'id' => $driver['id'],
        'name' => $driver['name'],
        'cedula' => $driver['doc_cedula_number'],
        'licencia' => $driver['doc_licencia_number'],
        'placa' => $driver['doc_plate_number'],
        'folder_path' => $folderPath
    ],
    'documents' => $documents
]);
