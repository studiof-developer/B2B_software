#!/usr/bin/env bash
# Restaura una copia. BORRA lo que hay hoy en la base: pide escribir RESTAURAR.
# Uso:  ./scripts/restore.sh backups/b2b-20260101-030000.sql.gz
set -euo pipefail
cd "$(dirname "$0")/.."
[ $# -eq 1 ] && [ -f "$1" ] || { echo "Uso: $0 archivo.sql.gz" >&2; exit 1; }
COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.prod.yml}"
env_get() { grep -E "^$1=" .env | head -1 | cut -d= -f2- | tr -d '\r'; }
PGU="$(env_get POSTGRES_USER)"; PGD="$(env_get POSTGRES_DB)"; PGD="${PGD:-b2b}"
gzip -t "$1"
read -r -p "Esto reemplaza TODA la base '$PGD' por la copia $1. Escribe RESTAURAR para seguir: " ok
[ "$ok" = "RESTAURAR" ] || { echo "Cancelado"; exit 1; }
docker compose -f "$COMPOSE_FILE" stop backend
docker compose -f "$COMPOSE_FILE" exec -T postgres psql -U "$PGU" -d "$PGD" -v ON_ERROR_STOP=1 -c 'DROP SCHEMA public CASCADE; CREATE SCHEMA public;'
gzip -dc "$1" | docker compose -f "$COMPOSE_FILE" exec -T postgres psql -U "$PGU" -d "$PGD" -v ON_ERROR_STOP=1 -q
docker compose -f "$COMPOSE_FILE" start backend
echo "Restaurado. Entra y revisa Configuración y Buzones."
