-- Add passenger profile fields when vixy_passengers already exists in production.
-- Run once after checking the current SHOW CREATE TABLE output.
ALTER TABLE vixy_passengers
  ADD COLUMN email VARCHAR(150) DEFAULT NULL AFTER phone,
  ADD COLUMN cedula VARCHAR(20) DEFAULT NULL AFTER email,
  ADD COLUMN is_verified TINYINT(1) NOT NULL DEFAULT 0 AFTER total_trips,
  ADD COLUMN verification_status ENUM('unverified','pending','verified','rejected') NOT NULL DEFAULT 'unverified' AFTER is_verified,
  ADD COLUMN emergency_contact VARCHAR(150) DEFAULT NULL AFTER verification_status,
  ADD COLUMN emergency_phone VARCHAR(30) DEFAULT NULL AFTER emergency_contact;
