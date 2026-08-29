-- ==========================================================================
-- Migración 004 — Ajustes de coherencia para la base real que usa la app
-- ==========================================================================
-- Esta migración corrige inconsistencias que la app del conductor espera en
-- la base real del esquema que me pasaste (`drivers`, `backend_users`, `rides`,
-- `driver_services`, etc.). Debe ejecutarse DESPUÉS del esquema principal y
-- antes de la primera prueba en vivo.
-- ==========================================================================

SET NAMES utf8mb4;

-- Procedimiento auxiliar: crea un índice único solo si todavía no existe,
-- para poder re-ejecutar esta migración sin errores "Duplicate key name".
DROP PROCEDURE IF EXISTS vixy_add_unique_index_if_missing;
DELIMITER $$
CREATE PROCEDURE vixy_add_unique_index_if_missing(
  IN p_table VARCHAR(64),
  IN p_index VARCHAR(64),
  IN p_columns VARCHAR(255)
)
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.statistics
    WHERE table_schema = DATABASE() AND table_name = p_table AND index_name = p_index
  ) THEN
    SET @ddl = CONCAT('ALTER TABLE `', p_table, '` ADD UNIQUE INDEX `', p_index, '` (', p_columns, ')');
    PREPARE stmt FROM @ddl;
    EXECUTE stmt;
    DEALLOCATE PREPARE stmt;
  END IF;
END$$
DELIMITER ;

-- ---------------------------------------------------------------------
-- 0) drivers: falta `username` (login por cédula lo usa como identificador)
--    y las columnas propias de autenticación de la app conductor
--    (password_hash/auth_token/last_login_at nunca existieron en `drivers`,
--    solo en el `vixy_drivers` obsoleto).
-- ---------------------------------------------------------------------
ALTER TABLE drivers
  ADD COLUMN IF NOT EXISTS username VARCHAR(80) NULL AFTER name,
  ADD COLUMN IF NOT EXISTS password_hash VARCHAR(255) NULL AFTER username,
  ADD COLUMN IF NOT EXISTS auth_token VARCHAR(255) NULL AFTER password_hash,
  ADD COLUMN IF NOT EXISTS last_login_at DATETIME NULL AFTER auth_token;

UPDATE drivers
SET username = LOWER(REGEXP_REPLACE(doc_cedula_number, '[^a-zA-Z0-9]', ''))
WHERE (username IS NULL OR username = '') AND doc_cedula_number IS NOT NULL;

-- Si todavía hay duplicados, revisa antes de reintentar la creación del índice
-- SELECT username, COUNT(*) AS total
-- FROM drivers
-- GROUP BY username
-- HAVING COUNT(*) > 1;
CALL vixy_add_unique_index_if_missing('drivers', 'uq_drivers_username', 'username');

-- ---------------------------------------------------------------------
-- 1) backend_users: faltaba `username` para que el índice único funcione
-- ---------------------------------------------------------------------
ALTER TABLE backend_users
  ADD COLUMN IF NOT EXISTS username VARCHAR(80) NULL AFTER name;

UPDATE backend_users
SET username = LOWER(REPLACE(email, '@', '_'))
WHERE username IS NULL OR username = '';

-- Si todavía hay duplicados, revisa antes de reintentar la creación del índice
-- SELECT username, COUNT(*) AS total
-- FROM backend_users
-- GROUP BY username
-- HAVING COUNT(*) > 1;
CALL vixy_add_unique_index_if_missing('backend_users', 'uq_backend_users_username', 'username');

-- ---------------------------------------------------------------------
-- 2) drivers: falta `profile_photo_url` para la foto de perfil real
-- ---------------------------------------------------------------------
ALTER TABLE drivers
  ADD COLUMN IF NOT EXISTS profile_photo_url VARCHAR(500) DEFAULT NULL AFTER doc_vehicle_color;

-- Verifica y corrige duplicados antes de crear índices únicos reales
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
CALL vixy_add_unique_index_if_missing('drivers', 'uq_drivers_doc_cedula_number', 'doc_cedula_number');
CALL vixy_add_unique_index_if_missing('drivers', 'uq_drivers_doc_plate_number', 'doc_plate_number');

-- ---------------------------------------------------------------------
-- 2.5) Tabla: driver_services (si no existe aún)
--       Cada conductor puede ofrecer múltiples servicios (taxi/mototaxi/delivery)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS driver_services (
  driver_id VARCHAR(40) NOT NULL,
  service_type ENUM('taxi','mototaxi','delivery') NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (driver_id, service_type),
  CONSTRAINT fk_driver_services_driver FOREIGN KEY (driver_id) REFERENCES drivers (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- 3) Normalizar la categoría del conductor: la app usa `taxi`, no `auto`
-- ---------------------------------------------------------------------
UPDATE drivers
SET category = 'taxi'
WHERE category = 'auto';

-- ---------------------------------------------------------------------
-- 4) Normalizar rides: la app y la API consumen `taxi`, no `auto`
-- ---------------------------------------------------------------------
UPDATE rides
SET category = 'taxi'
WHERE category = 'auto';

ALTER TABLE rides
  MODIFY category ENUM('moto','taxi','delivery') NOT NULL;

DROP PROCEDURE IF EXISTS vixy_add_unique_index_if_missing;

-- ---------------------------------------------------------------------
-- 5) Revisión de coherencia rápida para primera prueba
-- ---------------------------------------------------------------------
-- SELECT * FROM drivers WHERE profile_photo_url IS NOT NULL LIMIT 5;
-- SELECT * FROM backend_users LIMIT 5;
-- SELECT category, COUNT(*) FROM rides GROUP BY category;
-- SELECT category, COUNT(*) FROM drivers GROUP BY category;

SET NAMES utf8mb4;
