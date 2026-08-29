-- ============================================================================
-- OBSOLETO — NO EJECUTAR. Ver database/03_align_with_vixy_admin_schema.sql
-- ============================================================================
-- Esta migración extendía el esquema `vixy_*` (obsoleto, ver schema.sql).
-- La base real de producción usa `drivers`, `driver_wallet_transactions`,
-- `driver_location_history`, `emergency_alerts`, `rides`,
-- `ride_dispatch_attempts`, `ride_status_history` y `driver_notifications`
-- (esquema de Index-vixy-admin). Se conserva como referencia histórica.
-- ============================================================================

-- ============================================================================
-- Vixy Conductor — GPS en vivo, autenticación real del conductor, emergencias
-- reales y eventos de viaje (rechazo/cancelación) persistidos en BD.
-- ============================================================================
-- Ejecutar UNA SOLA VEZ, después de `database/schema.sql` y las migraciones
-- 001-003 de `database/migrations/`. Ver `IMPLEMENTACION_CONDUCTOR_ADMIN.md`
-- del repositorio `vixy-admin` para el orden completo de despliegue.
-- No es destructiva: solo agrega columnas/tablas nuevas.
-- ============================================================================

SET NAMES utf8mb4;

-- ----------------------------------------------------------------------------
-- Autenticación propia de la app conductor (login/registro con contraseña) +
-- foto de perfil real (antes solo se guardaba una URL escrita a mano).
-- ----------------------------------------------------------------------------
ALTER TABLE vixy_drivers
  ADD COLUMN IF NOT EXISTS profile_photo_url VARCHAR(255) DEFAULT NULL AFTER city,
  ADD COLUMN IF NOT EXISTS password_hash VARCHAR(255) DEFAULT NULL COMMENT 'Hash bcrypt/argon2, nunca texto plano' AFTER profile_photo_url,
  ADD COLUMN IF NOT EXISTS auth_token VARCHAR(255) DEFAULT NULL COMMENT 'Token de sesión activo de la app conductor' AFTER password_hash,
  ADD COLUMN IF NOT EXISTS device_token VARCHAR(255) DEFAULT NULL COMMENT 'Token push (FCM) del dispositivo' AFTER auth_token,
  ADD COLUMN IF NOT EXISTS last_login_at DATETIME DEFAULT NULL AFTER device_token;

-- MySQL/MariaDB antiguos no soportan "ADD UNIQUE KEY IF NOT EXISTS"; se ignora
-- el error 1061 (duplicate key name) si ya se aplicó esta migración antes.
ALTER TABLE vixy_drivers ADD UNIQUE KEY uq_vixy_drivers_auth_token (auth_token);

-- ----------------------------------------------------------------------------
-- Historial de posiciones GPS reales del conductor (además del último punto
-- cacheado en vixy_drivers.last_lat/last_lng), para trazabilidad y auditoría.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS vixy_driver_locations (
  id           BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  driver_id    BIGINT UNSIGNED NOT NULL,
  lat          DECIMAL(10,7) NOT NULL,
  lng          DECIMAL(10,7) NOT NULL,
  is_online    TINYINT(1) DEFAULT NULL,
  trip_id      VARCHAR(60) DEFAULT NULL,
  recorded_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_vixy_driver_locations_driver_time (driver_id, recorded_at),
  CONSTRAINT fk_vixy_driver_locations_driver FOREIGN KEY (driver_id) REFERENCES vixy_drivers (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- Alertas de emergencia reales (botón de pánico silencioso): robo, accidente,
-- SOS o falla mecánica, visibles para el panel administrativo.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS vixy_emergency_alerts (
  id          VARCHAR(60) NOT NULL PRIMARY KEY,
  driver_id   BIGINT UNSIGNED NOT NULL,
  trip_id     VARCHAR(60) DEFAULT NULL,
  type        ENUM('robo','accidente','sos','mecanico') NOT NULL,
  lat         DECIMAL(10,7) NOT NULL,
  lng         DECIMAL(10,7) NOT NULL,
  -- Valores en inglés a propósito: el panel vixy-admin (admin_conductor_realtime.php)
  -- ya traduce estos valores a español para mostrarlos; si se guardan en español no los reconoce.
  status      ENUM('pending','in_progress','resolved','false_alarm') NOT NULL DEFAULT 'pending',
  notes       VARCHAR(255) DEFAULT NULL,
  resolved_by VARCHAR(150) DEFAULT NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_vixy_emergency_driver (driver_id, status),
  CONSTRAINT fk_vixy_emergency_driver FOREIGN KEY (driver_id) REFERENCES vixy_drivers (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- Eventos de viaje (rechazos, cancelaciones) que no ameritan cambiar
-- vixy_trips.status directamente pero deben quedar auditados.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS vixy_trip_events (
  id         BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  trip_id    VARCHAR(60) NOT NULL,
  driver_id  BIGINT UNSIGNED DEFAULT NULL,
  event_type ENUM('rejected','cancelled','accepted','completed') NOT NULL,
  reason     VARCHAR(255) DEFAULT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_vixy_trip_events_trip (trip_id),
  KEY idx_vixy_trip_events_driver (driver_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- Calificación y comentario del pasajero hacia el conductor, persistidos
-- directamente en el viaje (antes solo vivían en el estado local de la app).
-- ----------------------------------------------------------------------------
ALTER TABLE vixy_trips
  ADD COLUMN IF NOT EXISTS passenger_rating TINYINT UNSIGNED DEFAULT NULL AFTER status,
  ADD COLUMN IF NOT EXISTS passenger_feedback VARCHAR(500) DEFAULT NULL AFTER passenger_rating;
