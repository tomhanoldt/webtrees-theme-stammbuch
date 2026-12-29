#!/bin/bash
# What `make export-test` does inside the throwaway instance (test-instance.sh runs it there, in the
# copy of the app): an export of the made-up family for I4, as a folder and as a locked zip, and
# then the checks.
#
#   - the database is to the last row what it was before;
#   - the folder holds what it should and nothing else (check.js, without a browser);
#   - its pages work when they are opened from the folder, in Chromium, Firefox and WebKit
#     (browser.test.js; the browsers come in one image, the library that drives them is fetched
#     once into a volume of its own and kept there);
#   - read in Spanish, the pages come in Spanish, and a language webtrees does not have is refused;
#   - an export waits while somebody else writes to the database;
#   - an export makes a sample of its pages a second time, in another order, and hands nothing over when one
#     comes out differently: tried with what webtrees keeps between two pages left in (--stale);
#   - an export of one branch (SCOPE=kin) holds the person's relatives and nobody else (kin-check.js);
#   - an export during which the tree changes (an import) hands nothing over;
#   - the zip holds the same files, opens with the password from its file and not without it;
#   - the password is nowhere in what the export said.
set -euo pipefail

# (the folder an export is written to carries the day and the commit of the app; the copy of the app
# this runs in is no repository, so the test says which commit to name)
VERSION=abc1234
STAMP=$(date +%Y-%m-%d)-$VERSION
BASE=$EXPORT_TEST_OUT
OUT=$BASE-$STAMP
LOG=$(dirname "$BASE")/export.log

before=$(sqlite3 data/webtrees.sqlite .dump | shasum)
make --no-print-directory export PERSON=I4 OUT="$BASE" EXPORT_VERSION=$VERSION ZIP=1 PASSWORD=1 CONTACT=kontakt@example.org > "$LOG" 2>&1 || { cat "$LOG" >&2; exit 1; }
cat "$LOG"
[ -d "$OUT" ] && [ ! -e "$BASE" ] || { echo "export-test: the folder does not carry the day and the commit: expected $OUT" >&2; exit 1; }
grep -q 'made a second time in another order, come out the same' "$LOG" || { echo "export-test: the export did not check its pages against a second making" >&2; exit 1; }
[ "$(sqlite3 data/webtrees.sqlite .dump | shasum)" = "$before" ] || { echo "export-test: the export changed the database" >&2; exit 1; }

docker run --rm -v "$OUT:/export:ro" -v "$PWD/tools/export:/t:ro" "$NODE_IMAGE" node --test /t/check.js

docker run --rm -v "stammbuch-export-test-playwright-$PLAYWRIGHT_VERSION:/pw" -v "$OUT:/export:ro" -v "$PWD/tools/export:/t:ro" \
  -e NODE_PATH=/pw/node_modules -e PLAYWRIGHT_VERSION="$PLAYWRIGHT_VERSION" "$BROWSER_IMAGE" sh -c '
    [ -d /pw/node_modules/playwright-core ] || (cd /pw && npm install --silent --no-audit --no-fund "playwright-core@$PLAYWRIGHT_VERSION") || exit 1
    node --test --test-concurrency=1 /t/browser.test.js'

# The same family read in Spanish, under a Spanish title: the app's own words and webtrees' come in
# that language (what the family wrote stays as it was written), and a language webtrees does not
# have is refused.
# While it runs, somebody else writes to the database for a few seconds, as an import or a reader does
# on a server in use: the export waits and goes on.
docker compose exec -T -u www-data webtrees php -r '
    $db = new PDO("sqlite:/var/www/webtrees/data/webtrees.sqlite");
    $db->exec("BEGIN IMMEDIATE");
    sleep(7);
    $db->exec("ROLLBACK");' &
busy=$!
sleep 1
make --no-print-directory export PERSON=I4 OUT="$BASE-es" EXPORT_VERSION=$VERSION LANGUAGE=es TITLE="Familia Ejemplo" CONTACT=kontakt@example.org > "$LOG.es" 2>&1 || { cat "$LOG.es" >&2; exit 1; }
wait "$busy"
grep -q 'The database is in use by someone else' "$LOG.es" || { echo "export-test: the export never met the locked database it was to wait for" >&2; exit 1; }
echo "export-test: the export waited while somebody else wrote to the database"
spanish() { grep -q -- "$2" "$BASE-es-$STAMP/$1" || { echo "export-test: $1 of the Spanish export lacks: $2" >&2; exit 1; }; }
spanish index.html '<html lang="es">'
spanish index.html '<a href="seiten/index.html">Familia Ejemplo</a>'
spanish seiten/lexikon.html 'mailto:kontakt@example.org?subject=Familia%20Ejemplo">Más información</a>'
spanish seiten/index.html '<html[^>]* lang="es"'
spanish seiten/index.html 'Una exportación estática del árbol genealógico para Fritz Becker, creada el '
spanish seiten/index.html 'Creada con la versión abc1234 de la aplicación.'
spanish seiten/index.html 'Tareas en las que podrías ayudar'
spanish seiten/aufgaben.html 'díselo a quien te dio esta exportación'
spanish seiten/stammbaum.html '"Chains of evidence":"Cadenas de prueba"'
spanish seiten/person-I4.html 'Hechos y eventos'
! grep -q 'Stammbaum öffnen\|Weitere Aufgaben\|Tatsachen und Ereignisse\|Familie Muster' "$BASE-es-$STAMP/seiten/index.html" "$BASE-es-$STAMP/seiten/aufgaben.html" "$BASE-es-$STAMP/seiten/person-I4.html" \
  || { echo "export-test: the Spanish export still shows German words of the app" >&2; exit 1; }
! make --no-print-directory export PERSON=I4 OUT="$BASE-xx" EXPORT_VERSION=$VERSION LANGUAGE=tlh > "$LOG.xx" 2>&1 && grep -q 'webtrees has no language of that tag' "$LOG.xx" \
  || { echo "export-test: a language webtrees does not have was not refused" >&2; cat "$LOG.xx" >&2; exit 1; }
[ ! -e "$BASE-xx-$STAMP" ] && [ ! -e "$BASE-xx-$STAMP.part" ] || { echo "export-test: a refused export left a folder" >&2; exit 1; }
echo "export-test: read in Spanish, the pages come in Spanish"

# An export makes every page in one process, and what webtrees keeps from one page shows on the next: until
# 28 December 2026 every person's page carried the notes and the sources of the first person. With what
# is kept left in (--stale leaves out Fresh.php), the export's check of itself has to find it and stop.
! make --no-print-directory export PERSON=I4 OUT="$BASE-stale" EXPORT_VERSION=$VERSION EXPORT_OPTIONS=--stale > "$LOG.stale" 2>&1 \
  && grep -q 'comes out differently when it is made in another order' "$LOG.stale" \
  || { echo "export-test: with what webtrees keeps between pages left in, the export was handed over all the same" >&2; cat "$LOG.stale" >&2; exit 1; }
[ ! -e "$BASE-stale-$STAMP" ] && [ ! -e "$BASE-stale-$STAMP.part" ] || { echo "export-test: an export that was not handed over left a folder" >&2; exit 1; }
echo "export-test: pages that depend on what was made before them are found, and the export is not handed over"

# One branch of the family: the person's relatives by blood and the partner of each of them. Who that is, is
# worked out once more from the family's whole GEDCOM (kin-check.js) and compared with what the export holds;
# that every page of it stands without the people left out, the export checks itself before it hands over.
make --no-print-directory export PERSON=I4 OUT="$BASE-kin" EXPORT_VERSION=$VERSION SCOPE=kin > "$LOG.kin" 2>&1 || { cat "$LOG.kin" >&2; exit 1; }
grep -q 'and their relatives' "$LOG.kin" || { echo "export-test: the export of a branch does not say that it is one" >&2; cat "$LOG.kin" >&2; exit 1; }
docker run --rm -v "$BASE-kin-$STAMP:/export:ro" -v "$PWD/tools/export:/t:ro" -v "$(dirname "$BASE")/demo.ged:/demo.ged:ro" "$NODE_IMAGE" node /t/kin-check.js /demo.ged /export I4
! make --no-print-directory export PERSON=I4 OUT="$BASE-scope" EXPORT_VERSION=$VERSION SCOPE=clan > "$LOG.scope" 2>&1 && grep -q 'not an option of the export' "$LOG.scope" \
  || { echo "export-test: a scope the export does not know was not refused" >&2; exit 1; }

# While an export runs, an import replaces the tree: the pages read before it and the pages read after it
# would not show one family. The export notices at its end and hands nothing over.
( until grep -q 'The export is for' "$LOG.moved" 2> /dev/null; do sleep 0.2; done
  sqlite3 -cmd '.timeout 30000' data/webtrees.sqlite "update wt_individuals set i_gedcom = i_gedcom || char(10) || '1 NOTE WAEHRENDDESSEN' where i_id = 'I9'" ) &
moved=$!
: > "$LOG.moved"
! make --no-print-directory export PERSON=I4 OUT="$BASE-moved" EXPORT_VERSION=$VERSION > "$LOG.moved" 2>&1 && grep -q 'changed while the export ran' "$LOG.moved" \
  || { echo "export-test: the tree changed during an export, and the export was handed over all the same" >&2; cat "$LOG.moved" >&2; exit 1; }
wait "$moved"
[ ! -e "$BASE-moved-$STAMP" ] && [ ! -e "$BASE-moved-$STAMP.part" ] || { echo "export-test: an export that was not handed over left a folder" >&2; exit 1; }
sqlite3 data/webtrees.sqlite "update wt_individuals set i_gedcom = replace(i_gedcom, char(10) || '1 NOTE WAEHRENDDESSEN', '') where i_id = 'I9'"
echo "export-test: an export during which the tree changed was not handed over"

[ -f "$OUT.zip" ] && [ -f "$OUT-passwort.txt" ] || { echo "export-test: the zip or its password file is missing" >&2; exit 1; }
[ "$(stat -f %Lp "$OUT-passwort.txt" 2>/dev/null || stat -c %a "$OUT-passwort.txt")" = "600" ] || { echo "export-test: the password file can be read by others" >&2; exit 1; }
! grep -qF "$(cat "$OUT-passwort.txt")" "$LOG" || { echo "export-test: the export said the password" >&2; exit 1; }

# (the zip is opened by the image's own PHP: the password reaches it in a file, not as an argument)
docker run --rm -v "$(dirname "$OUT"):/x:ro" --entrypoint php "$WEBTREES_IMAGE" -r '
    $name  = $argv[1];
    $files = iterator_count(new RecursiveIteratorIterator(new RecursiveDirectoryIterator("/x/$name", FilesystemIterator::SKIP_DOTS)));
    $zip   = new ZipArchive();
    $zip->open("/x/$name.zip") === true || exit("export-test: the zip cannot be opened\n");
    $zip->numFiles === $files || exit("export-test: the zip holds {$zip->numFiles} files, the folder $files\n");
    @$zip->getFromName("$name/index.html") === false || exit("export-test: the zip opens without a password\n");
    $zip->setPassword(trim(file_get_contents("/x/$name-passwort.txt")));
    $zip->getFromName("$name/index.html") === file_get_contents("/x/$name/index.html") || exit("export-test: the zip does not open with its password\n");
    $zip->getFromName("$name/familie.ged") === file_get_contents("/x/$name/familie.ged") || exit("export-test: a file of the zip is not the file of the folder\n");
    echo "export-test: the zip holds the $files files of the folder and opens with its password only\n";
' "$(basename "$OUT")" | { read -r line; echo "$line"; case "$line" in *"opens with its password only") ;; *) exit 1 ;; esac; }
