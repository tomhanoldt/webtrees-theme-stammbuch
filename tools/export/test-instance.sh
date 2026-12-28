#!/bin/bash
# A throwaway instance of the app with the made-up family, for the tests of the static export
# (`make export-test`). It copies the app to a temporary folder outside the repository and starts
# it there as its own compose project on its own port, so the instance of this folder, its ./data
# and its container are never touched: the copy has its own data folder and its own mounts. It
# loads the family of docs/screenshots/ with the people nothing connects to it (demo-gedcom.js
# strangers), the demo stories with some that name those people (fixture-stories.js), and a
# change to the export's person that waits to be checked. Then it runs the command it is given
# inside the copy, and takes everything down again, also when a step fails.
#
#   tools/export/test-instance.sh <command> [arguments]    (from the repository root)
#
# The command finds the folder to write to in $EXPORT_TEST_OUT. The administrator of the instance
# gets a random password that nobody learns: nothing signs in.
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/../.." && pwd)
WORK=$(mktemp -d "${TMPDIR:-/tmp}/stammbuch-export-test.XXXXXX")
APP=$WORK/app
export EXPORT_TEST_OUT=$WORK/out
PORT=${EXPORT_TEST_PORT:-8089}

down() {
  status=$?
  if [ -f "$APP/.env" ]; then (cd "$APP" && docker compose down --volumes --remove-orphans > /dev/null 2>&1) || true; fi
  rm -rf "$WORK"
  exit $status
}
trap down EXIT

rsync -a --exclude data --exclude backups --exclude .git --exclude .env --exclude INSTANCE.md "$ROOT/" "$APP/"
cd "$APP"
mkdir data
{
  printf 'WEBTREES_VERSION=%s\n' "$(grep '^WEBTREES_VERSION=' "$ROOT/.env" 2>/dev/null | cut -d= -f2 || true)"
  printf 'WEBTREES_PORT=%s\nCOMPOSE_PROJECT_NAME=stammbuch-export-test\n' "$PORT"
  printf 'WT_USER=demo\nWT_NAME=Demo Verwalter\nWT_EMAIL=demo@example.org\nWT_PASS=%s\n' "$(openssl rand -hex 16)"
} > .env
# (an empty version would make compose fall back to its default, which is what we want)
sed -i.bak '/^WEBTREES_VERSION=$/d' .env && rm -f .env.bak

docker run --rm -v "$APP/docs/screenshots:/s:ro" node:22-alpine sh -c 'node /s/demo-family.js | node /s/demo-gedcom.js strangers' > "$WORK/demo.ged"

make up > "$WORK/up.log" 2>&1 || { cat "$WORK/up.log" >&2; exit 1; }
# the image creates the database and the administrator on its first start
for _ in $(seq 1 60); do
  [ -f data/webtrees.sqlite ] && [ "$(sqlite3 data/webtrees.sqlite 'select count(*) from wt_user' 2>/dev/null || echo 0)" -ge 2 ] && break
  sleep 2
done
[ "$(sqlite3 data/webtrees.sqlite 'select count(*) from wt_user' 2>/dev/null || echo 0)" -ge 2 ] || { echo "export-test: the instance did not come up" >&2; exit 1; }
sleep 3

make configure TITLE="Familie Muster" LANGUAGE=de > "$WORK/configure.log" 2>&1 || { cat "$WORK/configure.log" >&2; exit 1; }
make tree-import GED="$WORK/demo.ged" > "$WORK/import.log" 2>&1 || { cat "$WORK/import.log" >&2; exit 1; }
cp -R "$APP/modules/geschichten/tests/demo-geschichten" "$WORK/stories"
docker run --rm -v "$APP/tools/export:/t:ro" -v "$WORK/stories:/stories" node:22-alpine node /t/fixture-stories.js /stories
make stories-import DIR="$WORK/stories" > "$WORK/stories.log" 2>&1 || { cat "$WORK/stories.log" >&2; exit 1; }
# a change that waits: an export shows the tree as it is accepted, so neither line may be in it
sqlite3 data/webtrees.sqlite "insert into wt_change (gedcom_id, xref, old_gedcom, new_gedcom, user_id, status)
  select i_file, i_id, i_gedcom, i_gedcom || char(10) || '1 NOTE WARTETNOCH' || char(10) || '1 _TODO WARTENDEAUFGABE', 1, 'pending' from wt_individuals where i_id = 'I4'"
echo "export-test: instance up on port $PORT, $(sqlite3 data/webtrees.sqlite 'select count(*) from wt_individuals') people"

"$@"
