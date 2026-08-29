<?php
declare(strict_types=1);

/**
 * Helpers compartidos para mapear las columnas reales de la tabla `drivers`
 * (esquema de producción de vixy-admin) al formato que ya consume el
 * frontend de Vixy Driver, y para traducir entre las categorías de la app
 * pasajero ('moto'/'auto'/'delivery') y las de `drivers.category` /
 * `driver_services.service_type` ('mototaxi'/'taxi'/'delivery').
 */

const VIXY_DRIVER_SAFE_COLUMNS = 'id, name, username, email, phone, category, status, balance_usd, rating,
    completed_trips, lat, lng, location_name, registered_at, last_active, is_online,
    rejection_reason, block_reason,
    doc_cedula_url, doc_cedula_number, doc_licencia_url, doc_licencia_number,
    doc_certificado_medico_url, doc_rcv_url, doc_foto_vehiculo_url,
    doc_plate_number, doc_vehicle_model, doc_vehicle_year, doc_vehicle_color,
    profile_photo_url, created_at, updated_at';

function vixy_driver_id_gen(): string
{
    return 'drv-' . bin2hex(random_bytes(8));
}

/** 'moto'/'taxi'/'delivery' (app conductor) -> 'mototaxi'/'taxi'/'delivery' (drivers.category). */
function vixy_service_to_category(string $service): string
{
    return $service === 'moto' ? 'mototaxi' : ($service === 'taxi' ? 'taxi' : 'delivery');
}

/** 'mototaxi'/'taxi'/'delivery' (drivers.category) -> 'moto'/'taxi'/'delivery' (app conductor). */
function vixy_category_to_service(string $category): string
{
    return $category === 'mototaxi' ? 'moto' : ($category === 'taxi' ? 'taxi' : 'delivery');
}

/** Deriva un username estable a partir de la cédula (login sin exigir un campo nuevo). */
function vixy_username_from_cedula(string $cedula): string
{
    return strtolower(preg_replace('/[^a-z0-9]/i', '', $cedula) ?? $cedula);
}

/** El schema real exige email UNIQUE NOT NULL; se sintetiza uno si el conductor no da uno real. */
function vixy_synth_email(string $cedula): string
{
    return vixy_username_from_cedula($cedula) . '@drivers.vhixy.site';
}

/** Lee los servicios (moto/taxi/delivery) que ofrece un conductor desde driver_services. */
function vixy_driver_services(PDO $pdo, string $driverId): array
{
    $stmt = $pdo->prepare('SELECT service_type FROM driver_services WHERE driver_id = ?');
    $stmt->execute([$driverId]);
    return array_map('vixy_category_to_service', array_column($stmt->fetchAll(), 'service_type'));
}

/** Reemplaza los servicios ofrecidos por un conductor (usado en registro/actualización de perfil). */
function vixy_set_driver_services(PDO $pdo, string $driverId, array $services): array
{
    $allowed = ['moto', 'taxi', 'delivery'];
    $services = array_values(array_unique(array_intersect($services, $allowed)));
    if (empty($services)) {
        $services = ['taxi'];
    }

    $pdo->prepare('DELETE FROM driver_services WHERE driver_id = ?')->execute([$driverId]);
    $stmt = $pdo->prepare('INSERT INTO driver_services (driver_id, service_type) VALUES (?, ?)');
    foreach ($services as $service) {
        $stmt->execute([$driverId, vixy_service_to_category($service)]);
    }
    $pdo->prepare('UPDATE drivers SET category = ? WHERE id = ?')
        ->execute([vixy_service_to_category($services[0]), $driverId]);

    return $services;
}

/**
 * Convierte una fila real de `drivers` (+consultas auxiliares) al perfil que
 * espera el frontend (DriverProfile en src/types.ts).
 * Robusto: si faltan tablas opcionales, usa valores por defecto en vez de fallar.
 */
function vixy_driver_to_profile(PDO $pdo, array $driver): array
{
    $balance = (float) $driver['balance_usd'];
    $threshold = -0.50;
    $hasInitialRecharge = false;
    $acceptanceRate = 100.0;
    $servicesOffered = [vixy_category_to_service((string) $driver['category'])];

    try {
        $registeredServices = vixy_driver_services($pdo, (string) $driver['id']);
        if (!empty($registeredServices)) {
            $servicesOffered = $registeredServices;
        }
    } catch (PDOException $e) {
        // La tabla de servicios es opcional durante una migración gradual.
    }

    // Tabla system_config (opcional)
    try {
        $configStmt = $pdo->query('SELECT negative_balance_threshold FROM system_config WHERE id = 1 LIMIT 1');
        $configRow = $configStmt->fetch();
        if ($configRow) {
            $threshold = (float) $configRow['negative_balance_threshold'];
        }
    } catch (PDOException $e) {
        // Tabla no existe; usa defaults
    }

    // Tabla driver_wallet_transactions (opcional)
    try {
        $hasRechargeStmt = $pdo->prepare(
            "SELECT COUNT(*) FROM driver_wallet_transactions
              WHERE driver_id = ? AND type = 'recharge' AND status = 'completed'"
        );
        $hasRechargeStmt->execute([$driver['id']]);
        $hasInitialRecharge = ((int) $hasRechargeStmt->fetchColumn()) > 0;
    } catch (PDOException $e) {
        // Tabla no existe; $hasInitialRecharge queda false
    }

    // Tabla ride_dispatch_attempts (opcional)
    try {
        $acceptanceStmt = $pdo->prepare(
            "SELECT
                SUM(CASE WHEN status IN ('accepted', 'expired') THEN 1 ELSE 0 END) AS answered,
                SUM(CASE WHEN status = 'accepted' THEN 1 ELSE 0 END) AS accepted
             FROM ride_dispatch_attempts WHERE driver_id = ?"
        );
        $acceptanceStmt->execute([$driver['id']]);
        $acceptanceRow = $acceptanceStmt->fetch();
        if ($acceptanceRow) {
            $answered = (int) ($acceptanceRow['answered'] ?? 0);
            $acceptanceRate = $answered > 0 ? round(((int) $acceptanceRow['accepted']) * 100 / $answered, 2) : 100.0;
        }
    } catch (PDOException $e) {
        // Tabla no existe; acceptanceRate queda 100.0
    }

    $isApproved = $driver['status'] === 'activo';

    return [
        'id' => $driver['id'],
        'cedula' => $driver['doc_cedula_number'] ?? '',
        'full_name' => $driver['name'],
        'phone' => $driver['phone'],
        'email' => $driver['email'],
        'plate_number' => $driver['doc_plate_number'] ?? '',
        'city' => $driver['location_name'] ?? '',
        'profile_photo_url' => $driver['profile_photo_url'] ?? '',
        'rating' => (float) $driver['rating'],
        'total_trips' => (int) $driver['completed_trips'],
        'acceptance_rate' => $acceptanceRate,
        'services_offered' => $servicesOffered,
        'is_verified_by_vixy' => $isApproved,
        'is_approved' => $isApproved,
        'is_active_online' => (bool) $driver['is_online'],
        'is_suspended_by_balance' => $balance < $threshold,
        'has_initial_recharge' => $hasInitialRecharge,
        'balance_usd' => $balance,
        'status' => $driver['status'],
        'rejection_reason' => $driver['rejection_reason'] ?? null,
        'block_reason' => $driver['block_reason'] ?? null,
    ];
}
