<?php
declare(strict_types=1);

require_once __DIR__ . '/../../config/bootstrap.php';

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    vixy_json_error(405, 'method_not_allowed', 'Usa POST');
}

$driver = vixy_require_driver_auth();
$driverId = $driver['id'];

// Directorio base: ajustar según tu estructura en public_html
$baseDir = $_SERVER['DOCUMENT_ROOT'] . '/uploads/drivers/' . $driverId . '/';
$baseUrl = '/uploads/drivers/' . $driverId . '/';

// Crear carpeta si no existe
if (!is_dir($baseDir)) {
    if (!mkdir($baseDir, 0755, true)) {
        vixy_json_error(500, 'folder_error', 'No se pudo crear la carpeta del conductor');
    }
}

// Tipos de documento permitidos
$allowedTypes = [
    'cedula' => 'cedula',
    'licencia' => 'licencia', 
    'certificado_medico' => 'certificado_medico',
    'rcv' => 'rcv',
    'foto_vehiculo' => 'foto_vehiculo'
];

$docType = $_POST['doc_type'] ?? '';
if (!isset($allowedTypes[$docType])) {
    vixy_json_error(422, 'validation_error', 'Tipo de documento no válido');
}

if (!isset($_FILES['file']) || $_FILES['file']['error'] !== UPLOAD_ERR_OK) {
    vixy_json_error(422, 'validation_error', 'No se recibió el archivo');
}

$file = $_FILES['file'];
$maxSize = 5 * 1024 * 1024; // 5MB
if ($file['size'] > $maxSize) {
    vixy_json_error(422, 'validation_error', 'El archivo excede 5MB');
}

// Validar tipo MIME
$finfo = finfo_open(FILEINFO_MIME_TYPE);
$mime = finfo_file($finfo, $file['tmp_name']);
finfo_close($finfo);

$allowedMimes = ['image/jpeg' => '.jpg', 'image/png' => '.png', 'image/webp' => '.webp'];
if (!isset($allowedMimes[$mime])) {
    vixy_json_error(422, 'validation_error', 'Solo se permiten imágenes JPG, PNG o WebP');
}

$extension = $allowedMimes[$mime];
$filename = $allowedTypes[$docType] . $extension;
$filepath = $baseDir . $filename;
$fileurl = $baseUrl . $filename;

// Eliminar versión anterior si existe (cualquier extensión)
foreach (['.jpg', '.png', '.webp'] as $ext) {
    $old = $baseDir . $allowedTypes[$docType] . $ext;
    if (file_exists($old)) unlink($old);
}

if (!move_uploaded_file($file['tmp_name'], $filepath)) {
    vixy_json_error(500, 'upload_error', 'No se pudo guardar el archivo');
}

// Actualizar solo la carpeta en BD (la imagen se sirve directo)
$pdo = vixy_db();
$folderPath = 'uploads/drivers/' . $driverId . '/';
$stmt = $pdo->prepare('UPDATE drivers SET doc_folder_path = :folder WHERE id = :id');
$stmt->execute(['folder' => $folderPath, 'id' => $driverId]);

// Log de actividad
$logStmt = $pdo->prepare('INSERT INTO driver_activity_logs (driver_id, driver_name, action, details, ip_address) VALUES (:id, :name, "upload_doc", :details, :ip)');
$logStmt->execute([
    'id' => $driverId, 
    'name' => $driver['name'], 
    'details' => "Subió documento: $docType",
    'ip' => $_SERVER['REMOTE_ADDR'] ?? null
]);

vixy_json_response([
    'ok' => true,
    'doc_type' => $docType,
    'file_url' => $fileurl,
    'folder_path' => $folderPath,
    'message' => 'Documento subido correctamente'
]);
