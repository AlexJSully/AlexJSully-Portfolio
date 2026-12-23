# Entry points for the AI agent tooling in this directory.
#
# Run from the repository root:
#
#   make -f .claude/Makefile check-skills
#   make -f .claude/Makefile test-scripts
#   make -f .claude/Makefile test-skill-scripts
#
# This lives here rather than at the repository root because it contains nothing but
# agent tooling, and the root is the product. Nothing in `npm run validate` or in a
# workflow may invoke any of it. See `rules/repo-independence.md`.

CHECK := .claude/scripts/check-skill-publishability.mjs

.PHONY: help check-skills test-scripts test-skill-scripts

help: ## List the available targets
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  %-24s %s\n", $$1, $$2}'

check-skills: ## Validate every skill against the Agent Skills spec, each published half against the isolation rules, and the plugin marketplace
	@node $(CHECK)

test-scripts: ## Run the tests for the scripts in .claude/scripts/
	@node --test '.claude/scripts/*.test.mjs'

# These tests drive the headless browser that `create-pr-artifacts.mjs setup --yes` downloads once.
test-skill-scripts: ## Run the tests for the scripts bundled in .claude/skills/create-pr-artifacts/
	@node --test '.claude/skills/create-pr-artifacts/**/*.test.mjs'
