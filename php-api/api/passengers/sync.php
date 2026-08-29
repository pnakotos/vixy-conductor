<?php
declare(strict_types=1);

require_once __DIR__ . '/../../config/bootstrap.php';

vixy_require_auth();

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    vixy_json_error(405, 'method_not_allowed', 'Usa POST');
}

$input = vixy_json_input();
$passengerUid = vixy_clean_string($input['passengerUid'] ?? '', 60);
$fullName = vixy_clean_string($input['fullName'] ?? '', 150);

if ($passengerUid === '' || $fullName === '') {
    vixy_json_error(422, 'validation_error', 'passengerUid y fullName son obligatorios');
}

$cedula = vixy_clean_string($input['cedula'] ?? '', 20) ?: null;

$pdo = vixy_db();

// Regla de negocio: la cedula no puede repetirse entre pasajeros distintos.
if ($cedula !== null) {
    $dupCheck = $pdo->prepare('SELECT passenger_uid FROM vixy_passengers WHERE cedula = :cedula AND passenger_uid <> :uid LIMIT 1');
    $dupCheck->execute(['cedula' => $cedula, 'uid' => $passengerUid]);
    if ($dupCheck->fetch()) {
        vixy_json_error(409, 'cedula_already_registered', 'Esa cedula ya esta registrada por otro pasajero');
    }
}

$stmt = $pdo->prepare(
    'INSERT INTO vixy_passengers (
        passenger_uid, full_name, phone, email, cedula, photo_url,
        is_verified, verification_status, emergency_contact, emergency_phone
     ) VALUES (
        :passenger_uid, :full_name, :phone, :email, :cedula, :photo_url,
        :is_verified, :verification_status, :emergency_contact, :emergency_phone
     ) ON DUPLICATE KEY UPDATE
        full_name = VALUES(full_name), phone = VALUES(phone), email = VALUES(email),
        cedula = VALUES(cedula), photo_url = VALUES(photo_url),
        is_verified = VALUES(is_verified), verification_status = VALUES(verification_status),
        emergency_contact = VALUES(emergency_contact), emergency_phone = VALUES(emergency_phone)'
);
try {
    $stmt->execute([
        'passenger_uid' => $passengerUid,
        'full_name' => $fullName,
        'phone' => vixy_clean_string($input['phone'] ?? '', 30) ?: null,
        'email' => vixy_clean_string($input['email'] ?? '', 150) ?: null,
        'cedula' => $cedula,
        'photo_url' => vixy_clean_string($input['avatarUrl'] ?? '', 255) ?: null,
        'is_verified' => !empty($input['isVerified']) ? 1 : 0,
        'verification_status' => in_array($input['verificationStatus'] ?? '', ['unverified', 'pending', 'verified', 'rejected'], true)
            ? $input['verificationStatus'] : 'unverified',
        'emergency_contact' => vixy_clean_string($input['emergencyContact'] ?? '', 150) ?: null,
        'emergency_phone' => vixy_clean_string($input['emergencyPhone'] ?? '', 30) ?: null,
    ]);
} catch (PDOException $e) {
    if ($e->getCode() === '23000') {
        vixy_json_error(409, 'cedula_already_registered', 'Esa cedula ya esta registrada por otro pasajero');
    }
    throw $e;
}

vixy_json_response(['ok' => true, 'passengerUid' => $passengerUid]);