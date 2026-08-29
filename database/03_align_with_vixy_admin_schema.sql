-- ============================================================================
-- Vixy Conductor — alineación con el esquema REAL de producción (vixy-admin)
-- ============================================================================
-- El esquema de producción es el de `Index-vixy-admin` (database/01_schema.sql
-- y siguientes), NO el `vixy_*` que este repo definía antes en `schema.sql` /
-- `02_add_realtime_driver_state.sql` (esos archivos quedaron OBSOLETOS y ya no
-- se deben ejecutar: la tabla `vixy_drivers` nunca existió en producción).
--
-- La app conductor ahora lee/escribe directamente las tablas reales:
-- `drivers`, `driver_services`, `driver_wallet_transactions`,
-- `driver_location_history`, `driver_activity_logs`, `emergency_alerts`,
-- `rides`, `ride_dispatch_attempts`, `ride_status_history`,
-- `driver_notifications`, `completed_services`, `system_config`.
--
-- Esta migración solo AGREGA lo mínimo que falta en esas tablas reales;
-- no crea nada que ya exista. Ejecutar UNA SOLA VEZ, después de que
-- `01_schema.sql` (y sus siguientes) de vixy-admin ya estén aplicados.
-- ============================================================================

SET NAMES utf8mb4;

-- Foto de perfil del conductor (distinta de `doc_foto_vehiculo_url`, que es la
-- foto del vehículo). Requerida por la tarjeta de presentación de la app.
ALTER TABLE `drivers`
  ADD COLUMN IF NOT EXISTS `profile_photo_url` VARCHAR(500) DEFAULT NULL AFTER `doc_vehicle_color`;

-- ---------------------------------------------------------------------
-- Backend users: la app/admin y el login de backend esperan `username` y un
-- índice único. Normaliza los registros existentes antes de crear el índice.
-- ---------------------------------------------------------------------
ALTER TABLE `backend_users`
  ADD COLUMN IF NOT EXISTS `username` VARCHAR(80) NULL AFTER `name`;

UPDATE `backend_users`
SET `username` = LOWER(REPLACE(`email`, '@', '_'))
WHERE `username` IS NULL OR `username` = '';

-- Diagnóstico importante antes de crear el índice único:
-- SELECT username, COUNT(*) AS total
-- FROM backend_users
-- GROUP BY username
-- HAVING COUNT(*) > 1;
ALTER TABLE `backend_users`
  ADD UNIQUE INDEX `uq_backend_users_username` (`username`);

-- ---------------------------------------------------------------------
-- Conductores: la app usa `doc_cedula_number` y `doc_plate_number` como
-- identidad y exige unicidad para evitar duplicados en registro/login.
-- ---------------------------------------------------------------------
ALTER TABLE `drivers`
  ADD UNIQUE INDEX `uq_drivers_doc_cedula_number` (`doc_cedula_number`),
  ADD UNIQUE INDEX `uq_drivers_doc_plate_number` (`doc_plate_number`);

-- Diagnóstico antes de crear índices únicos:
-- SELECT doc_cedula_number, COUNT(*) AS total
-- FROM drivers
-- WHERE doc_cedula_number IS NOT NULL
-- GROUP BY doc_cedula_number
-- HAVING COUNT(*) > 1;
--
-- SELECT doc_plate_number, COUNT(*) AS total
-- FROM drivers
-- WHERE doc_plate_number IS NOT NULL
-- GROUP BY doc_plate_number
-- HAVING COUNT(*) > 1;

-- ---------------------------------------------------------------------
-- Normalización de categoría: la app y la API usan `taxi`, no `auto`.
-- ---------------------------------------------------------------------
UPDATE `drivers`
SET `category` = 'taxi'
WHERE `category` = 'auto';

UPDATE `rides`
SET `category` = 'taxi'
WHERE `category` = 'auto';

ALTER TABLE `rides`
  MODIFY `category` ENUM('moto', 'taxi', 'delivery') NOT NULL;

-- ---------------------------------------------------------------------
-- Opcional: si quieres dejarlo 100% consistente con el flujo del conductor,
-- puedes verificar que la categoría primaria de conductores y viajes quede
-- normalizada antes de la primera prueba en vivo.
-- ---------------------------------------------------------------------
-- SELECT category, COUNT(*) FROM drivers GROUP BY category;
-- SELECT category, COUNT(*) FROM rides GROUP BY category;
