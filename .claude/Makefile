# Entry points for the AI agent tooling in this directory.
#
# Run from the repository root:
#
#   make -f .claude/Makefile check-skills
#   make -f .claude/Makefile test-scripts
#   make -f .claude/Makefile test-skill-scripts
#   make -f .claude/Makefile scan-secrets
#   make -f .claude/Makefile scan-packages
#
# This lives here rather than at the repository root because it contains nothing but
# agent tooling, and the root is the product. Nothing in `npm run validate` or in a
# workflow may invoke any of it. See `rules/repo-independence.md`.

CHECK := .claude/scripts/check-skill-publishability.mjs

.PHONY: help check-skills test-scripts test-skill-scripts scan-secrets scan-packages

help: ## List the available targets
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  %-24s %s\n", $$1, $$2}'

check-skills: ## Validate every skill against the Agent Skills spec, each published half against the isolation rules, and the plugin marketplace
	@node $(CHECK)

test-scripts: ## Run the tests for the scripts in .claude/scripts/
	@node --test '.claude/scripts/*.test.mjs'

# These tests drive the headless browser that `create-pr-artifacts.mjs setup --yes` downloads once. Each test file can open
# several browsers, so only a few files run at a time.
test-skill-scripts: ## Run the tests for the scripts bundled in .claude/skills/create-pr-artifacts/
	@node --test --test-concurrency=4 '.claude/skills/create-pr-artifacts/**/*.test.mjs'

# skills.sh fails a skill holding a string that reads as a credential, a made-up one in a test included. Needs gitleaks.
scan-secrets: ## Search every skill for strings that a secret scanner reads as credentials
	@gitleaks dir .claude/skills --no-banner --redact --verbose

# Run this before a skill ships another version of a package. It needs the network, and no user of a skill runs it.
scan-packages: ## Scan the packages that a skill installs: signatures, known problems, install scripts, licences and age
	@node .claude/scripts/scan-packages.mjs
