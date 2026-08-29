-- ============================================================================
-- Migración 003 — Reglas de unicidad para conductores y vehículos
-- ============================================================================
-- Objetivo (requisitos del negocio):
--   1) Ningún dato de cédula puede repetirse entre conductores, ni entre
--      pasajeros (ya existía UNIQUE en vixy_drivers.cedula; se agrega el
--      equivalente en vixy_passengers.cedula).
--   2) Para un conductor, el número de placa de vehículo NUNCA puede ser
--      igual a su número de cédula.
--   3) Una placa de vehículo solo puede pertenecer a UN conductor (no se
--      permite que dos conductores compartan el mismo vehículo/placa).
--   4) Un conductor solo puede tener, como máximo, UN vehículo tipo "auto"
--      (taxi) y UN vehículo tipo "moto"; el servicio "delivery" NO es un
--      vehículo aparte: debe reutilizar la placa del auto o de la moto que
--      el conductor ya tiene registrado (restrictivo, sin vehículos extra).
--
-- Ejecuta este script en phpMyAdmin DESPUÉS de `schema.sql` (o de
-- `001_passenger_profile_fields.sql` / `002_passenger_transactions.sql` si ya
-- los aplicaste). Si tu base de datos ya tiene filas con cédulas o placas
-- duplicadas, este script fallará al crear los índices/único: primero limpia
-- los duplicados (ver consultas SELECT de diagnóstico al final del archivo).
-- ============================================================================

SET NAMES utf8mb4;

-- ----------------------------------------------------------------------------
-- 1) Cédula única entre pasajeros (ya existe UNIQUE en vixy_drivers.cedula)
-- ----------------------------------------------------------------------------
ALTER TABLE vixy_passengers
  ADD UNIQUE KEY uq_vixy_passengers_cedula (cedula);

-- ----------------------------------------------------------------------------
-- 2) Placa única a nivel de conductor (encabezado del perfil / tarjeta)
-- ----------------------------------------------------------------------------
ALTER TABLE vixy_drivers
  ADD UNIQUE KEY uq_vixy_drivers_plate (plate_number);

-- ----------------------------------------------------------------------------
-- 3) Placa ≠ Cédula, validado con triggers (portable en hosting compartido,
--    sin depender de CHECK CONSTRAINT que no todos los MySQL/MariaDB antiguos
--    soportan de forma consistente).
-- ----------------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_vixy_drivers_plate_ne_cedula_ins;
DROP TRIGGER IF EXISTS trg_vixy_drivers_plate_ne_cedula_upd;

DELIMITER $$

CREATE TRIGGER trg_vixy_drivers_plate_ne_cedula_ins
BEFORE INSERT ON vixy_drivers
FOR EACH ROW
BEGIN
  IF NEW.plate_number IS NOT NULL AND NEW.plate_number = NEW.cedula THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'La placa del vehiculo no puede ser igual a la cedula del conductor';
  END IF;
END$$

CREATE TRIGGER trg_vixy_drivers_plate_ne_cedula_upd
BEFORE UPDATE ON vixy_drivers
FOR EACH ROW
BEGIN
  IF NEW.plate_number IS NOT NULL AND NEW.plate_number = NEW.cedula THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'La placa del vehiculo no puede ser igual a la cedula del conductor';
  END IF;
END$$

DELIMITER ;

-- ----------------------------------------------------------------------------
-- 4) Una placa solo puede pertenecer a un conductor + un vehiculo por
--    categoria fisica (moto/auto), y "delivery" debe reutilizar esa placa.
-- ----------------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_vixy_driver_vehicles_restrict_ins;
DROP TRIGGER IF EXISTS trg_vixy_driver_vehicles_restrict_upd;

DELIMITER $$

CREATE TRIGGER trg_vixy_driver_vehicles_restrict_ins
BEFORE INSERT ON vixy_driver_vehicles
FOR EACH ROW
BEGIN
  DECLARE v_other_driver BIGINT UNSIGNED;
  DECLARE v_own_plate VARCHAR(20);

  IF NEW.plate_number IS NOT NULL THEN
    -- La misma placa no puede estar registrada por OTRO conductor.
    SELECT driver_id INTO v_other_driver
      FROM vixy_driver_vehicles
     WHERE plate_number = NEW.plate_number
       AND driver_id <> NEW.driver_id
     LIMIT 1;

    IF v_other_driver IS NOT NULL THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'Esa placa ya esta registrada por otro conductor';
    END IF;

    -- "delivery" no es un vehiculo aparte: debe usar la misma placa que el
    -- auto o la moto que el conductor ya tenga registrada.
    IF NEW.service_type = 'delivery' THEN
      SELECT plate_number INTO v_own_plate
        FROM vixy_driver_vehicles
       WHERE driver_id = NEW.driver_id
         AND service_type IN ('taxi', 'moto')
         AND plate_number IS NOT NULL
       LIMIT 1;

      IF v_own_plate IS NOT NULL AND v_own_plate <> NEW.plate_number THEN
        SIGNAL SQLSTATE '45000'
          SET MESSAGE_TEXT = 'El servicio delivery debe usar la misma placa del auto o moto ya registrado';
      END IF;
    END IF;
  END IF;
END$$

CREATE TRIGGER trg_vixy_driver_vehicles_restrict_upd
BEFORE UPDATE ON vixy_driver_vehicles
FOR EACH ROW
BEGIN
  DECLARE v_other_driver BIGINT UNSIGNED;
  DECLARE v_own_plate VARCHAR(20);

  IF NEW.plate_number IS NOT NULL THEN
    SELECT driver_id INTO v_other_driver
      FROM vixy_driver_vehicles
     WHERE plate_number = NEW.plate_number
       AND driver_id <> NEW.driver_id
       AND id <> NEW.id
     LIMIT 1;

    IF v_other_driver IS NOT NULL THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'Esa placa ya esta registrada por otro conductor';
    END IF;

    IF NEW.service_type = 'delivery' THEN
      SELECT plate_number INTO v_own_plate
        FROM vixy_driver_vehicles
       WHERE driver_id = NEW.driver_id
         AND service_type IN ('taxi', 'moto')
         AND plate_number IS NOT NULL
       LIMIT 1;

      IF v_own_plate IS NOT NULL AND v_own_plate <> NEW.plate_number THEN
        SIGNAL SQLSTATE '45000'
          SET MESSAGE_TEXT = 'El servicio delivery debe usar la misma placa del auto o moto ya registrado';
      END IF;
    END IF;
  END IF;
END$$

DELIMITER ;

-- ----------------------------------------------------------------------------
-- Diagnóstico: ejecuta esto ANTES si el ALTER TABLE de arriba falla por datos
-- duplicados ya existentes, y corrige manualmente antes de reintentar.
-- ----------------------------------------------------------------------------
-- SELECT cedula, COUNT(*) FROM vixy_passengers WHERE cedula IS NOT NULL GROUP BY cedula HAVING COUNT(*) > 1;
-- SELECT plate_number, COUNT(*) FROM vixy_drivers WHERE plate_number IS NOT NULL GROUP BY plate_number HAVING COUNT(*) > 1;
