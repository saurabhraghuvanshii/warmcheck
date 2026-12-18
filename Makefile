# Used by `sam build` for ApiFunction (template.yaml: BuildMethod: makefile).
# SAM copies the project to a scratch folder, runs this target there, and
# packages whatever ends up in $(ARTIFACTS_DIR).

.PHONY: build-ApiFunction build

# `make build` is `sam build` with the project's own esbuild on the PATH.
# SAM's esbuild step for TickFunction only installs production dependencies,
# so it can't find esbuild (a dev dependency) unless it is on the PATH.
build:
	PATH="$(CURDIR)/node_modules/.bin:$$PATH" sam build

build-ApiFunction:
	npm ci --no-audit --no-fund
	npm run build
	# Next's standalone output: server.js, the traced node_modules and .next/.
	cp -R .next/standalone/. "$(ARTIFACTS_DIR)"
	# Static assets are not part of the standalone output; the server serves them.
	mkdir -p "$(ARTIFACTS_DIR)/.next"
	cp -R .next/static "$(ARTIFACTS_DIR)/.next/static"
	if [ -d public ]; then cp -R public "$(ARTIFACTS_DIR)/public"; fi
	# The Lambda file system is read-only except /tmp.
	rm -rf "$(ARTIFACTS_DIR)/.next/cache"
	ln -s /tmp/cache "$(ARTIFACTS_DIR)/.next/cache"
	cp run.sh "$(ARTIFACTS_DIR)/run.sh"
	chmod +x "$(ARTIFACTS_DIR)/run.sh"
