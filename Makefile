#!make
SHELL := /bin/bash

DC := docker compose

# Runtime for the JS tests only; nothing from it ends up in the repo or the image.
NODE_IMAGE ?= node:22-alpine
# The browsers that open a static export in its test (`make export-test`): Chromium, Firefox and
# WebKit in one image; the library that drives them has the image's version.
PLAYWRIGHT_VERSION ?= 1.66.1
BROWSER_IMAGE ?= mcr.microsoft.com/playwright:v$(PLAYWRIGHT_VERSION)-noble
# The PHP tests run in the same image as the server (version from .env, as in docker-compose.yml).
WEBTREES_IMAGE ?= ghcr.io/nathanvaughn/webtrees:$(or $(shell grep '^WEBTREES_VERSION=' .env 2>/dev/null | cut -d= -f2),2.2.6)

YELLOW := $(shell tput -Txterm setaf 3)
GREEN  := $(shell tput -Txterm setaf 2)
RESET  := $(shell tput -Txterm sgr0)

.DEFAULT_GOAL := help

.PHONY: help
help: ## Show this help
	@awk 'BEGIN {FS = ":.*##"; printf "\n$(YELLOW)Usage:$(RESET) make $(GREEN)<target>$(RESET)\n\n"} \
		/^[a-zA-Z0-9_-]+:.*?##/ {printf "  $(GREEN)%-14s$(RESET) %s\n", $$1, $$2} \
		/^##@/ {printf "\n$(YELLOW)%s$(RESET)\n", substr($$0, 5)}' $(MAKEFILE_LIST)
	@echo ""

##@ Lifecycle

.PHONY: setup
setup: ## Create .env from .env.example (if missing) and the data directory
	@if [ -f .env ]; then echo ".env exists."; \
	else cp .env.example .env && echo "Created .env from .env.example - set WT_PASS before the first start."; fi
	@mkdir -p data

.PHONY: up
up: setup ## Start webtrees (port from .env, 8082)
	$(DC) up -d --remove-orphans
	@$(MAKE) --no-print-directory mounts-check
	@echo "Theme dev: http://localhost:$$(grep '^WEBTREES_PORT=' .env 2>/dev/null | cut -d= -f2 || echo 8081)"

# Docker Desktop sometimes mounts a module folder empty (after a restart, or after another container
# used the same folder); webtrees then silently runs without that module. Fix: make down && make up.
.PHONY: mounts-check
mounts-check: ## Check that every module folder is mounted with its files
	@for m in modules/*/; do m=$$(basename "$$m"); \
		n=$$($(DC) exec -T webtrees sh -c "ls /var/www/webtrees/modules_v4/$$m 2>/dev/null | wc -l" | tr -d ' '); \
		[ "$$n" -gt 0 ] || { echo "ERROR: modules/$$m is mounted empty; run make down && make up" >&2; exit 1; }; \
	done

.PHONY: down
down: ## Stop the dev server
	$(DC) down --remove-orphans

.PHONY: restart
restart: down up ## Restart

# A fresh instance (docs/operations.md, "A fresh instance"): makes the tree `familie` (the name
# tree-import loads into) if it is missing and sets what the app needs: login required, theme,
# modules, home page, GEDCOM-L tags, default language. What is wanted: tools/Configuration.php
# (tested); tools/configure.php compares it with the instance and changes what differs. Safe to
# repeat; with any CHECK it only reports and writes nothing (it fails when something differs). No
# accounts, no passwords. LANGUAGE is also a variable of the shell on many systems: only the
# command line counts.
.PHONY: configure
configure: ## Set this instance up for the app: make configure [TITLE="…"] [LANGUAGE=de] [CHECK=1: only report]
	@$(MAKE) --no-print-directory mounts-check
	@$(DC) exec -T -u www-data webtrees php /opt/familienbuch/configure.php familie $(if $(CHECK),--check) \
		--title="$$TITLE" --language="$(if $(filter command,$(origin LANGUAGE)),$$LANGUAGE)"

##@ Data (the research repo builds GEDCOM and media and calls this)

# The family's suggestions: edits made in webtrees wait as pending changes until the research
# repo has checked them and built them into its GEDCOM (docs/operations.md, "Suggestions").
DB ?= data/webtrees.sqlite
PENDING_SQL := select c.change_id, c.change_time, c.xref, u.user_name, u.real_name, c.old_gedcom, c.new_gedcom \
	from wt_change c join wt_user u on u.user_id = c.user_id where c.status = 'pending' order by c.change_id

# Place data for webtrees' place hierarchy (coordinates for the maps): copied to data/places/ and
# loaded with webtrees' own import, adding new places and updating known ones (tools/places-import.php).
.PHONY: places-import
places-import: ## Load place data: make places-import GEOJSON=/abs/familie-orte.geojson
	@case "$(GEOJSON)" in *.geojson) ;; *) echo "ERROR: GEOJSON=<file>.geojson needed" >&2; exit 1;; esac
	@[ -f "$(GEOJSON)" ] || { echo "ERROR: $(GEOJSON) not found" >&2; exit 1; }
	@mkdir -p data/places && cp "$(GEOJSON)" data/places/
	@$(DC) exec -T -u www-data webtrees php /opt/familienbuch/places-import.php "$$(basename "$(GEOJSON)")"

.PHONY: pending
pending: ## Print the family's pending changes as JSON (for the research repo)
	@out=$$(sqlite3 -json $(DB) "$(PENDING_SQL)"); echo "$${out:-[]}"

# Cron (docs/operations.md, "Suggestions"): mails the administrators when suggestions arrived
# since the last report; the highest reported change_id is kept in data/vorschlaege-gemeldet.
NOTIFIED := data/vorschlaege-gemeldet

.PHONY: suggestions-notify
suggestions-notify: ## Mail the administrators about new suggestions (run by cron; silent when none)
	@last=$$(cat $(NOTIFIED) 2>/dev/null || echo 0); \
	new=$$(sqlite3 $(DB) "select count(*) from wt_change where status = 'pending' and change_id > $$last"); \
	[ "$$new" = "0" ] && exit 0; \
	all=$$(sqlite3 $(DB) "select count(*) from wt_change where status = 'pending'"); \
	{ echo "Im Familienbuch warten $$all Vorschläge, davon $$new neu:"; echo; \
	  sqlite3 -separator ' · ' $(DB) "select c.change_time, u.real_name, c.xref from wt_change c join wt_user u on u.user_id = c.user_id where c.status = 'pending' order by c.change_id"; \
	  echo; echo "Zum Einarbeiten den research-Agenten starten (make -C ../webtrees-theme-stammbuch pending)."; } \
	| $(DC) exec -T -u www-data webtrees php /opt/familienbuch/suggestions-mail.php "Familienbuch: $$new neue Vorschläge" \
	&& sqlite3 $(DB) "select max(change_id) from wt_change where status = 'pending'" > $(NOTIFIED) \
	&& echo "$$new neue Vorschläge gemeldet."

# webtrees' tree-import deletes all pending changes: they are archived first, and the import
# refuses while there are any, until the research repo says it built them in (PENDING=done).
.PHONY: tree-import
tree-import: ## Load a GEDCOM and its media: make tree-import GED=/abs/file.ged MEDIA=/abs/media-dir [PENDING=done]
	@[ -f "$(GED)" ] || { echo "ERROR: GED=<file> missing" >&2; exit 1; }
	@n=$$(sqlite3 $(DB) "select count(*) from wt_change where status = 'pending'"); \
	if [ "$$n" != "0" ]; then \
		mkdir -p backups && f="backups/pending-$$(date +%Y%m%d-%H%M%S).json" && \
		sqlite3 -json $(DB) "$(PENDING_SQL)" > "$$f" && echo "$$n pending changes archived in $$f"; \
		[ "$(PENDING)" = "done" ] || { echo "ERROR: $$n pending changes would be lost. Build them into the GEDCOM first (make pending), then PENDING=done." >&2; exit 1; }; \
	fi
	@[ -z "$(MEDIA)" ] || [ -d "$(MEDIA)" ] || { echo "ERROR: MEDIA=$(MEDIA) is no directory" >&2; exit 1; }
	@$(MAKE) --no-print-directory tasks-check GED="$(GED)"
	@# what this import changes, for "Neu" on the People page and the home page (modules/personen/tools/updates.js):
	@# compared with the GEDCOM of the last import, noted in data/updates.json
	@if [ -f data/familie-import.ged ]; then \
		docker run --rm -v "$(CURDIR)/modules/personen/tools:/tool:ro" -v "$(CURDIR)/data:/data" -v "$(GED):/in.ged:ro" $(NODE_IMAGE) \
			node /tool/updates.js add /data/familie-import.ged /in.ged /data/updates.json; fi
	cp "$(GED)" data/familie-import.ged
	@if [ -n "$(MEDIA)" ]; then rsync -a "$(MEDIA)/" data/media/; fi
	@# webtrees' CLI runs without a user and cannot see a tree that requires login; the import
	@# runs webtrees' own tree-import as an administrator instead (tools/tree-import.php).
	$(DC) exec -T -u www-data webtrees php /opt/familienbuch/tree-import.php familie /var/www/webtrees/data/familie-import.ged

# The research tasks in a GEDCOM (docs/operations.md, "Aufgaben"): errors stop tree-import, which
# runs this first. In a throwaway node container like the tests.
.PHONY: tasks-check
tasks-check: ## Check the research tasks in a GEDCOM before an import: make tasks-check GED=/abs/file.ged
	@[ -f "$(GED)" ] || { echo "ERROR: GED=<file> missing" >&2; exit 1; }
	@docker run --rm -v "$(CURDIR)/modules/aufgaben:/aufgaben:ro" -v "$(abspath $(GED)):/in.ged:ro" $(NODE_IMAGE) node /aufgaben/tools/check.js /in.ged

# GEDCOM-L tags (the German genealogy programs' convention on top of 5.5.1): the research tasks
# use STAT, _CDATE, DATA and _PRTY under _TODO (docs/operations.md, "Aufgaben"). A site setting;
# safe to repeat.
.PHONY: gedcom-l
gedcom-l: ## Switch on webtrees' GEDCOM-L tags (needed by the research tasks)
	$(DC) exec -T -u www-data webtrees php index.php site-setting CUSTOM_GEDCOM_L_TAGS 1

# Module translations are global in webtrees: a source text that webtrees itself also uses would
# change webtrees' own translation of it. Lists every such clash, for each language the modules
# bring (German, Spanish), against webtrees' own texts in that language (needs the server running);
# keep it empty: give the text webtrees' own translation, or pick a more specific English text.
.PHONY: i18n-check
i18n-check: ## List module texts that clash with webtrees' own translations (each language the modules bring)
	@$(DC) exec -T webtrees php -r '$$n = 0; \
		foreach (glob("/var/www/webtrees/modules_v4/*/resources/lang/??.json") as $$f) { \
		$$lang = basename($$f, ".json"); $$core = require "/var/www/webtrees/resources/lang/$$lang/messages.php"; \
		foreach (json_decode(file_get_contents($$f), true) as $$k => $$v) \
		if (isset($$core[$$k]) && $$core[$$k] !== $$v) { echo basename(dirname($$f, 3)), " ($$lang): \"", $$k, "\" webtrees: ", $$core[$$k], ", ours: ", $$v, PHP_EOL; $$n++; } } \
		exit($$n > 0 ? 1 : 0);' && echo "no clashes"

# The stories (docs/operations.md, "Geschichten"): the research repo writes a folder with all of them
# and calls stories-import; the tool (modules/geschichten/tools/geschichten.js) checks it and
# copies it, then the new folder takes the old one's place in one step. No versions.
GESCHICHTEN_RUN = docker run --rm --network none -v "$(CURDIR)/modules/geschichten/tools:/tool:ro" -v "$(DIR):/in:ro"

.PHONY: stories-check
stories-check: ## Check a stories folder without loading it: make stories-check DIR=/abs/stories-folder
	@[ -d "$(DIR)" ] || { echo "ERROR: DIR=<absolute folder> needed" >&2; exit 1; }
	@$(GESCHICHTEN_RUN) $(NODE_IMAGE) node /tool/geschichten.js check /in

.PHONY: stories-import
stories-import: ## Replace all stories: make stories-import DIR=/abs/stories-folder
	@[ -d "$(DIR)" ] || { echo "ERROR: DIR=<absolute folder> needed" >&2; exit 1; }
	@rm -rf data/geschichten.neu data/geschichten.alt && mkdir -p data/geschichten.neu
	@$(GESCHICHTEN_RUN) -v "$(CURDIR)/data/geschichten.neu:/out" $(NODE_IMAGE) node /tool/geschichten.js import /in /out || { rm -rf data/geschichten.neu; exit 1; }
	@if [ -d data/geschichten ]; then mv data/geschichten data/geschichten.alt; fi
	@mv data/geschichten.neu data/geschichten && rm -rf data/geschichten.alt

.PHONY: backup
# Every import makes a copy first (the research folder's make import calls this), so the copies are the one
# thing here that grows without end: 33 of them once filled a disk. Only the newest KEEP stay. Nothing else
# in the backups folder is touched: the family's archived suggestions (pending-*.json) lie there too.
KEEP    ?= 5
DATA    ?= data
BACKUPS ?= backups
backup: ## Copy ./data to ./backups/data-<timestamp> and keep the newest KEEP copies (default 5); stop first for a consistent SQLite copy: make backup [KEEP=5]
	@case "$(KEEP)" in ''|*[!0-9]*|0) echo 'ERROR: KEEP=<how many copies stay>, a number from 1 on (default 5)' >&2; exit 1;; esac
	@[ -d "$(DATA)" ] || { echo 'ERROR: there is no data folder $(DATA)' >&2; exit 1; }
	@mkdir -p "$(BACKUPS)"
	@t="$(BACKUPS)/data-$$(date +%Y%m%d-%H%M%S)"; \
		[ ! -e "$$t" ] || { echo "ERROR: $$t is there already (two backups within one second): run it again" >&2; exit 1; }; \
		cp -a "$(DATA)" "$$t" || exit 1; echo "$$t"; \
		n=$$(( $$(ls -1d "$(BACKUPS)"/data-* | wc -l) - $(KEEP) )); [ $$n -gt 0 ] || exit 0; \
		ls -1d "$(BACKUPS)"/data-* | sort | head -n $$n | while IFS= read -r old; do rm -rf "$$old" || exit 1; done; \
		echo "$$n older copies removed, the newest $(KEEP) stay ($(BACKUPS))"

# The backup on made-up folders: the copy is there, only the newest KEEP copies stay, and nothing else in
# the backups folder is touched (the archived suggestions of the family lie there too).
.PHONY: backup-test
backup-test:
	@t=$$(mktemp -d) && mkdir -p "$$t/data/media" "$$t/backups" && echo tree > "$$t/data/webtrees.sqlite" && echo picture > "$$t/data/media/a.jpg" \
		&& for n in 1 2 3 4 5 6 7; do mkdir "$$t/backups/data-2026010$$n-120000" && echo old > "$$t/backups/data-2026010$$n-120000/webtrees.sqlite"; done \
		&& echo '{}' > "$$t/backups/pending-20260101-120000.json" && mkdir "$$t/backups/other" \
		&& out=$$($(MAKE) --no-print-directory backup DATA="$$t/data" BACKUPS="$$t/backups" KEEP=3 2>&1) \
		&& new=$$(ls -1d "$$t"/backups/data-* | tail -1) \
		&& { [ "$$(cat "$$new/webtrees.sqlite")" = tree ] && [ "$$(cat "$$new/media/a.jpg")" = picture ] || { echo "backup-test: the new copy does not hold the data: $$out"; exit 1; }; } \
		&& { [ "$$(ls -1d "$$t"/backups/data-* | wc -l | tr -d ' ')" = 3 ] || { echo "backup-test: KEEP=3 left $$(ls -1d "$$t"/backups/data-* | wc -l | tr -d ' ') copies: $$out"; exit 1; }; } \
		&& { [ -d "$$t/backups/data-20260107-120000" ] && [ -d "$$t/backups/data-20260106-120000" ] && [ ! -e "$$t/backups/data-20260105-120000" ] || { echo "backup-test: not the newest copies were kept"; ls "$$t/backups"; exit 1; }; } \
		&& { [ -f "$$t/backups/pending-20260101-120000.json" ] && [ -d "$$t/backups/other" ] || { echo "backup-test: something else in the backups folder was touched"; exit 1; }; } \
		&& { echo "$$out" | grep -q "5 older copies removed" || { echo "backup-test: the run does not say what it removed: $$out"; exit 1; }; } \
		&& { ! $(MAKE) --no-print-directory backup DATA="$$t/data" BACKUPS="$$t/backups" KEEP=none > /dev/null 2>&1 || { echo "backup-test: KEEP=none was taken"; exit 1; }; } \
		&& { ! $(MAKE) --no-print-directory backup DATA="$$t/nothing" BACKUPS="$$t/backups" > /dev/null 2>&1 || { echo "backup-test: a missing data folder was taken"; exit 1; }; } \
		&& rm -rf "$$t" && echo "backup-test: ok"

##@ Development

.PHONY: test
test: backup-test ## Run the unit tests of all modules and tools: JS with node:test, PHP with plain assert scripts (throwaway containers, nothing on the host)
	docker run --rm -v "$(CURDIR)/modules:/app" -w /app $(NODE_IMAGE) node --test --test-reporter=spec stammbuch/tests/*.test.js stammbaum/tests/*.test.js zahlen/tests/*.test.js geschichten/tests/*.test.js personen/tests/*.test.js aufgaben/tests/*.test.js dokumente/tests/*.test.js
	@# the PHP tests run in the webtrees image itself: the same PHP, no extra dependencies
	@for t in modules/*/tests/*Test.php; do \
		docker run --rm --entrypoint php -v "$(CURDIR)/modules:/app:ro" $(WEBTREES_IMAGE) "/app/$${t#modules/}" || exit 1; \
	done
	@for t in tools/tests/*Test.php; do \
		docker run --rm --entrypoint php -v "$(CURDIR)/modules:/app/modules:ro" -v "$(CURDIR)/tools:/app/tools:ro" $(WEBTREES_IMAGE) "/app/$$t" || exit 1; \
	done

# The static export (docs/specs/static-export.md, docs/operations.md): the app for one person as a folder
# that opens without a server, with everyone that person can reach over family links. tools/export.php
# reads the pages inside the container, as a member of the family who is made up for the run; nothing
# is written to the database. It builds the folder in a temporary place of its own inside the container
# and hands it over as one stream: nothing is left in the container, and ./data is never written to.
#
# ZIP=1 writes the export also as one file to pass on, <folder>.zip, which holds it as a folder of
# that name. PASSWORD=1 locks that zip: the password is drawn at random inside the container and written
# to <folder>-passwort.txt, readable by its owner only. It is never printed and never an argument.
# WIDTH and WIDTH_EVIDENCE: how wide a picture is at most (1024 and 1600 pixels without them).
# CONTACT=<an e-mail address>: whom a reader of the export writes to. A task's page then offers to
# hand the task in and to ask about it, and the foot of every page to ask: each opens the reader's
# own mail program. Without it the pages offer no way to write.
# LANGUAGE=<tag>: the language the export is read in (de, es, …: one webtrees has switched on; the
# app's own texts exist in English, German and Spanish). Without it the language the instance shows
# to someone who has chosen none. Only the command line counts: in the environment LANGUAGE belongs
# to the shell.
# TITLE="…": what the pages call the tree, where the instance's own title is not what a reader of
# this export should see (it is in one language; nothing on the instance changes).
#
# The folder is not OUT itself but OUT-<day>-<commit>: the day the export was made and the commit
# of the app that made it (with "-dirty" when the folder held changes that were not committed), so
# that an export says of itself what it is, also when it has been passed on. The same two stand at
# the foot of every page and in the head of the GEDCOM. The zip and the password file carry the name too.
EXPORT_DATE    := $(shell date +%Y-%m-%d)
EXPORT_VERSION ?= $(or $(shell git describe --always --dirty --abbrev=7 2>/dev/null),unversioned)
EXPORT_TO       = $(OUT)-$(EXPORT_DATE)-$(EXPORT_VERSION)
#
# The stream is unpacked beside that folder first (….part) and moved into place when it is whole, so
# a run that fails leaves no half export where one is looked for.
.PHONY: export
export: ## The app for one person as a folder that opens without a server: make export PERSON=I12 OUT=/abs/folder [LANGUAGE=es] [TITLE="…"] [CONTACT=name@example.org] [SCOPE=kin] [ZIP=1 [PASSWORD=1]] [WIDTH=1024] [WIDTH_EVIDENCE=1600]
	@[ -n "$(PERSON)" ] && [ -n "$(OUT)" ] || { echo 'ERROR: make export PERSON=<xref of the person> OUT=</abs/folder> [CONTACT=<an e-mail address>] [ZIP=1 [PASSWORD=1]]' >&2; exit 1; }
	@case "$(OUT)" in /*) ;; *) echo 'ERROR: OUT must be an absolute path' >&2; exit 1 ;; esac
	@[ -z "$(PASSWORD)" ] || [ -n "$(ZIP)" ] || { echo 'ERROR: PASSWORD=1 locks the zip: it needs ZIP=1' >&2; exit 1; }
	@# (an export is a family's data: it does not go where a commit could pick it up, ignored folder or not)
	@d="$(OUT)"; while [ ! -d "$$d" ]; do d=$$(dirname "$$d"); done; \
		! git -C "$$d" rev-parse --is-inside-work-tree > /dev/null 2>&1 \
		|| { echo 'ERROR: $(OUT) lies inside a git repository: an export is written to a folder outside every repository' >&2; exit 1; }
	@[ ! -e "$(EXPORT_TO)" ] || [ -z "$$(find "$(EXPORT_TO)" -mindepth 1 -print -quit)" ] \
		|| { echo 'ERROR: $(EXPORT_TO) holds something already: an export is only written into a folder that is empty or not there' >&2; exit 1; }
	@for f in "$(EXPORT_TO).part" $(if $(ZIP),"$(EXPORT_TO).zip" "$(EXPORT_TO)-passwort.txt"); do \
		[ ! -e "$$f" ] || { echo "ERROR: $$f is there already: move it away first" >&2; exit 1; }; \
	done
	@$(MAKE) --no-print-directory mounts-check
	@mkdir -p "$(EXPORT_TO).part"
	@set -o pipefail; $(DC) exec -T -u www-data webtrees php /opt/familienbuch/export.php familie "$(PERSON)" \
			$(if $(WIDTH),--width=$(WIDTH)) $(if $(WIDTH_EVIDENCE),--width-evidence=$(WIDTH_EVIDENCE)) \
			$(if $(ZIP),"--zip=$(notdir $(EXPORT_TO))") $(if $(PASSWORD),--password) $(if $(CONTACT),"--contact=$(CONTACT)") \
			$(if $(filter command line,$(origin LANGUAGE)),"--language=$(LANGUAGE)") $(if $(TITLE),"--title=$(TITLE)") \
			$(if $(SCOPE),"--scope=$(SCOPE)") --made=$(EXPORT_DATE) "--version=$(EXPORT_VERSION)" $(EXPORT_OPTIONS) \
		| tar -x -C "$(EXPORT_TO).part" \
		|| { find "$(EXPORT_TO).part" -depth -delete; exit 1; }
	@{ [ ! -d "$(EXPORT_TO)" ] || rmdir "$(EXPORT_TO)"; } && mv "$(EXPORT_TO).part/folder" "$(EXPORT_TO)"
	@[ ! -f "$(EXPORT_TO).part/folder.zip" ] || mv "$(EXPORT_TO).part/folder.zip" "$(EXPORT_TO).zip"
	@[ ! -f "$(EXPORT_TO).part/folder-passwort.txt" ] || { mv "$(EXPORT_TO).part/folder-passwort.txt" "$(EXPORT_TO)-passwort.txt" && chmod 600 "$(EXPORT_TO)-passwort.txt"; }
	@rmdir "$(EXPORT_TO).part"
	@echo "The export is in $(EXPORT_TO)$(if $(ZIP), and in $(EXPORT_TO).zip)"
	@[ -z "$(PASSWORD)" ] || echo "The password of the zip is in $(EXPORT_TO)-passwort.txt"

# The static export tried as a whole (docs/specs/static-export.md): the made-up family, with people
# that nothing connects to it, in a throwaway instance of its own (tools/export/test-instance.sh:
# a copy of the app in a temporary folder, its own compose project and port, never this folder's ./data),
# exported and checked (tools/export/test.sh): what the folder holds, that its pages work when they
# are opened from it in Chromium, Firefox and WebKit, that the zip opens with its password only and
# the password is not said, and that the database is to the last row what it was before. Not part
# of `make test`: it starts an instance and browsers and takes a few minutes. Run it before every
# commit that touches the export or a script of a page.
.PHONY: export-test
export-test: ## Export the made-up family from a throwaway instance and check the folder (docs/specs/static-export.md)
	@NODE_IMAGE=$(NODE_IMAGE) WEBTREES_IMAGE=$(WEBTREES_IMAGE) BROWSER_IMAGE=$(BROWSER_IMAGE) PLAYWRIGHT_VERSION=$(PLAYWRIGHT_VERSION) \
		tools/export/test-instance.sh tools/export/test.sh

##@ Inspect

.PHONY: logs
logs: ## Follow logs
	$(DC) logs --tail=50 -f

.PHONY: shell
shell: ## Shell into the container
	$(DC) exec webtrees sh

# The targets below were German until 2026-12-23. Each old name says its new one and stops, so that a command
# from an older note (or a research folder that was not updated) does not do something else or nothing.
RENAMED_TARGETS := orte-import:places-import vorschlaege-melden:suggestions-notify aufgaben-check:tasks-check \
	geschichten-check:stories-check geschichten-import:stories-import
define renamed_target
.PHONY: $(1)
$(1):
	@echo 'ERROR: make $(1) is now make $(2)' >&2; exit 1
endef
$(foreach r,$(RENAMED_TARGETS),$(eval $(call renamed_target,$(word 1,$(subst :, ,$(r))),$(word 2,$(subst :, ,$(r))))))
