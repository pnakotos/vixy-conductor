-- =====================================================================
-- VIXY - MIGRACIÓN 16: ESTRUCTURA DE CARPETAS PARA DOCUMENTOS
-- =====================================================================
-- Objetivo: Sacar las URLs de imágenes de la tabla drivers y usar
-- carpetas en el servidor web (evita lentitud en consultas).
--
-- NUEVA ESTRUCTURA EN SERVIDOR:
--   public_html/uploads/drivers/{driver_id}/cedula.jpg
--   public_html/uploads/drivers/{driver_id}/licencia.jpg
--   public_html/uploads/drivers/{driver_id}/rcv.jpg
--   public_html/uploads/drivers/{driver_id}/foto_vehiculo.jpg
--
-- SQL solo guarda: doc_folder_path = "uploads/drivers/{driver_id}/"
-- =====================================================================

SET NAMES utf8mb4;

-- Agregar campo para la carpeta de documentos (si no existe)
ALTER TABLE `drivers` 
ADD COLUMN IF NOT EXISTS `doc_folder_path` VARCHAR(255) DEFAULT NULL 
COMMENT 'Ruta relativa: uploads/drivers/{driver_id}/' AFTER `doc_foto_vehiculo_url`;

-- Poblar la ruta para conductores existentes
UPDATE `drivers` 
SET `doc_folder_path` = CONCAT('uploads/drivers/', id, '/') 
WHERE doc_folder_path IS NULL;

-- Índice para búsqueda rápida por carpeta
ALTER TABLE `drivers` 
ADD INDEX IF NOT EXISTS `idx_drivers_folder` (`doc_folder_path`);

-- =====================================================================
-- CREAR CARPETAS EN EL SERVIDOR (ejecutar vía SSH o cPanel File Manager):
-- =====================================================================
-- mkdir -p public_html/uploads/drivers
-- chmod 755 public_html/uploads
-- chmod 755 public_html/uploads/drivers
--
-- Para cada conductor existente (reemplaza {id} con el ID real):
-- mkdir -p public_html/uploads/drivers/{id}
-- chmod 755 public_html/uploads/drivers/{id}
--
-- O usar el script PHP incluido: php-api/api/drivers/create_folders.php
-- =====================================================================
