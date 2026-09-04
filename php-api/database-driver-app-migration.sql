-- Importar una sola vez en phpMyAdmin DESPUES de 00_vixy_base_de_datos_completa.sql.
-- No contiene DROP, DELETE ni ALTER destructivos.
ALTER TABLE drivers ADD UNIQUE KEY uq_drivers_cedula (doc_cedula_number);
ALTER TABLE driver_location_history ADD KEY idx_location_online (is_online, recorded_at);

CREATE TABLE IF NOT EXISTS api_rate_limits (
	rate_key CHAR(64) NOT NULL PRIMARY KEY,
	attempts SMALLINT UNSIGNED NOT NULL DEFAULT 0,
	window_started_at DATETIME NOT NULL,
	updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;