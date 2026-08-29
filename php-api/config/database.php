<?php
declare(strict_types=1);

/**
 * Conexión PDO compartida (MySQL/MariaDB) usando credenciales de entorno.
 */
function vixy_db(): PDO
{
    static $pdo = null;

    if ($pdo !== null) {
        return $pdo;
    }

    $host = getenv('DB_HOST') ?: '127.0.0.1';
    $port = getenv('DB_PORT') ?: '3306';
    $name = getenv('DB_NAME') ?: '';
    $user = getenv('DB_USER') ?: '';
    $pass = getenv('DB_PASS') ?: '';

    $dsn = "mysql:host={$host};port={$port};dbname={$name};charset=utf8mb4";

    try {
        $pdo = new PDO($dsn, $user, $pass, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
        ]);
    } catch (PDOException $e) {
        error_log('vixy_db connection failed: ' . $e->getMessage());
        $payload = ['ok' => false, 'error' => 'db_connection_failed', 'message' => 'No se pudo conectar a la base de datos'];
        if (getenv('VIXY_DEBUG') === '1') {
            $payload['debug'] = $e->getMessage();
        }
        vixy_json_response($payload, 500);
    }

    return $pdo;
}
