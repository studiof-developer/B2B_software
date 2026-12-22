# Ventas B2B de exportación

App independiente: encuentra importadores, guarda sus compradores y les envía secuencias de correo. Especificación completa en `SPEC.md` (pendiente de copiar a la raíz). Estado: **Fase 9 + pipeline avanzado** (tablero con filtros, valor ponderado, responsables, etiquetas, cierre ganada/perdida con motivo, línea de tiempo y exportación CSV; además de: métricas y embudo con conversión por etapa, envíos por día, respuestas por categoría y rendimiento por secuencia y buzón; además de: pipeline por etapas, cotizaciones, notas y tareas, selector de proveedores de correo con logos; además de: lectura de respuestas por IMAP con clasificación, rebotes y bajas; además de: buzones con calentamiento, inscripción y motor de envío con baja de un clic, además de: base, acceso, configuración, importadores desde aduana, contactos de compradores, plantillas por idioma y primera línea con Claude; la IA se enciende con `ANTHROPIC_API_KEY`).

## Levantar en local

```powershell
Copy-Item .env.example .env   # y completa POSTGRES_PASSWORD y JWT_SECRET (instrucciones dentro)
docker compose up -d --build
```

La interfaz queda en `http://localhost:5173` (o el `FRONTEND_PORT` que pongas en `.env`). La API no se publica: la interfaz la alcanza por el mismo origen en `/api`.

## Crear el primer administrador

Pide usuario, nombre y contraseña por consola (la contraseña no se muestra ni va por argumento):

```powershell
docker compose exec backend node scripts/create-admin.js
```

## Roles

| Rol | Puede |
| --- | --- |
| `admin` | Todo, incluidos usuarios |
| `comercial` | Empresas, contactos, secuencias, bandeja, pipeline y cotizaciones (fases siguientes) |
| `lectura` | Tablero e informes |

Desactivar a un usuario o cambiarle el rol vale en su siguiente petición. Un admin no puede quitarse su propio acceso.

## Pruebas

```powershell
cd backend; npm test      # las pruebas con base de datos se omiten si no hay PGHOST
cd frontend; npm test
```

Para correr también las de base de datos (borran el esquema `public` de esa base: usa una desechable):

```powershell
docker run -d --rm --name b2b-test-pg -e POSTGRES_PASSWORD=test -e POSTGRES_DB=b2b_test -p 54329:5432 postgres:16
$env:PGHOST='localhost'; $env:PGPORT='54329'; $env:PGUSER='postgres'; $env:PGPASSWORD='test'; $env:PGDATABASE='b2b_test'
cd backend; npm test
```

## Migraciones

`backend/migrations/NNN-*.sql`, idempotentes, aplicadas al arrancar y registradas en `schema_migrations`.
