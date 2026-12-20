.PHONY: up down logs shell

up: ## Start webtrees dev server on port 8081
	docker compose up -d

down: ## Stop
	docker compose down

logs: ## Follow logs
	docker compose logs -f

shell: ## Shell into the container
	docker compose exec webtrees sh
