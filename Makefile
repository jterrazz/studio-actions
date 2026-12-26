.PHONY: build lint test

# invariant: Check's make interface is build, lint and test, and Self-test's dry Deploy runs that
# Check on this repository: nothing here compiles, so build only says so.
build:
	@echo "build: nothing to build"

# hazard: an unpinned `--package` runs whichever release npx resolves on that machine, and a clean
# tree went red on one older than the content kind; the pin moves when this tree adopts a release.
lint:
	npx --yes --package=@jterrazz/typescript@13.1.0 --package=@jterrazz/documentation@1.2.0 -- typescript check

# invariant: the unit tests Self-test runs; Node alone, no dependency to install.
test:
	node --test tests/*.test.mjs

.PHONY: pin-chart
pin-chart: ## Pin the chart from its immutable source tag
	@./scripts/pin-chart.sh "$(VERSION)"

.PHONY: check check-scripts
check: lint check-scripts test

check-scripts:
	zizmor --offline --pedantic --format github .github/workflows actions
	actionlint .github/workflows/*.yaml
	shellcheck -x -P SCRIPTDIR scripts/*.sh tests/*.sh
