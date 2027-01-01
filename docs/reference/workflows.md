# Workflows

Every option you can write under `with:`, and every report a run leaves behind. The values come
from the files in [`.github/workflows/`](../../.github/workflows).

## Check

`check.yaml`. Every option has a default, so `with:` can be left out.

| Input               | Default                         | What it does                                                         |
| ------------------- | ------------------------------- | -------------------------------------------------------------------- |
| `node-version`      | `24`                            | Installs Node.js. An empty string skips it                           |
| `go-version`        | empty                           | Installs Go                                                          |
| `go-version-file`   | empty                           | Reads the Go version from a file such as `go.mod`. Wins over `go-version` |
| `browsers`          | `false`                         | Installs Chromium Headless Shell for the locked Playwright version   |
| `mutation`          | `true`                          | Runs the `mutation` target, if there is one, on what changed         |
| `dockerfile`        | `Dockerfile`                    | The file the linter reads, if it exists. A warning fails the check   |
| `manifest`          | `.infrastructure/manifest.yaml` | The manifest to render, if it exists                                 |
| `timeout-minutes`   | `30`                            | How long a run may take, in minutes                                  |
| `working-directory` | `.`                             | The folder that holds the `Makefile`                                 |

`grants` also exists, for the tests of this repository alone.

With `browsers` enabled on a self-hosted runner, Check asks Playwright whether the
image already has all the required system packages. Only an explicit confirmation
skips the package manager. A missing package, an unfamiliar answer or a timeout
runs the usual installation with retries. GitHub-hosted jobs install them directly.

### How dependencies are installed

The first line that matches your repository is used:

| It has                                         | Command                                  |
| ---------------------------------------------- | ---------------------------------------- |
| A `node_modules/.install` target in `Makefile` | `make node_modules/.install`             |
| A `node_modules` target in `Makefile`          | `make node_modules`                      |
| `bun.lock`                                     | `bun install --frozen-lockfile`          |
| `pnpm-lock.yaml`                               | `corepack pnpm install --frozen-lockfile` |
| `package-lock.json`                            | `npm ci`                                 |

With a `bun.lock`, Bun itself is installed when `package.json` names it in `packageManager`,
for example `bun@1.5.0`.

## Deploy

`deploy.yaml`. The caller grants `contents: read` and `id-token: write`.

| Input                       | Default                         | What it does                                                             |
| --------------------------- | ------------------------------- | ------------------------------------------------------------------------ |
| `image-name`                | required                        | The app's name. Must equal `identity.name` in the manifest               |
| `manifest`                  | `.infrastructure/manifest.yaml` | The app's manifest. `telemetry/` beside it holds dashboards and alerts   |
| `dockerfile`                | `Dockerfile`                    | What to build, from the root of the repository                           |
| `timeout`                   | `5m`                            | How long Helm waits. A first deploy also waits for its certificate       |
| `node-version`              | `24`                            | As in Check                                                              |
| `browsers`                  | `false`                         | As in Check                                                              |
| `mutation`                  | `false`                         | As in Check, off here because the pull request measured it               |
| `restore-release`           | empty                           | Rebuilds the current release                                             |
| `tailscale-environment-tag` | `tag:ci-deploy`                 | The network tag of the Deploy job. No other value is accepted            |

`restore-release` takes the newest version tag and its commit, as `v1.4.0@<full-commit-sha>`. It
works only in a run started by hand on `main`, and refuses any older tag.

### Compile with Bun

These replace `dockerfile`. [The guide](../guides/compile-with-bun.md) shows them at work.

| Input          | Default    | What it does                                                       |
| -------------- | ---------- | ------------------------------------------------------------------ |
| `bun-entry`    | empty      | The source file to compile, or `astro`. Empty builds `dockerfile`  |
| `bun-health`   | `/healthz` | The path that must answer 2xx                                      |
| `bun-trim`     | `true`     | Removes the parts of Bun the app does not use                      |
| `bun-bytecode` | `false`    | Compiles the code in advance                                       |
| `bun-content`  | empty      | A folder to copy beside the executable                             |

## Publish

`publish-npm.yaml`. The caller grants `contents: read` and `id-token: write`.

| Input          | Default | What it does                      |
| -------------- | ------- | --------------------------------- |
| `node-version` | `24`    | Installs Node.js                  |
| `browsers`     | `false` | As in Check, and the same as yours |
| `package-directory` | `.` | Folder containing the final package after `make build` |

For a subdirectory, use the package version as the release tag, with an optional leading
`v`. The directory must resolve inside the checkout and own a publishable `package.json`.
Both repository visibilities use npm trusted publishing. Public repositories attach
[provenance](https://docs.npmjs.com/trusted-publishers/). npm omits it for private sources.

## Reports

Each job leaves a JSON file among the run's artifacts. Summary reads them all, and so can you
when it says `Delivery incomplete`.

| Artifact                 | It holds                                                    | Kept    |
| ------------------------ | ----------------------------------------------------------- | ------- |
| `plan`                   | The builds, the deployments, the environments left alone    | 7 days  |
| `check`                  | Each pass, its outcome and its duration                     | 7 days  |
| `check-deploy-<attempt>` | The same, for the Check of a Deploy                         | 7 days  |
| `build-<7>`              | The image, its digest, its size, the size before, its base  | 7 days  |
| `scan-<7>`               | Each flaw found, and the version that fixes it              | 7 days  |
| `deploy-<env>`           | What was rolled out, and where                              | 7 days  |
| `verify-<env>`           | Copies ready, each address called, the alias moved          | 7 days  |
| `proof-sha-<7>`          | The inventory, the build record and their signature         | 30 days |
| `stage-sha-<7>`          | The chart and the digest, handed from Build to Deploy       | 1 day   |

`<7>` is the first seven characters of the commit.
