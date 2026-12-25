# Betrieb: Überwachung, Backup, Rollback

Stand: 25.12.2026

## Was überwacht wird

| Was | Wie | Meldung |
|---|---|---|
| Webseite und Datenbank erreichbar | `uptime.yml`, alle 2 Stunden | Mail von GitHub |
| Fehler auf Webseite und Portal | `admin/src/instrumentation.ts` → `system_logs` (`web_error`) | Mail an die Redaktion, höchstens eine pro Stunde |
| Abstürze und Hänger der iOS-App | MetricKit → `app_diagnostics` | tägliche Berichtsmail |
| Importe und Datenqualität | `/source-health`, `/data-quality` | tägliche Berichtsmail |
| Lücken in npm-Paketen | `dependency-audit.yml`, wöchentlich; Dependabot | Mail von GitHub, Update-PRs |

Die Mails von GitHub gehen an die Person, die den Zeitplan der Datei zuletzt geändert hat.

## Liess (privat)

`/liess` ist nur mit Passwort erreichbar. Es steht in Vercel als `LIESS_PASSWORT` (mindestens 12 Zeichen, Production). Fehlt es, bleibt der Bereich für alle gesperrt. Ein neues Passwort meldet alle Geräte ab; nach jeder Änderung neu deployen.

## Wenn das Repo privat ist

- **Deploys:** Auf GitHub Free und Pro entfällt die Freigabe über das Environment `production`. Migrationen und Edge Functions starten deshalb nur noch von Hand: Actions → Workflow wählen → Run workflow.
- **Secrets:** Auf GitHub Free sind Environment-Secrets nicht verfügbar. Liegen `SUPABASE_ACCESS_TOKEN` und `SUPABASE_DB_PASSWORD` nur im Environment, müssen sie zusätzlich als Repository-Secrets angelegt werden.
- **Kosten:** Actions-Läufe verbrauchen das monatliche Kontingent, macOS-Läufe etwa das Zehnfache von Linux.
- **CodeQL:** wird übersprungen, Code Scanning ist für private Repos kostenpflichtig.

## Tägliche Jobs einschalten (offen, Stand 25.12.2026)

`/api/cron/daily` und `/api/cron/newsletter` antworten in Produktion mit „CRON_SECRET fehlt“. Damit laufen weder die tägliche Berichtsmail noch Erinnerungen, Promotion-Abläufe und Newsletter.

Vercel → Projekt → Settings → Environment Variables → `CRON_SECRET` für Production anlegen (Wert: `openssl rand -hex 32`), danach neu deployen. **Vorher bedenken:** Ab dann gehen auch die aufgelaufenen E-Mails an Nutzer und Veranstalter raus.

## Backup einrichten (einmalig, noch offen)

Ohne diese Schritte gibt es **kein** Backup durch `backup.yml`; der Lauf zeigt dann nur eine Warnung.

1. Cloudflare → R2 → **privaten** Bucket anlegen (z. B. `klangradar-backup`), Lebenszyklusregel: nach 60 Tagen löschen. API-Token nur für diesen Bucket erstellen.
2. Supabase → Connect → **Session pooler** → Verbindungs-URL mit Datenbank-Passwort kopieren.
3. GitHub → Settings → Secrets and variables → Actions → Repository secrets:

| Secret | Inhalt |
|---|---|
| `BACKUP_DB_URL` | URL aus Schritt 2 |
| `BACKUP_PASSPHRASE` | langes Zufallspasswort, **zusätzlich im Passwortmanager** – ohne es ist das Backup wertlos |
| `BACKUP_S3_ENDPOINT` | `https://<Account-ID>.r2.cloudflarestorage.com` |
| `BACKUP_S3_BUCKET` | Name des Buckets |
| `BACKUP_S3_KEY_ID`, `BACKUP_S3_SECRET` | Zugangsdaten des Tokens |

4. Actions → „Datenbank-Backup“ → Run workflow. Der Lauf muss mit „Wiederherstellung erfolgreich geprüft“ enden.

Gesichert werden die Schemas `public` und `auth`. **Nicht** enthalten sind Bilder im Storage, Vault-Secrets und Secrets der Edge Functions. Das Backup enthält personenbezogene Daten: Aufbewahrung und Speicheranbieter gehören in die Datenschutzunterlagen.

## Wiederherstellen

1. Neues Supabase-Projekt anlegen, `supabase link`, dann `supabase db push` (alle Migrationen). Cron-Jobs bis zum Ende anhalten.
2. Letzte Datei aus dem Bucket laden.
3. `RESTORE_DB_URL=… BACKUP_PASSPHRASE=… RESTORE_ALLOW_REMOTE=ja backend/scripts/backup/restore.sh <datei>`

   **Achtung:** Das leert zuerst alle Tabellen der Zieldatenbank. Der Benutzer braucht Rechte zum Abschalten von Triggern; fehlen sie, über den Supabase-Support zurückspielen lassen.
4. Vault- und Function-Secrets neu setzen, danach URL und Schlüssel in Vercel und den Apps umstellen.

## Rollback nach einem schlechten Deploy

| Was | Zurück |
|---|---|
| Webseite, Dashboard | Vercel → Deployments → letzten guten Stand → **Instant Rollback**. Danach den Commit per PR zurücknehmen, sonst kommt der Fehler mit dem nächsten Merge wieder. |
| Edge Functions | PR mit `git revert` mergen und den Deploy freigeben. |
| Migration | Nie löschen oder umschreiben. Neue Migration schreiben, die die Änderung zurücknimmt. Bei Datenverlust: Backup. |
| iOS-App | Kein Rollback möglich. In App Store Connect die gestaffelte Freigabe anhalten und eine korrigierte Version einreichen. |

Migrationen so bauen, dass die alte App-Version weiterläuft: erst Neues ergänzen, Altes frühestens entfernen, wenn niemand es mehr nutzt.

## Rate-Limits

`consume_rate_limit` (Migration 190) zählt pro Person bzw. gehashter IP: Klangradar KI 20 Fragen in 5 Minuten und 200 am Tag, Wallet-Karten 40 pro Stunde. Fällt der Zähler aus, bleiben die Funktionen erreichbar.

## Staging

Ein eigenes Staging-Projekt gibt es nicht. Ersatz: Migrationen laufen in der CI gegen eine frische Datenbank, die Webseite bekommt pro PR eine Vercel-Vorschau, Produktions-Deploys brauchen eine Freigabe. Die Vorschau nutzt je nach Vercel-Einstellung die echte Datenbank, dort also nichts löschen.

## Offen, nur in den jeweiligen Konten möglich

- Ausgabenlimits und Warnungen: Supabase, Vercel, Browserless, Google (Gemini), Cloudflare
- DMARC von `p=none` auf `p=quarantine` stellen, sobald Berichte (`rua=`) einige Wochen unauffällig sind
- Passwort-Reset und E-Mail-Bestätigung mit einem echten Konto auf dem iPhone durchspielen
- App mit langsamem Netz testen (iPhone → Entwickler → Network Link Conditioner)
