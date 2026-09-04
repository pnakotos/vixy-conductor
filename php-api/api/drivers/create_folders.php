<?php
/**
 * Script para crear carpetas de documentos para todos los conductores existentes.
 * Ejecutar una sola vez después de la migración 16.
 * Acceso: https://www.vhixy.site/php-api/api/drivers/create_folders.php?key=TU_API_KEY
 */
declare(strict_types=1);

require_once __DIR__ . '/../../config/bootstrap.php';

// Solo POST con API key válida
if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    vixy_json_error(405, 'method_not_allowed', 'Usa POST');
}

vixy_require_auth(); // Valida X-Api-Key

$pdo = vixy_db();
$drivers = $pdo->query('SELECT id, name, doc_folder_path FROM drivers')->fetchAll();

$baseDir = $_SERVER['DOCUMENT_ROOT'] . '/uploads/drivers/';
$created = 0;
$errors = [];

foreach ($drivers as $driver) {
    $driverId = $driver['id'];
    $folderPath = 'uploads/drivers/' . $driverId . '/';
    $fullPath = $baseDir . $driverId;
    
    // Actualizar BD si no tiene la ruta
    if (empty($driver['doc_folder_path'])) {
        $pdo->prepare('UPDATE drivers SET doc_folder_path = ? WHERE id = ?')
            ->execute([$folderPath, $driverId]);
    }
    
    // Crear carpeta física
    if (!is_dir($fullPath)) {
        if (mkdir($fullPath, 0755, true)) {
            $created++;
        } else {
            $errors[] = "No se pudo crear: $driverId";
        }
    }
}

vixy_json_response([
    'ok' => true,
    'total_drivers' => count($drivers),
    'folders_created' => $created,
    'errors' => $errors,
    'base_path' => $baseDir
]);
