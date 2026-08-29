# Base de datos Vixy (vhixy.site)

Este esquema (`schema.sql`) está diseñado para ejecutarse en la base de datos
MySQL/MariaDB de **https://www.vhixy.site**, compartida entre:

- La app **Vixy Driver** (este repositorio, `vixy-conductor`).
- La app **Vixy Passenger** (repositorio aparte).
- El panel **vixy-admin** (https://github.com/pnakotos/Index-vixy-admin, público).

## Relación verificada con "vixy-admin"

El repositorio `vixy-admin` **sí es accesible** (público) y ya incluye, en
`php-api/api/admin_conductor_realtime.php`, un adaptador de solo lectura que
consulta directamente estas mismas tablas `vixy_*` para mostrarlas en el panel
administrativo (viajes, billetera, emergencias, conductores de la app). Es
decir: **este esquema es la fuente de verdad esperada por vixy-admin para los
datos de la app conductor**; vixy-admin tiene además su propia tabla nativa
`drivers` (sin prefijo) para conductores gestionados directamente desde el
panel, que es un dato *distinto* y no debe confundirse con `vixy_drivers`.

Si ves el error `Table 'TU_BASE.vixy_drivers' doesn't exist` (o similar) desde
phpMyAdmin o desde el panel, significa que este esquema **todavía no se ha
ejecutado** en la base de datos real — no es un conflicto de nombres, solo
falta aplicarlo. Sigue el orden de la sección "Aplicar el esquema".

### Compatibilidad de valores verificada campo por campo

`admin_conductor_realtime.php` traduce algunos valores para mostrarlos en
español en el panel; si esta base guarda otro valor, el panel no los
reconocerá:

- `vixy_emergency_alerts.status` debe guardarse en **inglés**
  (`pending`, `in_progress`, `resolved`, `false_alarm`) — el panel los traduce
  a `pendiente`/`en_proceso`/`resuelto`/`falsa_alarma`. Ya corregido en
  `02_add_realtime_driver_state.sql` y en `emergencies/create.php`.
- `vixy_wallet_transactions.status` y `vixy_trips.status` ya usan valores en
  inglés (`completed`, `pending`, `rejected`, `completed`, `cancelled`, etc.)
  y coinciden con lo que espera el adaptador.



## Aplicar el esquema

Orden **exacto** y obligatorio (usa la MISMA base de datos que ya usa
`vixy-admin` en phpMyAdmin/cPanel, por ejemplo `vhixvfhf_vixy_admin`):

```bash
mysql -h TU_HOST -u TU_USUARIO -p TU_BASE_DE_DATOS < database/schema.sql
mysql -h TU_HOST -u TU_USUARIO -p TU_BASE_DE_DATOS < database/migrations/001_passenger_profile_fields.sql
mysql -h TU_HOST -u TU_USUARIO -p TU_BASE_DE_DATOS < database/migrations/002_passenger_transactions.sql
mysql -h TU_HOST -u TU_USUARIO -p TU_BASE_DE_DATOS < database/migrations/003_driver_vehicle_uniqueness.sql
mysql -h TU_HOST -u TU_USUARIO -p TU_BASE_DE_DATOS < database/02_add_realtime_driver_state.sql
```

Verifica al final que las 7 tablas nuevas existan (si `admin_conductor_realtime.php`
de vixy-admin devuelve `"available": false`, es porque falta alguna de estas):

```sql
SHOW TABLES LIKE 'vixy_%';
-- Debe incluir: vixy_apps, vixy_drivers, vixy_driver_vehicles, vixy_driver_documents,
-- vixy_passengers, vixy_trips, vixy_wallet_transactions, vixy_passenger_transactions,
-- vixy_system_config, vixy_commands_queue, vixy_sync_logs, vixy_driver_locations,
-- vixy_emergency_alerts, vixy_trip_events.
```

Si `vixy_passengers` ya existe, revisa su definición antes de reaplicar
`001_passenger_profile_fields.sql` (evita perder datos si ya se corrió antes).

`002_passenger_transactions.sql` agrega la billetera del pasajero; es segura
de re-ejecutar en instalaciones existentes (usa `CREATE TABLE IF NOT EXISTS`).

`003_driver_vehicle_uniqueness.sql` agrega reglas de unicidad (cédula/placa)
— **requerida** para que el registro de nuevos conductores/pasajeros respete
las reglas de negocio (ver sección siguiente).

`02_add_realtime_driver_state.sql` agrega GPS con historial, autenticación
real por contraseña, emergencias reales y eventos de viaje — **requerida**
para que el login/registro con contraseña, el botón de pánico, el historial
de ubicaciones y la calificación de pasajeros funcionen contra la base real
en vez de estar simulados en el cliente. Es compatible con el orden de
despliegue documentado en `IMPLEMENTACION_CONDUCTOR_ADMIN.md` del repositorio
`vixy-admin` (https://github.com/pnakotos/Index-vixy-admin), que ya asume la
existencia de `vixy_driver_locations`, `vixy_emergency_alerts` y
`vixy_trip_events` en esta
misma base de datos.

## Reglas de unicidad e integridad (conductores/vehículos)

La migración `003_driver_vehicle_uniqueness.sql` agrega, vía índices únicos y
triggers (compatibles con phpMyAdmin en hosting compartido):

- Ninguna cédula puede repetirse entre pasajeros (`vixy_passengers.cedula`) ni
  entre conductores (ya existía en `vixy_drivers.cedula`).
- La placa del vehículo de un conductor NUNCA puede ser igual a su cédula.
- Una placa solo puede pertenecer a un conductor (no se puede compartir un
  mismo vehículo entre dos conductores).
- El servicio `delivery` no es un vehículo aparte: debe reutilizar la misma
  placa del `auto` o la `moto` que el conductor ya tenga registrada.

Si el `ALTER TABLE ... ADD UNIQUE KEY` falla por datos duplicados ya
existentes, usa las consultas de diagnóstico al final de ese archivo para
identificarlos y corregirlos antes de reintentar.

## Tablas principales

| Tabla                     | Propósito                                                        |
|---------------------------|-------------------------------------------------------------------|
| `vixy_drivers`             | Perfil y estado en línea de conductores                          |
| `vixy_driver_vehicles`     | Vehículo por tipo de servicio (moto/taxi/delivery)                |
| `vixy_driver_documents`    | Documentos legales del conductor (licencia, RCV, etc.)            |
| `vixy_passengers`          | Caché de pasajeros sincronizados desde la app pasajero            |
| `vixy_trips`               | Viajes: creados por la app pasajero, tomados por la app conductor |
| `vixy_wallet_transactions` | Recargas, comisiones y ganancias del conductor                    |
| `vixy_system_config`       | Config compartida (tasa BCV, versión de servidor)                 |
| `vixy_commands_queue`      | Cola de comandos entre apps (persistente, reemplaza memoria)      |
| `vixy_sync_logs`           | Auditoría de sincronización entre apps                            |
| `vixy_driver_locations`    | Historial real de posiciones GPS del conductor (auditoría/mapa)   |
| `vixy_emergency_alerts`    | Alertas reales de pánico (robo/accidente/SOS/mecánico)            |
| `vixy_trip_events`         | Eventos auditables de viaje (rechazos, cancelaciones)             |

> **Nota sobre el canal de viajes en tiempo real:** el emparejamiento
> conductor↔pasajero en vivo ocurre exclusivamente sobre esta base MySQL
> (`vixy_trips`) a través de `php-api/api/trips/*.php`. La app conductor
> consulta y actualiza estos viajes mediante
> `src/services/tripSyncService.ts` en este repositorio; no se usa Firebase
> ni ninguna base de datos externa.

