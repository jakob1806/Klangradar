#!/usr/bin/env bash
# Spielt eine Sicherung in eine Datenbank zurück, in der die Migrationen
# schon gelaufen sind, und vergleicht danach die Zeilenzahlen.
#   restore.sh <sicherung.gpg>
# Umgebung: RESTORE_DB_URL (Superuser), BACKUP_PASSPHRASE.
# ACHTUNG: leert vorher alle Tabellen in public und auth der ZIEL-Datenbank.
# Andere Ziele als localhost nur mit RESTORE_ALLOW_REMOTE=ja.
set -euo pipefail
: "${RESTORE_DB_URL:?fehlt}" "${BACKUP_PASSPHRASE:?fehlt}"
source_file=${1:?Sicherungsdatei fehlt}
here=$(cd "$(dirname "$0")" && pwd)
if [[ ! "$RESTORE_DB_URL" =~ ^postgres(ql)?://([^@/]*@)?(localhost|127\.0\.0\.1)(:[0-9]+)?/[^?]*$ && "${RESTORE_ALLOW_REMOTE:-}" != "ja" ]]; then
  echo "Abbruch: Ziel ist nicht localhost. Bewusst erlauben mit RESTORE_ALLOW_REMOTE=ja." >&2
  exit 1
fi
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

gpg --batch --quiet --pinentry-mode loopback --passphrase-fd 3 --decrypt "$source_file" 3<<<"$BACKUP_PASSPHRASE" | tar -C "$work" -xf -

psql "$RESTORE_DB_URL" -v ON_ERROR_STOP=1 -q <<'SQL'
do $$
declare t text;
begin
  select string_agg(format('%I.%I', n.nspname, c.relname), ', ') into t
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname in ('public', 'auth') and c.relkind = 'r'
    and c.relname not in ('spatial_ref_sys', 'schema_migrations');
  if t is not null then execute 'truncate ' || t || ' cascade'; end if;
end $$;
SQL

# schema_migrations (auth) und spatial_ref_sys (PostGIS) bringt das Ziel mit.
pg_restore --list "$work/db.dump" | grep -vE ' (schema_migrations|spatial_ref_sys) ' >"$work/list"
status=0
pg_restore --dbname="$RESTORE_DB_URL" --data-only --disable-triggers --no-owner --no-privileges \
  --use-list="$work/list" "$work/db.dump" 2>"$work/restore.err" || status=$?

psql "$RESTORE_DB_URL" -v ON_ERROR_STOP=1 -qAt -F $'\t' -f "$here/counts.sql" >"$work/after.tsv"
# Während der Sicherung laufen Importe weiter: bis 2 % (mind. 20 Zeilen) Abweichung ist normal.
awk -F'\t' '
  NR == FNR { after[$1] = $2; next }
  { total++; diff = $2 - after[$1]; if (diff < 0) diff = -diff
    tolerance = $2 * 0.02; if (tolerance < 20) tolerance = 20
    if (!($1 in after) || diff > tolerance || ($2 > 0 && after[$1] == 0)) bad++ }
  END { printf "%d Tabellen verglichen, %d abweichend\n", total, bad; exit (bad > 0 || total == 0) }
' "$work/after.tsv" "$work/counts.tsv" || { echo "Wiederherstellung unvollständig (pg_restore-Status $status)" >&2; exit 1; }
[ "$status" = 0 ] || { echo "pg_restore meldete Fehler (Status $status)" >&2; exit 1; }
echo "Wiederherstellung erfolgreich geprüft"
