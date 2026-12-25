# Klangradar

Klassische Konzerte, Oper, Chor- und Kirchenmusik in München, Berlin, Hamburg, Wien und Frankfurt: als iPhone-App, mit Redaktions-Dashboard und Veranstalterportal auf [klangradar.com](https://klangradar.com).

## Projektstruktur
```
ios-native/      iOS-App (SwiftUI), die Haupt-App
app/             Flutter-App
android-native/  Android-App (Kotlin)
admin/           Webseite, Redaktions-Dashboard und Veranstalterportal (Next.js auf Vercel)
backend/         Supabase: Migrationen, Edge Functions, Skripte
infra/           Cloudflare-Worker als Bild-Cache
docs/            Konzepte, Rechtliches, Betrieb
```

Mehrere KI-Agenten arbeiten parallel an diesem Repo: Vor jeder Änderung [AGENTS.md](AGENTS.md) lesen und dort eintragen.

## Wie die Daten in die App kommen
1. `pg_cron` startet `run-all-sources`, das jede fällige Quelle als eigenen `ingest-source`-Aufruf anstößt.
2. `hydrate-*` liest Details einzelner Häuser nach, `enrich-*` ergänzt Personen, Werke, Bilder und Preise.
3. Unsichere Treffer landen in der Redaktion (`/eingang`, `/review-queue`).
4. Die Apps lesen direkt aus Supabase; Row Level Security regelt, wer was sieht.

## Planungsdokumente
1. [Software-Architektur](docs/01-architecture.md)
2. [Datenbankschema](docs/02-database-schema.md)
3. [API-Konzept](docs/03-api-concept.md)
4. [Designsystem](docs/04-design-system.md)
5. [Navigationsstruktur](docs/05-navigation-structure.md)
6. [MVP-Plan](docs/06-mvp-plan.md)
7. [Roadmap](docs/07-roadmap.md)
8. [Sicherheitsstatus](docs/11-security-status.md) und [Rechtliches](docs/10-legal-status.md)
9. [Betrieb: Überwachung, Backup, Rollback](docs/19-betrieb.md)

## Lokal starten

**Flutter-App**
```
cd app
cp .env.example .env   # mit echten Supabase-Keys füllen
flutter pub get
flutter run
```

**Admin-Dashboard**
```
cd admin
cp .env.local.example .env.local   # mit echten Supabase-Keys füllen
npm install
npm run dev
```

**Backend (Supabase, lokal via Docker)**
```
cd backend
supabase start   # benötigt Docker
supabase db reset   # wendet alle Migrationen + Seed-Daten an
```

**iOS-App:** `ios-native/KlangradarNative.xcodeproj` in Xcode öffnen, vorher `Config/Secrets.plist.example` nach `Config/Secrets.plist` kopieren und ausfüllen.

## Tests
```
cd admin && npm test && npm run lint
cd admin && npm run smoke                # prüft klangradar.com
cd backend/supabase/functions && deno test --no-check --allow-env --allow-read --allow-net
cd app && flutter test
```
Alle Tests laufen auch in GitHub Actions, die iOS-UI-Tests nur lokal (`ios-native/run-ui-tests.sh`).

## Veröffentlichen
Nach dem Merge auf `main` veröffentlicht Vercel die Webseite. Migrationen und Edge Functions warten in GitHub Actions auf eine Freigabe (`production`). iOS-Builds laufen über Xcode Cloud.
