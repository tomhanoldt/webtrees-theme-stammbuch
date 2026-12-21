#!make
SHELL := /bin/bash

DC := docker compose

# Runtime for the JS tests only; nothing from it ends up in the repo or the image.
NODE_IMAGE ?= node:22-alpine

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
	@echo "Theme dev: http://localhost:$$(grep '^WEBTREES_PORT=' .env 2>/dev/null | cut -d= -f2 || echo 8081)"

.PHONY: down
down: ## Stop the dev server
	$(DC) down --remove-orphans

.PHONY: restart
restart: down up ## Restart

##@ Data (the research repo builds GEDCOM and media and calls this)

.PHONY: tree-import
tree-import: ## Load a GEDCOM and its media: make tree-import GED=/abs/file.ged MEDIA=/abs/media-dir
	@[ -f "$(GED)" ] || { echo "ERROR: GED=<file> missing" >&2; exit 1; }
	@[ -z "$(MEDIA)" ] || [ -d "$(MEDIA)" ] || { echo "ERROR: MEDIA=$(MEDIA) is no directory" >&2; exit 1; }
	cp "$(GED)" data/familie-import.ged
	@if [ -n "$(MEDIA)" ]; then rsync -a "$(MEDIA)/" data/media/; fi
	$(DC) exec -T -u www-data webtrees php /var/www/webtrees/index.php tree-import familie /var/www/webtrees/data/familie-import.ged

.PHONY: backup
backup: ## Copy ./data to ./backups/data-<timestamp> (stop first for a consistent SQLite copy)
	@mkdir -p backups
	cp -a data "backups/data-$$(date +%Y%m%d-%H%M%S)"
	@ls -1d backups/data-* | tail -1

##@ Development

.PHONY: test
test: ## Run the JS unit tests of all modules (node:test in a throwaway container, no host node needed)
	docker run --rm -v "$(CURDIR)/modules:/app" -w /app $(NODE_IMAGE) node --test --test-reporter=spec stammbaum/tests/*.test.js zahlen/tests/*.test.js

##@ Inspect

.PHONY: logs
logs: ## Follow logs
	$(DC) logs --tail=50 -f

.PHONY: shell
shell: ## Shell into the container
	$(DC) exec webtrees sh
