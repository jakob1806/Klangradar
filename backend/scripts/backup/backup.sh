#!/usr/bin/env bash
# Verschlüsselte Sicherung der Datenbank: backup.sh <zieldatei.gpg>
# Umgebung: BACKUP_DB_URL (Postgres-URL), BACKUP_PASSPHRASE.
# Gibt keine Tabellennamen oder Zeilenzahlen aus: Die Protokolle von GitHub
# Actions sind bei diesem öffentlichen Repo für alle lesbar.
set -euo pipefail
: "${BACKUP_DB_URL:?fehlt}" "${BACKUP_PASSPHRASE:?fehlt}"
target=${1:?Zieldatei fehlt}
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

pg_dump "$BACKUP_DB_URL" --format=custom --no-owner --no-privileges \
  --schema=public --schema=auth --file="$work/db.dump" 2>"$work/err" \
  || { echo "pg_dump fehlgeschlagen (Zugangsdaten, Verbindung oder Version prüfen)" >&2; exit 1; }

# Zeilenzahlen zum Vergleich nach dem Zurückspielen.
psql "$BACKUP_DB_URL" -v ON_ERROR_STOP=1 -qAt -F $'\t' -f "$(dirname "$0")/counts.sql" >"$work/counts.tsv" 2>"$work/err" \
  || { echo "Zeilenzahlen konnten nicht gelesen werden" >&2; exit 1; }

tar -C "$work" -cf - db.dump counts.tsv |
  gpg --batch --yes --quiet --pinentry-mode loopback --passphrase-fd 3 \
    --symmetric --cipher-algo AES256 --output "$target" 3<<<"$BACKUP_PASSPHRASE"
echo "Sicherung erstellt: $(du -h "$target" | cut -f1)"
