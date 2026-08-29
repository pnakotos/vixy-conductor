<?php
declare(strict_types=1);

require_once __DIR__ . '/../../config/bootstrap.php';

vixy_require_auth();

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    vixy_json_error(405, 'method_not_allowed', 'Usa POST');
}

const VIXY_MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB
const VIXY_ALLOWED_MIME = [
    'image/jpeg' => 'jpg',
    'image/png' => 'png',
    'application/pdf' => 'pdf',
];

/** Decodifica y valida un archivo base64, devolviendo [bytes, extensión real]. */
function vixy_decode_upload(string $base64): array
{
    // Corta "data:<mime>;base64,<...>" si viene con prefijo de data URL.
    $clean = preg_replace('/^data:[^;]+;base64,/', '', trim($base64));
    if ($clean === null || $clean === '') {
        vixy_json_error(422, 'validation_error', 'Archivo vacío o inválido');
    }
    // Tamaño base64 aproximado antes de decodificar, para no gastar memoria de más.
    if (strlen($clean) > (int) (VIXY_MAX_UPLOAD_BYTES * 1.4)) {
        vixy_json_error(413, 'file_too_large', 'El archivo supera el límite de 5MB');
    }

    $bytes = base64_decode($clean, true);
    if ($bytes === false || strlen($bytes) === 0) {
        vixy_json_error(422, 'validation_error', 'No se pudo decodificar el archivo');
    }
    if (strlen($bytes) > VIXY_MAX_UPLOAD_BYTES) {
        vixy_json_error(413, 'file_too_large', 'El archivo supera el límite de 5MB');
    }

    $finfo = new finfo(FILEINFO_MIME_TYPE);
    $mime = $finfo->buffer($bytes) ?: '';
    if (!isset(VIXY_ALLOWED_MIME[$mime])) {
        vixy_json_error(422, 'invalid_file_type', 'Solo se permiten imágenes JPG/PNG o PDF');
    }

    return [$bytes, VIXY_ALLOWED_MIME[$mime]];
}

/** Guarda los bytes en php-api/uploads/drivers/{cedula}/ y devuelve la URL pública relativa. */
function vixy_store_upload(string $cedula, string $prefix, string $bytes, string $extension): string
{
    $safeCedula = preg_replace('/[^A-Za-z0-9\-]/', '_', $cedula) ?? 'unknown';
    $dir = __DIR__ . '/../../uploads/drivers/' . $safeCedula;
    if (!is_dir($dir) && !mkdir($dir, 0755, true) && !is_dir($dir)) {
        vixy_json_error(500, 'storage_error', 'No se pudo preparar el almacenamiento de archivos');
    }

    $fileName = $prefix . '-' . bin2hex(random_bytes(8)) . '.' . $extension;
    $fullPath = $dir . '/' . $fileName;
    if (file_put_contents($fullPath, $bytes) === false) {
        vixy_json_error(500, 'storage_error', 'No se pudo guardar el archivo');
    }

    return 'uploads/drivers/' . $safeCedula . '/' . $fileName;
}

$input = vixy_json_input();
$cedula = vixy_clean_string($input['cedula'] ?? '', 20);
$kind = vixy_clean_string($input['kind'] ?? 'document', 20); // 'photo' | 'document'
$fileBase64 = is_string($input['fileBase64'] ?? null) ? (string) $input['fileBase64'] : '';

if ($cedula === '' || $fileBase64 === '') {
    vixy_json_error(422, 'validation_error', 'cedula y fileBase64 son obligatorios');
}

$pdo = vixy_db();
$driverStmt = $pdo->prepare('SELECT id FROM vixy_drivers WHERE cedula = :cedula LIMIT 1');
$driverStmt->execute(['cedula' => $cedula]);
$driver = $driverStmt->fetch();

if (!$driver) {
    vixy_json_error(404, 'driver_not_found', 'Conductor no encontrado');
}

[$bytes, $extension] = vixy_decode_upload($fileBase64);

if ($kind === 'photo') {
    $relativePath = vixy_store_upload($cedula, 'photo', $bytes, $extension);
    $update = $pdo->prepare('UPDATE vixy_drivers SET profile_photo_url = :url WHERE id = :id');
    $update->execute(['url' => $relativePath, 'id' => $driver['id']]);

    vixy_json_response(['ok' => true, 'url' => $relativePath]);
}

// kind === 'document'
$name = vixy_clean_string($input['name'] ?? '', 150);
$legalBasis = vixy_clean_string($input['legalBasis'] ?? '', 255) ?: null;
$documentNumber = vixy_clean_string($input['documentNumber'] ?? '', 60) ?: null;
$degree = vixy_clean_string($input['degree'] ?? '', 20) ?: null;
$requiredFor = vixy_clean_string($input['requiredFor'] ?? '', 60) ?: null;

if ($name === '') {
    vixy_json_error(422, 'validation_error', 'name del documento es obligatorio');
}

$relativePath = vixy_store_upload($cedula, 'doc', $bytes, $extension);

$existing = $pdo->prepare('SELECT id FROM vixy_driver_documents WHERE driver_id = :driver_id AND name = :name LIMIT 1');
$existing->execute(['driver_id' => $driver['id'], 'name' => $name]);
$existingId = $existing->fetchColumn();

if ($existingId) {
    $stmt = $pdo->prepare(
        'UPDATE vixy_driver_documents
            SET status = "pending", url = :url, document_number = :document_number, degree = :degree,
                legal_basis = COALESCE(:legal_basis, legal_basis), required_for = COALESCE(:required_for, required_for),
                notes = "Pendiente de verificación por el panel administrativo."
          WHERE id = :id'
    );
    $stmt->execute([
        'url' => $relativePath, 'document_number' => $documentNumber, 'degree' => $degree,
        'legal_basis' => $legalBasis, 'required_for' => $requiredFor, 'id' => $existingId,
    ]);
} else {
    $stmt = $pdo->prepare(
        'INSERT INTO vixy_driver_documents (driver_id, name, legal_basis, status, url, degree, document_number, required_for, notes)
         VALUES (:driver_id, :name, :legal_basis, "pending", :url, :degree, :document_number, :required_for, "Pendiente de verificación por el panel administrativo.")'
    );
    $stmt->execute([
        'driver_id' => $driver['id'], 'name' => $name, 'legal_basis' => $legalBasis, 'url' => $relativePath,
        'degree' => $degree, 'document_number' => $documentNumber, 'required_for' => $requiredFor,
    ]);
}

vixy_json_response(['ok' => true, 'status' => 'pending', 'url' => $relativePath]);
