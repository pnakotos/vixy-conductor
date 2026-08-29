-- Add passenger wallet transactions to an existing installation.
CREATE TABLE IF NOT EXISTS vixy_passenger_transactions (
  id VARCHAR(60) NOT NULL PRIMARY KEY,
  passenger_id BIGINT UNSIGNED NOT NULL,
  type ENUM('recharge','trip_payment','refund') NOT NULL,
  amount_usd DECIMAL(8,2) NOT NULL DEFAULT 0,
  amount_ves DECIMAL(12,2) DEFAULT NULL,
  bcv_rate_used DECIMAL(8,2) DEFAULT NULL,
  method VARCHAR(20) NOT NULL,
  reference_number VARCHAR(60) DEFAULT NULL,
  description VARCHAR(255) DEFAULT NULL,
  status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_vixy_passenger_transactions (passenger_id, status),
  CONSTRAINT fk_vixy_passenger_transactions_passenger FOREIGN KEY (passenger_id) REFERENCES vixy_passengers (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
