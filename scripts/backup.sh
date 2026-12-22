#!/usr/bin/env bash
# Copia de la base de datos: pg_dump comprimido en ./backups, conserva las últimas KEEP (14 por defecto).
# Uso:  ./scripts/backup.sh        (producción)      COMPOSE_FILE=docker-compose.yml ./scripts/backup.sh   (desarrollo)
# Programarlo a diario con cron:  0 3 * * * cd /ruta/B2B_Bagneres && ./scripts/backup.sh >> backups/backup.log 2>&1
# La copia contiene datos personales y contraseñas de buzones CIFRADAS: guárdala fuera del servidor y cifrada,
# y guarda MAIL_ENC_KEY aparte (sin esa clave, las contraseñas de los buzones de la copia no se pueden descifrar).
set -euo pipefail
cd "$(dirname "$0")/.."
COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.prod.yml}"; KEEP="${KEEP:-14}"
env_get() { grep -E "^$1=" .env | head -1 | cut -d= -f2- | tr -d '\r'; }
PGU="$(env_get POSTGRES_USER)"; PGD="$(env_get POSTGRES_DB)"; PGD="${PGD:-b2b}"
mkdir -p backups; umask 077
OUT="backups/b2b-$(date +%Y%m%d-%H%M%S).sql.gz"
docker compose -f "$COMPOSE_FILE" exec -T postgres pg_dump -U "$PGU" -d "$PGD" --no-owner | gzip > "$OUT"
# Una copia vacía o corrupta no cuenta: se comprueba antes de borrar las viejas.
gzip -t "$OUT" && [ "$(gzip -dc "$OUT" | wc -c)" -gt 1000 ] || { rm -f "$OUT"; echo "ERROR: la copia salió vacía o dañada" >&2; exit 1; }
ls -1t backups/b2b-*.sql.gz | tail -n +"$((KEEP + 1))" | xargs -r rm --
echo "OK $OUT ($(du -h "$OUT" | cut -f1))"
