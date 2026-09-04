# Vixy Driver: Despliegue Seguro en Namecheap

Este API usa las tablas existentes del administrador: `drivers`,
`driver_services`, `driver_location_history`, `driver_wallet_transactions` y
`driver_activity_logs`. No usa ni crea tablas `vixy_*`.

## 1. Copia de seguridad

En phpMyAdmin, selecciona la base de datos de Vixy y usa **Exportar > Rápido >
SQL**. Guarda el archivo antes de ejecutar cambios. El archivo SQL completo
recibido contiene `DROP TABLE`; no lo ejecutes sobre una base con datos.

## 2. Migración no destructiva

1. En phpMyAdmin, selecciona la base de datos de Vixy.
2. Abre **Importar**.
3. Selecciona `php-api/database-driver-app-migration.sql`.
4. Ejecuta la importación una sola vez.

La migración agrega un índice único para `drivers.doc_cedula_number`, un índice
para consultas de ubicación y la tabla `api_rate_limits` para limitar ataques
de fuerza bruta. No contiene `DROP`, `DELETE` ni recrea tablas.

## 3. Archivos PHP

phpMyAdmin administra MySQL; los archivos PHP se suben por **cPanel > File
Manager** o SFTP, no se importan en phpMyAdmin.

1. Abre `public_html` en File Manager.
2. Crea la carpeta `php-api` si no existe.
3. Sube el contenido de esta carpeta `php-api/` a `public_html/php-api/`.
4. Verifica que `public_html/php-api/.htaccess` también se haya copiado.
5. Copia `php-api/.env.example` como `public_html/php-api/.env`.

No subas el archivo `.env` al repositorio ni lo envíes por chat.

## 4. Configuración .env

Completa estas variables con los valores creados en cPanel > MySQL Databases:

```dotenv
DB_HOST=localhost
DB_PORT=3306
DB_NAME=usuario_vixy
DB_USER=usuario_api_vixy
DB_PASS=una-clave-larga-y-unica
VIXY_ALLOWED_ORIGINS=https://www.vhixy.site,capacitor://localhost,https://localhost
```

La app usa tokens individuales generados por `register.php` y `login.php`.
No declares una clave en `VITE_INTERCONNECTION_KEY`: cualquier valor `VITE_*`
queda legible dentro de la APK.

## 5. Permisos mínimos de MySQL

Al usuario `DB_USER` del API asígnale solo permisos de datos sobre la base de
Vixy: `SELECT`, `INSERT`, `UPDATE` y, si el flujo de viajes lo necesita,
`DELETE`. No concedas `GRANT OPTION`, `FILE`, `SUPER`, `PROCESS`, `CREATE USER`
ni acceso a otras bases. En hosting compartido estos permisos se administran en
cPanel > MySQL Databases.

## 6. Prueba de disponibilidad

Después de subir archivos, abre:

`https://www.vhixy.site/php-api/api/health.php`

Debe responder JSON con `"ok":true`. Si devuelve el HTML del administrador,
los archivos no están en `public_html/php-api/` o una regla de reescritura del
sitio los redirige.

## 7. Verificación de registro y GPS

1. Instala la APK actual y registra un conductor.
2. En el panel, cambia `drivers.status` a `activo` tras revisar el registro.
3. Inicia sesión en la APK, concede ubicación precisa y pulsa `CONECTAR`.
4. En phpMyAdmin ejecuta:

```sql
SELECT id, name, status, is_online, lat, lng, last_active
FROM drivers
ORDER BY updated_at DESC;

SELECT driver_id, lat, lng, is_online, recorded_at
FROM driver_location_history
ORDER BY recorded_at DESC
LIMIT 20;
```

El mapa del administrador debe leer `drivers.lat`, `drivers.lng` e
`drivers.is_online`; el historial queda en `driver_location_history`.

## Controles Aplicados

- PDO con consultas preparadas y `ATTR_EMULATE_PREPARES=false` evita inyección
  SQL.
- Contraseñas almacenadas con `password_hash()` y verificadas con
  `password_verify()`.
- Tokens de 48 bytes aleatorios, rotados en cada inicio de sesión.
- Cada actualización protege el registro con el token del conductor; la APK no
  puede elegir otro `drivers.id`, aprobar cuentas ni cambiar balances.
- CORS limitado a orígenes definidos, HTTPS obligatorio desde Capacitor y sin
  contenido mixto.
- Validación estricta de coordenadas, importes, métodos y tamaños de entrada.
- Registro: 5 intentos por IP/hora; login: 10 intentos por IP/15 minutos.
- Recargas se guardan como `pending`; solo el panel administrativo debe
  acreditarlas al saldo tras conciliación.