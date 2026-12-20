#!make
SHELL := /bin/bash

RESEARCH := ../research/server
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
setup: ## Create .env from the research repo (if missing)
	@if [ -f .env ]; then echo ".env exists."; \
	elif [ -f $(RESEARCH)/.env ]; then cp $(RESEARCH)/.env .env && echo "Copied .env from research."; \
	else echo "ERROR: no .env found." >&2; exit 1; fi

.PHONY: up
up: setup ## Start the dev server (port 8081)
	$(DC) up -d --remove-orphans
	@echo "Theme dev: http://localhost:$$(grep '^WEBTREES_PORT=' .env 2>/dev/null | cut -d= -f2 || echo 8081)"

.PHONY: down
down: ## Stop the dev server
	$(DC) down --remove-orphans

.PHONY: restart
restart: down up ## Restart

##@ Data (delegates to the research repo)

.PHONY: import
import: ## Re-import GEDCOM and media (runs in research server)
	$(MAKE) -C $(RESEARCH) import

.PHONY: media
media: ## Sync media files (runs in research server)
	$(MAKE) -C $(RESEARCH) media

##@ Development

.PHONY: test
test: ## Run the JS unit tests of all modules (node:test in a throwaway container, no host node needed)
	docker run --rm -v "$(CURDIR)/modules:/app" -w /app $(NODE_IMAGE) node --test --test-reporter=spec stammbaum-lupe/tests/*.test.js myTheme/tests/*.test.js

##@ Inspect

.PHONY: logs
logs: ## Follow logs
	$(DC) logs --tail=50 -f

.PHONY: shell
shell: ## Shell into the container
	$(DC) exec webtrees sh
