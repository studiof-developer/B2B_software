# Ventas B2B de exportación

App independiente: encuentra importadores, guarda sus compradores y les envía secuencias de correo. Especificación completa en `SPEC.md` (pendiente de copiar a la raíz). Estado: **Fase 10** (endurecimiento y despliegue: producción con TLS automático, copias, validación de entorno; además de: tablero con filtros, valor ponderado, responsables, etiquetas, cierre ganada/perdida con motivo, línea de tiempo y exportación CSV; además de: métricas y embudo con conversión por etapa, envíos por día, respuestas por categoría y rendimiento por secuencia y buzón; además de: pipeline por etapas, cotizaciones, notas y tareas, selector de proveedores de correo con logos; además de: lectura de respuestas por IMAP con clasificación, rebotes y bajas; además de: buzones con calentamiento, inscripción y motor de envío con baja de un clic, además de: base, acceso, configuración, importadores desde aduana, contactos de compradores, plantillas por idioma y primera línea con Claude; la IA se enciende con `ANTHROPIC_API_KEY`).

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

## Desplegar en producción

Un servidor Linux con Docker, un dominio que apunte a él y los puertos 80 y 443 abiertos.

1. Copia `.env.example` a `.env` y completa: `POSTGRES_PASSWORD`, `JWT_SECRET`, `MAIL_ENC_KEY`, `DOMAIN` (sin `https://`) y, si quieres IA, `ANTHROPIC_API_KEY`. El comando para generar cada clave está en el propio archivo.
2. `docker compose -f docker-compose.prod.yml up -d --build`
3. Crea el primer administrador: `docker compose -f docker-compose.prod.yml exec backend node scripts/create-admin.js`
4. Entra en `https://TU_DOMINIO`, completa **Configuración**, agrega buzones y, solo al final, enciende el envío.

Solo Caddy (80/443) queda expuesto, con certificado automático. La base de datos, el backend y la interfaz están en la red interna. Si el entorno es inseguro (claves de ejemplo, `PUBLIC_BASE_URL` sin https, `MAIL_ENC_KEY` mal formada), el backend **se niega a arrancar** y dice por qué.

### Copias de seguridad

```
./scripts/backup.sh                       # copia comprimida en ./backups (conserva las últimas 14)
./scripts/restore.sh backups/ARCHIVO.gz   # pide escribir RESTAURAR; reemplaza toda la base
```

Prográmala a diario con cron (la línea está en el encabezado de `backup.sh`). La copia lleva datos personales y las contraseñas de los buzones **cifradas**: guárdala fuera del servidor y cifrada, y guarda `MAIL_ENC_KEY` en otro lugar; sin esa clave esas contraseñas no se recuperan. Probar la restauración de vez en cuando es parte de la copia.

### Si algo falla

| Síntoma | Qué hacer |
| --- | --- |
| El backend no arranca | `docker compose -f docker-compose.prod.yml logs backend`: las líneas `error de entorno:` dicen qué variable corregir. |
| Un buzón se apagó solo | Tuvo 3 fallos seguidos. En **Buzones** mira el último error, usa "Probar conexión" y vuelve a activarlo. |
| No se leen respuestas | Revisa que el buzón tenga IMAP, que el envío esté encendido y el error de lectura en **Buzones**. |
| Perdí `MAIL_ENC_KEY` | Genera otra y vuelve a escribir la contraseña de cada buzón. |
| Un comprador pide borrar sus datos | Ficha del contacto: exportar y eliminar (queda en la auditoría). |

### Seguridad: qué ya está y qué falta

Ya está: contraseñas con bcrypt, sesión en cookie httpOnly/secure/strict, límite de intentos de acceso, límite general por IP, cabeceras de seguridad (CSP, HSTS, anti-iframe), contenedor del backend sin root, registro de accesos sin parámetros ni secretos, cierre ordenado, copias verificadas y control de roles en cada ruta.

Pendiente o a vigilar:

- **Límites en memoria** (acceso, bajas, general): se reinician al desplegar y no se comparten entre instancias. Con una sola instancia basta; con varias, pasarlos a Postgres o Redis.
- **Un solo proceso hace los envíos y la lectura.** No levantar dos copias del backend.
- **`npm audit` del frontend** marca la herramienta de desarrollo (Vite/esbuild). No viaja a producción (la imagen final solo lleva archivos estáticos); actualizar Vite es una tarea aparte.
- **Sin doble factor** en el acceso de usuarios.
- **Tipografía Inter** se carga desde Google Fonts: el navegador del usuario contacta a Google. Para evitarlo, alojarla en `frontend/public`.
