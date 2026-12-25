# Agenten-Koordination

Mehrere KI-Coding-Agenten (u.a. Claude, Codex) arbeiten parallel und
unkoordiniert an diesem Repo. Das hat bereits zu Kollisionen geführt:
doppelt gebaute Features (Coach vs. Personal Concierge), ein komplett
überschriebenes Veranstalter-Portal-Layout und still verschluckte
Änderungen bei Auto-Merges. Diese Datei soll das verhindern.

## Regeln

1. **Vor Arbeitsbeginn eintragen.** Jeder Agent trägt zu Beginn einer
   Session unten einen Eintrag ein: Name, Datum, Branch, Kurzbeschreibung.
2. **Vor Arbeitsbeginn lesen.** Prüfe, ob ein anderer Agent gerade an
   überlappenden Dateien/Features arbeitet, bevor du etwas Neues baust,
   das dieselbe Funktionalität abdecken könnte.
3. **Nach Abschluss aktualisieren.** Eintrag auf "abgeschlossen" setzen
   oder entfernen, wenn die Arbeit gemerged/live ist.
4. **Commit-Attribution.** Jeder Commit bekommt einen `Co-Authored-By`-
   Trailer mit dem Namen des jeweiligen Agenten/Modells, damit sich
   `git log` jederzeit nach Urheber filtern lässt.
5. **Branch-Konvention.** Feature-Branches nach Agent präfixen, wo möglich
   (`claude/*`, `codex/*`), damit auf GitHub sofort erkennbar ist, wer was
   begonnen hat.

## Aktueller Stand

| Agent  | Datum      | Branch                        | Woran                                                                 |
|--------|------------|--------------------------------|------------------------------------------------------------------------|
| Claude | 2026-10-26 | claude/abos-saisonplaner, claude/perf-home | Abos/Zyklen, Saisonplaner, Konzerttagebuch, Besetzungsänderungen, Live-Aktivität, Performance (ios-native + backend) |
| Claude | 2026-10-18 | claude/email-preferences | E-Mail-Einstellungen (iOS + Flutter): Newsletter-Einwilligung mit Zeitstempel, E-Mail-Schalter pro Anlass, Abmelde-Token. Versand selbst noch nicht gebaut (Mail-Provider offen). |
| Claude | 2026-10-15 | claude/onboarding-follow-speed | Onboarding-Folgen-Schritt (iOS + Flutter): gerankte Top-Vorschläge + Serversuche per RPC onboarding_follow_suggestions statt kompletter Tabellen (persons >3.000). |
| Claude | 2026-10-12 | claude/fix-ingestion-starvation | Quellen-Audit #2: run-all-sources hängt seit 2026-09-30 in Endlosschleife an 5 Quellen (Abbruch → nie last_run_at → sofort wieder fällig), alle anderen Quellen verhungern. Fix in run-all-sources + Quellen-Configs reparieren. |
| Claude | 2026-10-15 | claude/oauth-onboarding-first (abgeschlossen, PR #336) | Apple-/Google-/E-Mail-Login überspringt das Onboarding nicht mehr (iOS + Flutter): neue Accounts landen bei "Persönliche Daten", nur Rückkehrer gehen direkt in die App. |
| Claude | 2026-12-04 | claude/supabase-log-diaet | Supabase-Free-Plan: Log Ingestion 4,61/1 GB. Migration 20261231000183_log_diaet (Anreicherungs-Cron-Jobs pausiert/seltener, Notify-Jobs nur bei neuen Daten, Import-Takt 20 Min.) + run-all-sources Batchgröße 24. |
| Claude | 2026-09-30 | fix/internal-function-secret-vault-setup (abgeschlossen, PR #274) | Quellengesundheits-Audit: globaler Ingestion-/Hydration-Ausfall seit ca. 2026-08-28 gefunden und live behoben (fehlendes Vault-Secret `internal_function_secret`, betraf 40+ Cron-Funktionen). MPhil/Gärtnerplatz haben zusätzlich ein separates, echtes TCP-Timeout-Problem (Supabase-Egress zu diesen zwei Hosts) — noch offen, unabhängig vom Secret-Fix. |
| Claude | 2026-09-24 | fix/toolbar-edge-calendar-searchbar | Neues, eigenständiges Projekt "Wiesn Buddy" (`Wiesn Buddy/`) — natives iOS-Social-App für die Wiesn. Kein Bezug zu Klassik München/TKC; eigener Xcode-Projektordner, eigenes Supabase-Schema. |
| Claude | 2026-09-30 | kein Branch (eigener Ordner `Knabenchor Kalender-Sync/`) | Eigenständiger Scraper: Tölzer-Knabenchor-Konzerte -> iCloud-Kalender "Konzert & Oper". Kein Bezug zu Klassik München/TKC Kocyan Map/Wiesn Buddy. |
| Claude | 2026-10-04 | claude/hardening-* (Serie) | App-Review Punkte 1-11 (probe-source-Auth, Fehlerzustände iOS, iOS-CI, Tests, A11y) + Ticketlinks + Mehrstädte-Start; je Thema eigener PR |
| Claude | 2026-10-27 | claude/journal-editor-fixes | Konzert-Journal: Editor-Fixes, Vorschläge, Eintrag im Profil; Journal zählt als Besuch (Migration 000122); Konzertseite: Lücken, „Ticket & Platz“-Kachel; „Neu in Klangradar“ (WhatsNew.json → App-Popup + TestFlight-Hinweis) |
| Claude | 2026-10-27 | claude/onboarding-landing-redesign | Onboarding-Startseite neu, „Wer spielt?“ ersetzt Mitwirkende bei ≤4 (inkl. Ensembles), Biografie-Worker mit Wikipedia-Rückfall (Migration 000123), iPad-Titelbild |
| Claude | 2026-10-27 | claude/testflight-auto-watch | TestFlight-Wächter: lokaler launchd-Job lädt nach Merge + grünen/freigegebenen Deploys automatisch hoch (ios-native/Scripts/testflight-watch.sh) |
| Claude | 2026-10-27 | claude/konzert-abos-ausbau | Konzert-Abos: BRSO über Konzertkalender, mphil-Mehrfach-Abos, Abo-Katalog „Abos entdecken“, Fix „Ich habe dieses Abo“ (Migration 000127), Abo-Seite Navigation/Bilder |
| Claude | 2026-10-27 | claude/subscriptions-munich | Abo-Erkennung: BRSO-Parser repariert, neu Rundfunkorchester, BR-Chor, MKO, Gärtnerplatztheater (Migration 000125) |
| Claude | 2026-10-28 | claude/freunde-ausbau | Freunde: Navigation zu Profilen/Plänen repariert, Freundesprofil neu; Social-Ausbau (Migration 000128): Ich komme mit, Applaus/Antworten im Nachklang, Konzert-Buddys, Euer Jahr, Gruppen |
| Claude | 2026-10-28 | claude/plus-experience | Plus-Erlebnis: neue Paywall mit Testphasen-Ablauf, Willkommen/Übersicht, Plus-Hinweise in Profil/KI/Mitteilungen/Onboarding, alternative App-Icons |
| Claude | 2026-10-28 | claude/onboarding-nach-anmeldung | Onboarding (Folgen usw.) auch nach Apple-/Google-Anmeldung aus dem Profil, wenn fürs Konto noch offen |
| Claude | 2026-10-27 | claude/premium-konzertjahr | Klangradar Plus serverseitig (Codes, Migration 000126), Sofort-Alarm für Plus im push-dispatcher, Konzertjahr-Redesign, schlichteres „Neu in Klangradar“ |
| Claude | 2026-10-27 | claude/fix-home-timeouts | Störung Startseite: Beliebtheits-Cache für onboarding_follow_suggestions (Migration 000124), Retry/Cache-Fallback/deutsche Fehler im Home-Feed |
| Claude | 2026-10-28 | claude/freunde-prozess-ausbau | Freunde-Ausbau (12 Punkte): Migration 000129, notify-social, iOS Features/Friends |
| Claude | 2026-09-02 | redesign/veranstalter-portal  | Klangradar-KI: Datenanbindung/Performance-Fixes im klangradar-coach Edge-Function; Supabase-Migrationshygiene |

| Codex | 2026-09-24 | kein Branch (nur Analyse) | Wiesn Buddy: Strukturprüfung und externe Design-Mockups abgeschlossen; keine App-Dateien geändert. |

<!-- Neue Einträge oben anfügen, alte nach Abschluss entfernen. -->
| Claude | 2026-12-14 | claude/liess-web | Statische Web-App „Liess“ (Familien-Organizer, eigenes Repo) unter admin/public/liess → klangradar.com/liess; Proxy-Matcher + Rewrite. Kein Bezug zu Klangradar-Features. |
| Claude | 2026-10-29 | claude/abos-profil-werkeinfuehrung | Abo-Bereich im Profil + Ensembleseite, Abo-Bildausschnitt, Fertig-Button Stadtwechsler, Werkeinführungen über Wikidata, Admin-Seite /werkeinfuehrungen |
| Claude | 2026-10-29 | claude/dashboard-erweiterungen | Admin: /abos, /datenluecken, /bekanntheit, /moderation, /plus, Einreichungen unter /werkeinfuehrungen; Veranstalter: Abos, Tickets & Preise, Werkeinführungen, Besetzungsänderung, Analytics-Trichter/CSV, Publikum |
| Claude | 2026-10-29 | claude/admin-startseite | Admin-Startseite klangradar.com/admin, Login-Standardziel /admin, NAV_GROUPS in nav-groups.ts |
| Claude | 2026-10-29 | claude/promote-ausbau | Push & Promote: Staffelpreise nach Vorlaufzeit (/promotion-preise), Laufzeit, Tages-/Gesamtbudget, Targeting in active_event_promotions |
| Claude | 2026-10-28 | claude/onboarding-top-vorschlaege | Onboarding: Folgen-Vorschläge nach Bekanntheits-Score (Wikipedia-Aufrufe), Genre-Kacheln, kleinere Suchtreffer-Kacheln |
| Claude | 2026-10-29 | claude/abos-profil-geschmack | Abo-Titelbild = Ensemble, Abos im Profil dezenter, Dein Geschmack neu, Interessen wie Onboarding, BR-Quellen Rundfunkorchester/BR-Chor + Reihen, TestFlight-Mail nur an Jakob |
| Claude | 2026-10-29 | claude/sammlungen-duplikate | Sammlungen per Regel (Person/Ensemble/Spielstätte), Duplikatprüfung Personen/Ensembles präziser + neue Prüfansicht, Werke-Lauf im Hintergrund, TestFlight-Hinweis mit Homebrew-Ruby |
| Claude | 2026-10-29 | claude/admin-ux-duplikate | Werk-Duplikate mit Gegenbeweis-Filter, Duplikate beim Anlegen erkennen, Tastatursteuerung Duplikate, Listen-Baukasten Personen/Ensembles/Venues, Zuletzt geöffnet/erledigt auf /admin |
| Claude | 2026-10-30 | claude/supabase-entlastung | Supabase-Last: Cron-Takte gesenkt/versetzt, cron.job_run_details begrenzt, ingestion_runs-Index |
| Claude | 2026-10-30 | claude/modest-mayer-dn1xt9 | Konzertseite: Ticket anbieten/Privat ins „…“-Menü, Pause als eigener Programmpunkt; Meine Abos im Profil neu; Dein Geschmack neu (verlinkte Einträge); Sammlungs-Regelsuche repariert (Migration 000138); Plus-Diamant im Profil, Suche ohne „nicht gefunden“-Flackern, Karten-Buttons, Staatsoper-Partien + Neusync, Admin: Bereiche mit Reitern, /eingang, ⌘K, Veranstalterportal 4 Punkte, Eventgruppen mit Wahrscheinlichkeit |
| Claude | 2026-10-31 | claude/event-detail-pause | Ticket übrig/Privat hingehen aus Konzertseite in Freunde verlegt, Pause als eigene Programmzeile (iOS + Flutter) |
| Claude | 2026-10-31 | claude/programm-erkennung | Programm ersetzen statt anhängen (replace_event_program), Programm-Sperre bei Redaktion, Dubletten bereinigt, Absagen/Umbesetzungen aus Konzertseiten |
| Claude | 2026-10-31 | claude/ingest-gesundheit | Import: Zeitbudget statt 30-Min-Abbruch, Hash erst nach Erfolg, Venue-Aliasse im Matching, eingefrorene Quellen freigeben |
| Claude | 2026-10-31 | claude/browserless-taeglich | Browserless-Quellen (renderJs) höchstens täglich, Untergrenze in adjustCrawlFrequency |
| Claude | 2026-10-31 | claude/ingest-dispatch | run-all-sources startet jede Quelle als eigenen ingest-source-Aufruf (pg_net) statt in einer Instanz |
| Claude | 2026-11-01 | claude/app-feinschliff-nov | iOS: Pausen-Design, Abo-Wochentagsvarianten (+Migration 144), Spielstätten-Konzertliste, Karten-Sheet, Hörbeispiel-Filter |
| Claude | 2026-11-01 | claude/staatsoper-gesamtquelle | Gesamtquelle Bayerische Staatsoper (source_groups, Quellen-Rang), Dubletten-Abgleich v2 (Migration 145), Admin: Gesamtquellen + Zusammenführungen |
| Claude | 2026-11-01 | claude/abo-ausbau | iOS: Abo-Seite (Fortschritt, Platz, Vorabend-Erinnerung, Kalender, Überschneidungen), Pause ohne Tasse; Abo-Erkennung Münchner Symphoniker/hr/Konzerthaus Berlin (Migration 146) |
| Claude | 2026-11-01 | claude/konzept-bildabdeckung | Konzept Bildabdeckung (docs/16), noch keine Umsetzung |
| Claude | 2026-11-02 | claude/bildabdeckung | Konzertbilder aus Importquellen, Komponist-Ersatzbild, Prüfansicht /media/pruefen, Fehlzuordnungen, harvest-artist-photos (Migration 148) |
| Claude | 2026-11-02 | claude/mitteilungen-neu | Mitteilungen nach Konzept: Budget/Woche, gebündelt, 1 Erinnerung pro Konzert, neue Einstellungen iOS+Flutter, Glocke je Gefolgtem (Migration 147) |
| Claude | 2026-11-02 | claude/laughing-goodall-2ordj6 | iOS-Ausbau in Paketen: Links/Siri Spielstätten, Anreise+Wetter nur bei Besuch, TipKit, Kontrollzentrum, Mitteilungsaktionen, iPad, Wallet, Suche/Werke/Ähnliches, Gruppenplan, SharePlay, A11y, Englisch (davor #430/#431 gemergt) |
| Claude | 2026-12-01 | claude/apple-review-compliance | App Review 1.2: Chat-Nachrichten melden, Blockieren wirkt im Chat, Inhaltsfilter beim Senden (Migration 182, live); UI-Test erkennt senkrechte Tab-Leiste (iOS 27) |
| Claude | 2026-12-07 | claude/ingest-dez (abgeschlossen, PR #477) | Import-Ausfälle: kein Dekodieren von Saalfotos im Import (546 WORKER_RESOURCE_LIMIT), Zwischenstände, Rückzug bei Fehlern, neue Selektoren für 9 Quellen (Migration 184) |
| Claude | 2026-12-07 | claude/bulk-edit-tagebuch (abgeschlossen, PR #478) | Admin: Mehrfachbearbeitung mit allen Feldern inkl. Programm/Mitwirkende; Tagebuch-Leseansicht; Musikgeschmack nur mit Klangradar-Einträgen |
| Claude | 2026-12-07 | claude/ingest-staffeln | Import: Quellen gestaffelt statt gleichzeitig starten (geteiltes CPU-Limit), Zeitbudget für Folgeseiten |
| Claude | 2026-12-20 | claude/liess-web-fixes (abgeschlossen) | Liess-Web-App neu gebaut: Speichern, Knöpfe, Navigation repariert |
| Claude | 2026-12-21 | claude/liess-wohnung-3d (abgeschlossen) | Liess-Web-App neu gebaut: Wohnung in 3D (wohnung3d.html), Foto-Karte für den Saugroboter |
| Claude | 2026-12-21 | claude/busy-clarke-xn23bk (abgeschlossen) | Liess-Web-App neu gebaut: alle Räume zusammen, Rundgang in 3D |
| Claude | 2026-12-22 | claude/busy-clarke-xn23bk (abgeschlossen) | Liess-Web-App neu gebaut: 3D-Wohnung lässt sich wie eine Karte schieben, zoomen, drehen |
| Claude | 2026-12-22 | claude/busy-clarke-xn23bk (abgeschlossen) | Liess-Web-App neu gebaut: Wischen in der 3D-Wohnung löst kein „Zurück“ mehr aus |
| Claude | 2026-12-22 | claude/busy-clarke-xn23bk (abgeschlossen) | Liess-Web-App neu gebaut: Regler zum Neigen der 3D-Wohnung |
| Claude | 2026-12-22 | claude/busy-clarke-xn23bk (abgeschlossen) | Liess-Web-App neu gebaut: Bücherregale in 3D mit Suche |
| Claude | 2026-12-22 | claude/busy-clarke-xn23bk (abgeschlossen) | Liess-Web-App neu gebaut: Roboterspur mit echter Linienart, Spur unter Möbeln |
| Claude | 2026-12-22 | claude/busy-clarke-xn23bk (abgeschlossen) | Liess-Web-App neu gebaut: Bücherregale im echten Raum, Zoom verbessert |
| Claude | 2026-12-23 | claude/busy-clarke-xn23bk (abgeschlossen) | Liess-Web-App neu gebaut: Bücherregale nach Räumen (buecher3d.html). Kein Bezug zu Klangradar-Features. |
| Claude | 2026-12-23 | claude/busy-clarke-xn23bk (abgeschlossen) | Liess-Web-App neu gebaut: Bücherregale im ganzen Raum, Raumwahl. Kein Bezug zu Klangradar-Features. |
| Claude | 2026-12-23 | claude/busy-clarke-xn23bk (abgeschlossen) | Liess-Web-App neu gebaut: Bereich „Verkäufe“. Kein Bezug zu Klangradar-Features. |
| Claude | 2026-12-25 | claude/ecstatic-faraday-kx7yrt (abgeschlossen, PR #505) | Launch-Checkliste: Next.js 16.5.3, robots/sitemap/404 ohne Login, Fehlerseiten und Sofort-Alarm, Tests/Smoke/Uptime/Backup-Workflows, Rate-Limits (Migration 190), KI-Evals, README und docs/19-betrieb.md |
| Claude | 2026-12-25 | claude/busy-clarke-xn23bk (abgeschlossen) | Liess-Web-App neu gebaut: Bücher in 3D mit weißen Regalen und sauber gestapelten Büchern |
