# Vixy Driver: instalacion web, API y Android

Guia de instalacion y verificacion para la aplicacion de conductores y su backend central PHP/MySQL.

## 1. Arquitectura

La arquitectura activa es:

- La app Vixy Driver se distribuye como web Vite y como app Android Capacitor.
- La API PHP publica los endpoints de integracion bajo `/php-api/api/`.
- MySQL/MariaDB es la fuente central de conductores, pasajeros, viajes, pagos, comandos y auditoria.
- El panel administrativo y la app pasajero deben usar la misma API y la misma base de datos central, o un adaptador compatible.
- Firestore ya no es necesario para la app conductor y no forma parte del flujo de produccion.

Flujo de un viaje:

1. La app pasajero crea un viaje con `trips/create.php`.
2. La app conductor consulta viajes ofrecidos con `trips/pending.php`.
3. El conductor reclama uno con `trips/accept.php`.
4. Ambas apps actualizan y consultan el estado con `trips/status.php`.
5. Al completar, el conductor registra la liquidacion con `trips/ledger.php`.

## 2. Requisitos

### Servidor web

- Apache 2.4 con `mod_rewrite` y PHP 8.1 o superior. PHP 8.4 esta validado en desarrollo.
- Extension `pdo_mysql` habilitada.
- HTTPS valido en produccion.
- Acceso para crear una base MySQL/MariaDB y un usuario con permisos sobre esa base.
- El dominio o subdominio debe permitir que `/php-api/` llegue a PHP y no al fallback de la SPA.

### Desarrollo y compilacion

- Node.js compatible con Vite 6.
- npm.
- JDK 21 para las tareas de release Android.
- Android SDK, build-tools y un dispositivo/emulador si se desea instalar la app.
- Git y, opcionalmente, `curl` y el cliente `mysql` para pruebas.

## 3. Obtener el proyecto

```bash
git clone https://github.com/pnakotos/vixy-conductor.git
cd vixy-conductor
npm install
```

No subas credenciales, certificados, keystores ni archivos `.env` al repositorio.

## 4. Crear la base de datos

Crea una base vacia y un usuario dedicado en MySQL/MariaDB. Ejemplo para un servidor administrado:

```sql
CREATE DATABASE vhixy_site CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'vhixy_user'@'localhost' IDENTIFIED BY 'CAMBIA_ESTA_CLAVE';
GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX ON vhixy_site.* TO 'vhixy_user'@'localhost';
FLUSH PRIVILEGES;
```

Antes de ejecutar el esquema en una base compartida con el panel admin, verifica si ya existen tablas Vixy:

```sql
SHOW TABLES LIKE 'vixy_%';
```

Si el panel ya tiene tablas con los mismos nombres, compara primero sus definiciones:

```sql
SHOW CREATE TABLE vixy_drivers;
SHOW CREATE TABLE vixy_passengers;
SHOW CREATE TABLE vixy_trips;
```

No mezcles dos definiciones incompatibles. El esquema de este repositorio esta en [database/schema.sql](database/schema.sql) y crea estas tablas:

- `vixy_apps`
- `vixy_drivers`
- `vixy_driver_vehicles`
- `vixy_driver_documents`
- `vixy_passengers`
- `vixy_trips`
- `vixy_wallet_transactions`
- `vixy_system_config`
- `vixy_commands_queue`
- `vixy_sync_logs`

Aplica el esquema:

```bash
mysql -h DB_HOST -u DB_USER -p DB_NAME < database/schema.sql
```

Verifica las tablas y la configuracion inicial:

```sql
USE vhixy_site;
SHOW TABLES LIKE 'vixy_%';
SELECT * FROM vixy_system_config;
```

## 5. Instalar la API PHP en el servidor web

La estructura publica recomendada es:

```text
DOCUMENT_ROOT/
  index.html                 # frontend, si se publica en el mismo dominio
  assets/
  php-api/
    .htaccess
    .env                     # nunca se sirve al navegador
    api/
    config/
```

Copia la API:

```bash
rsync -av --exclude='.env' php-api/ usuario@servidor:/ruta/publica/php-api/
```

En el servidor:

```bash
cd /ruta/publica/php-api
cp .env.example .env
chmod 640 .env
```

Edita `php-api/.env`:

```dotenv
DB_HOST=127.0.0.1
DB_PORT=3306
DB_NAME=vhixy_site
DB_USER=vhixy_user
DB_PASS=CLAVE_REAL_DE_MYSQL
VIXY_INTERCONNECTION_KEY=GENERA_UNA_CLAVE_COMPARTIDA_LARGA
VIXY_ALLOWED_ORIGINS=https://www.vhixy.site,capacitor://localhost,https://localhost
```

La clave `VIXY_INTERCONNECTION_KEY` debe ser exactamente igual en PHP y en el build frontend. No uses la clave de ejemplo en produccion.

### Apache y fallback de la SPA

El directorio `php-api` debe procesarse antes de cualquier regla que redirija rutas desconocidas a `index.html`. Si el frontend usa una regla global de fallback, excluye `/php-api/`.

El archivo [php-api/.htaccess](php-api/.htaccess) permite resolver `api/health` como `api/health.php`, bloquea los archivos de configuracion y bloquea `.env`. Confirma tambien que Apache permita `.htaccess` con `AllowOverride All`.

Si el hosting usa Nginx, configura una ubicacion PHP equivalente. Como minimo, `/php-api/api/health.php` debe ejecutar PHP y devolver JSON; nunca debe devolver el `index.html` de la SPA.

## 6. Verificar la API web

La primera prueba no necesita credenciales:

```bash
curl -i --max-time 10 https://www.vhixy.site/php-api/api/health.php
```

Respuesta valida:

```json
{"ok":true,"service":"vhixy-central","timestamp":"..."}
```

Tambien puede funcionar el alias si el dominio apunta correctamente al directorio PHP:

```bash
curl -i --max-time 10 https://www.vhixy.site/php-api/api/health
```

Una respuesta `200` con `text/html` o con el contenido de `index.html` **no es una API funcionando**. Significa que el hosting esta aplicando el fallback de la SPA o que `php-api` no fue publicado en el document root correcto.

Prueba que un endpoint protegido no acepte peticiones sin clave:

```bash
curl -i --max-time 10 \
  https://www.vhixy.site/php-api/api/system/config.php
```

La respuesta esperada sin `Authorization` es `401` en una instalacion configurada correctamente.

## 7. Configurar y publicar la web Vite

Copia el ejemplo de variables en desarrollo:

```bash
cp .env.example .env.local
```

Configura como minimo:

```dotenv
VITE_ADMIN_BASE_URL=https://www.vhixy.site
VITE_INTERCONNECTION_KEY=LA_MISMA_CLAVE_CONFIGURADA_EN_PHP
VITE_DEBUG_MODE=false
VITE_APP_NAME=Vixy Driver
VITE_APP_SUBTITLE=Servicios y movilidad en Venezuela
VITE_APP_LOGO_URL=/images/vixy_brand.png
```

No pongas credenciales de MySQL en variables `VITE_*`. Todo lo que empiece por `VITE_` se incluye en el cliente.

Ejecuta una compilacion:

```bash
npm run lint
npm run build
```

Publica el contenido de `dist/` en el document root del frontend:

```bash
rsync -av dist/ usuario@servidor:/ruta/publica/
```

Si frontend y PHP comparten dominio, verifica de nuevo que el fallback de la SPA no capture `/php-api/`.

Para desarrollo local:

```bash
npm run dev
```

La API PHP puede ejecutarse localmente desde su directorio para probar el endpoint de salud:

```bash
cd php-api
php -S 127.0.0.1:8080
```

En otra terminal:

```bash
curl -i http://127.0.0.1:8080/api/health.php
```

Los endpoints que consultan MySQL requieren un `.env` local valido y una base accesible.

## 8. Prueba autenticada de comunicacion

No escribas en produccion durante una prueba inicial. Para probar lectura, prepara la clave en una variable de entorno sin imprimirla:

```bash
export VIXY_TEST_KEY='CLAVE_REAL_SOLO_EN_TU_TERMINAL'
TS_MS=$(date +%s%3N)
TAIL=${VIXY_TEST_KEY: -6}
CHECKSUM=$(printf '%s:%s' "$TS_MS" "$TAIL" | base64 -w0)

curl -i --max-time 10 \
  -H "Authorization: Bearer $VIXY_TEST_KEY" \
  -H "X-Security-Checksum: $CHECKSUM" \
  https://www.vhixy.site/php-api/api/system/config.php
```

La respuesta valida debe ser JSON con `ok: true`. Si devuelve `401`, revisa que la clave coincida y que el reloj del dispositivo/servidor no tenga mas de cinco minutos de diferencia. Si devuelve HTML, corrige el enrutamiento del hosting antes de revisar PHP o MySQL.

El flujo de pruebas funcionales, en un entorno de staging, es:

1. Ejecutar `trips/create.php` desde la app pasajero.
2. Consultar `trips/pending.php` desde el conductor.
3. Aceptar con `trips/accept.php`.
4. Cambiar estados con `trips/status.php`.
5. Completar y registrar la comision con `trips/ledger.php`.
6. Revisar `vixy_trips`, `vixy_wallet_transactions` y `vixy_sync_logs`.

## 9. Endpoints de la integracion

| Metodo | Ruta | Autenticacion | Funcion |
|---|---|---:|---|
| GET | `/php-api/api/health.php` | No | Health check JSON |
| GET | `/php-api/api/system/config.php` | Si | Tasa BCV y version |
| POST | `/php-api/api/drivers/sync.php` | Si | Perfil y estado online |
| POST | `/php-api/api/drivers/verify.php` | Si | Verificacion de documentos |
| POST | `/php-api/api/payments/verify.php` | Si | Comprobante de recarga |
| POST | `/php-api/api/trips/create.php` | Si | Crear viaje desde pasajero |
| GET | `/php-api/api/trips/pending.php` | Si | Ofertas para conductor |
| POST | `/php-api/api/trips/accept.php` | Si | Reclamar viaje con bloqueo |
| GET/POST | `/php-api/api/trips/status.php` | Si | Consultar o cambiar estado |
| POST | `/php-api/api/trips/ledger.php` | Si | Registrar comision |
| GET/POST | `/php-api/api/commands/queue.php` | Si | Cola de comandos |

## 10. Instalar y compilar Android

Desde la raiz del proyecto:

```bash
npm install
npm run build
npx cap sync android
```

Comprueba que Android tenga el permiso de internet en [AndroidManifest.xml](android/app/src/main/AndroidManifest.xml) y que [capacitor.config.json](capacitor.config.json) mantenga HTTPS y `cleartext: false` para produccion.

### APK de debug

Abre el proyecto en Android Studio o usa Gradle:

```bash
cd android
./gradlew assembleDebug
```

El APK se genera normalmente en:

```text
android/app/build/outputs/apk/debug/app-debug.apk
```

### APK release firmado

No guardes el keystore ni `keystore.properties` en Git. Crea un archivo local de propiedades con:

```properties
storeFile=/ruta/segura/vixy-release.jks
storePassword=CLAVE_DEL_KEYSTORE
keyAlias=vixy
keyPassword=CLAVE_DE_LA_LLAVE
```

Indica su ubicacion mediante `VIXY_ANDROID_KEYSTORE_PROPERTIES`:

```bash
export VIXY_ANDROID_KEYSTORE_PROPERTIES=/ruta/segura/keystore.properties
export VIXY_ANDROID_VERSION_NAME=1.0.2
export VIXY_ANDROID_VERSION_CODE=3
npm run android:release:apk
```

El APK release queda en:

```text
android/app/build/outputs/apk/release/app-release.apk
```

### Bundle para Google Play

```bash
export VIXY_ANDROID_KEYSTORE_PROPERTIES=/ruta/segura/keystore.properties
npm run android:release:aab
```

El AAB queda en:

```text
android/app/build/outputs/bundle/release/app-release.aab
```

Antes de instalar un release verifica que `VITE_ADMIN_BASE_URL` use HTTPS, que la API responda JSON y que la clave de interconexion del build coincida con la del servidor.

## 11. Checklist de aceptacion

### Web y API

- [ ] DNS apunta al servidor correcto.
- [ ] HTTPS valido y renovacion configurada.
- [ ] PHP y `pdo_mysql` habilitados.
- [ ] Base creada y `database/schema.sql` aplicado despues de comparar tablas existentes.
- [ ] `php-api/.env` creado fuera de Git y con credenciales reales.
- [ ] `VIXY_INTERCONNECTION_KEY` coincide entre PHP, conductor y pasajero.
- [ ] `VIXY_ALLOWED_ORIGINS` contiene los origenes reales.
- [ ] `/php-api/api/health.php` devuelve JSON, no HTML.
- [ ] Un endpoint protegido sin clave devuelve `401`.
- [ ] `npm run lint` y `npm run build` pasan.
- [ ] El fallback de la SPA excluye `/php-api/`.

### Android

- [ ] `npm run build` y `npx cap sync android` ejecutados despues de cada cambio web.
- [ ] Permiso `INTERNET` presente.
- [ ] El dispositivo puede resolver el dominio por HTTPS.
- [ ] El APK de prueba recibe una oferta creada por la app pasajero.
- [ ] Aceptar viaje actualiza `vixy_trips.driver_id` y el estado.
- [ ] Completar viaje actualiza `completed_at` y registra la comision.
- [ ] Cancelar viaje persiste el motivo.
- [ ] Release firmado con keystore fuera del repositorio.

## 12. Problemas frecuentes

### La app dice que el servidor esta caido

1. Ejecuta `curl -i https://DOMINIO/php-api/api/health.php`.
2. Si aparece HTML, corrige el document root o el fallback de la SPA.
3. Si aparece JSON `ok: true`, revisa CORS, HTTPS y `VITE_ADMIN_BASE_URL`.

### Respuesta 401

- Comprueba que `VITE_INTERCONNECTION_KEY` y `VIXY_INTERCONNECTION_KEY` sean identicas.
- Comprueba la hora del equipo Android y del servidor.
- No reutilices un checksum generado hace mas de cinco minutos.

### Respuesta 500 de base de datos

- Revisa `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER` y `DB_PASS`.
- Comprueba que el usuario pueda conectarse desde el host PHP.
- Confirma que todas las tablas `vixy_` existan.
- Revisa los logs PHP del hosting; la API no muestra la contraseña ni el detalle interno al cliente.

### No aparecen viajes

- Comprueba que la app pasajero haya creado una fila con `status='offered'`.
- Confirma que `service_type` y `pickup_city_area` coincidan con los filtros del conductor.
- Verifica que `driver_id` sea `NULL`.
- Revisa `vixy_sync_logs` y la respuesta JSON de `pending.php`.

### Android no conecta

- No uses `http://` en produccion: `cleartext` esta deshabilitado.
- Revisa el certificado TLS del dominio.
- Vuelve a ejecutar `npm run build` y `npx cap sync android`.
- Instala el APK nuevo; cambiar el `.env` no modifica una app ya compilada.

## 13. Estado de verificacion de este repositorio

Verificado en el entorno de desarrollo:

- PHP 8.4.15 disponible.
- Los 16 archivos PHP pasan `php -l`.
- `npm run lint` pasa.
- `npm run build` pasa.
- `npx cap sync android` pasa.

En la ultima prueba contra `https://www.vhixy.site`, `/php-api/api/health.php` devolvio el HTML de la SPA en lugar del JSON de PHP. La instalacion no debe considerarse lista hasta corregir ese enrutamiento en el hosting y repetir las pruebas de comunicacion.

## 14. Publicacion desde cPanel

Los paquetes preparados para una subida manual son:

```text
/workspaces/vixy-web-api-20260815.zip
/workspaces/vixy-database-20260815.zip
/workspaces/vixy-pasajero-web-20260815.zip
```

En cPanel File Manager, abre el document root del dominio principal, normalmente
`public_html`, sube `vixy-web-api-20260815.zip`, extráelo y mueve el contenido de
`web-root/` directamente a `public_html/`. No dejes una carpeta `web-root`
intermedia.

La estructura final debe ser:

```text
public_html/
  index.html
  .htaccess
  assets/
  php-api/
    .htaccess
    .env
    api/
    config/
```

En `public_html/php-api/`, copia `.env.example` como `.env` y completa las
credenciales reales. El archivo `.env` no se incluye en los paquetes y debe
crearse directamente en el servidor.

Importa `vixy-database-20260815.zip` en tu equipo, abre los SQL desde
phpMyAdmin y ejecuta primero `database/schema.sql`. Si la base ya existía,
revisa las tablas antes de ejecutar las migraciones `001` y `002`.

Para publicar la web pasajero, crea un subdominio, por ejemplo
`pasajero.vhixy.site`, con document root separado, como
`public_html/pasajero`. Sube `vixy-pasajero-web-20260815.zip` y extráelo
directamente en esa carpeta. Esta web no necesita una copia de PHP: consume la
API central en `https://www.vhixy.site/php-api/`.

Después de publicar, verifica en este orden:

```bash
curl -i https://www.vhixy.site/php-api/api/health.php
curl -i https://www.vhixy.site/php-api/api/system/config.php
```

La primera petición debe devolver `200` y JSON con `ok: true`; la segunda, sin
`Authorization`, debe devolver `401`. Si cualquiera devuelve HTML, el fallback
de la SPA sigue capturando la ruta o PHP no está habilitado en ese document root.
