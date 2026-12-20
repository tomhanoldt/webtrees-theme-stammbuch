# webtrees Custom Theme

## Projekt
Ein eigenes Theme-Modul für webtrees 2.2.x. Lebt getrennt vom Recherche-Repo
(`../research/`), teilt sich aber die Datenbank über ein Volume-Mount.

## Regeln
- PHP 8.1+, webtrees 2.2 Module API.
- Responsive, mobile-first. Tailwind CSS als Utility-Framework.
- Keine neuen Abhängigkeiten im PHP-Teil, nur was webtrees mitbringt.
- Jeder Commit mit `Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>`.
- Kein Shortcut. Wenn die richtige Lösung länger dauert, die richtige machen.
- Teste vor jedem Commit, ob der Container startet und das Theme aktivierbar ist.

## Stack
- webtrees läuft im Docker-Container (siehe docker-compose.yml).
- Die GEDCOM und Medien liegen in `../research/server/data/` (Bind-Mount).
- Das Theme-Modul liegt in `modules/myTheme/` und wird in den Container gemountet.
