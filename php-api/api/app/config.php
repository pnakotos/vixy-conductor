<?php
declare(strict_types=1);

require_once __DIR__ . '/../../config/bootstrap.php';

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'GET') {
    vixy_json_error(405, 'method_not_allowed', 'Usa GET');
}

vixy_require_driver_auth();
$pdo = vixy_db();
$system = $pdo->query('SELECT gateway_pago_movil, gateway_zelle, gateway_binance_pay, gateway_efectivo, gateway_tarjeta, gateway_bank_transfer FROM system_config WHERE id = 1')->fetch() ?: [];
$contact = $pdo->query('SELECT whatsapp_number, telegram_user_or_link, emergency_phone, driver_support_phone, support_email FROM contact_social_config WHERE id = 1')->fetch() ?: [];

vixy_json_response(['ok' => true, 'config' => [
    'paymentGateways' => [
        'pago_movil' => !empty($system['gateway_pago_movil']),
        'zinli' => false,
        'binance' => !empty($system['gateway_binance_pay']),
        'paypal' => false,
        'zelle' => !empty($system['gateway_zelle']),
        'efectivo' => !empty($system['gateway_efectivo']),
        'tarjeta' => !empty($system['gateway_tarjeta']),
        'transferencia' => !empty($system['gateway_bank_transfer']),
    ],
    'support' => [
        'whatsappNumber' => (string) ($contact['whatsapp_number'] ?? ''),
        'telegramLink' => (string) ($contact['telegram_user_or_link'] ?? ''),
        'emergencyPhone' => (string) ($contact['emergency_phone'] ?? ''),
        'driverSupportPhone' => (string) ($contact['driver_support_phone'] ?? ''),
        'supportEmail' => (string) ($contact['support_email'] ?? ''),
    ],
]]);