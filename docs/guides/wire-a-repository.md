# Wiring a repository

A repository carries a `Makefile` and one small file per family it uses, and
inherits the whole pipeline from here: a change made once reaches every
repository.

Five rules hold everywhere:

- The `Makefile` exposes `build`, `lint` and `test`, whatever the toolchain.
  A `mutation` target, where there is one, runs after them. A
  `node_modules/.install` (or `node_modules`) target, where there is one, is
  how the check installs.
- Node.js 24 unless the caller says otherwise; `node-version: ''` skips it.
- No secret is stored: a deploying or publishing job grants
  `permissions: { contents: read, id-token: write }`, and every service takes
  that OIDC token ([secrets](../reference/secrets.md)).
- Build and tool state goes under `.artifacts/<tool>/`, gitignored: that is
  the whole opt-in to the CI cache ([the cache](../concepts/artifacts-cache.md)).
- The files and jobs are named as [Naming](../reference/naming.md) says.

## Runner selection

Check and Deploy read the repository variable `STUDIO_RUNNER`. Leave it
unset for hosted Arm. Only a private repository with its own registered
runners can select `studio-vm`. Fork pull requests stay hosted. Set the
variable to `ubuntu-latest` and start a fresh run for hosted x64 recovery.
A queued job keeps its original labels. Every image still targets Arm.

## A library or a tool

```yaml
# .github/workflows/check.yaml
name: Check

on:
    push:
        branches: [main]
    pull_request:
        branches: [main]

jobs:
    check:
        name: Check
        uses: jterrazz/studio-actions/.github/workflows/check.yaml@<full-commit-sha>
        # with: { browsers: true } provisions chromium for specification.website() suites
```

An npm package adds its Publish, which a GitHub Release starts. It passes
the same inputs its Check passes, so the publish gate runs the suite the push
gate ran:

```yaml
# .github/workflows/publish.yaml
name: Publish
run-name: Publish ${{ github.event.release.tag_name }}

on:
    release:
        types: [created]

jobs:
    publish:
        name: Publish
        permissions:
            contents: read
            id-token: write
        uses: jterrazz/studio-actions/.github/workflows/publish-npm.yaml@<full-commit-sha>
```

npm's trusted publisher, configured once on npmjs.com by the package's
owner, names this file: renaming it stops publishing until the trusted
publisher names the new one. A Go
tool's Publish runs on `push: { tags: ['v*'] }` with `contents: write` and
calls `publish-go.yaml` with `binary-name` and `build-path`.

## A Docker app deployed to the cluster

Check runs on pull requests only: a push to `main` is the release, and
Deploy checks that commit beside the build.

```yaml
# .github/workflows/deploy.yaml
name: Deploy
run-name: Deploy ${{ github.ref_name }} · ${{ github.event_name == 'schedule' && 'weekly rebuild' || github.event_name == 'workflow_dispatch' && format('manual run by {0}', github.triggering_actor) || format('push by {0}', github.triggering_actor) }}

on:
    push:
        branches: [main]
        tags: ['v*'] # only when an environment is `deploy: release`
    # value: the weekly rebuild, so an untouched app still takes its base image's patches.
    schedule:
        - cron: '20 4 * * 0'
    workflow_dispatch:

jobs:
    deploy:
        name: Deploy
        permissions:
            contents: read
            id-token: write
        uses: jterrazz/studio-actions/.github/workflows/deploy.yaml@<full-commit-sha>
        with:
            image-name: my-app
```

`image-name` must equal the manifest's `identity.name`, or the run stops at
Plan. The app owns its folder `.infrastructure/`:

```text
.infrastructure/
  manifest.yaml                        the deploy contract, one file
  telemetry/dashboards/<kind>.json     Grafana dashboards, one per file
  telemetry/alerts/<name>.yaml         Grafana rule groups, one per file
```

The manifest carries a `deploy:` (`push` or `release`) on every environment.
Its schema and what each section
renders are `studio-infrastructure`'s [manifest chart](https://github.com/jterrazz/studio-infrastructure/blob/main/src/kubernetes/charts/manifest/README.md).
Check renders it on every pull request and Plan before every build, and
checks every host it routes against the hosts `studio-infrastructure` grants
the app (`applications`), so a manifest the chart or the grants refuse
never reaches the cluster
([the manifest](../concepts/architecture.md#the-manifest)).
Each route's `smoke` block there is what Verify probes after a rollout.

Each environment of the manifest is also a GitHub environment of the
repository (`shared` for a shared app), and its deployment branch policy is
the gate on who deploys: `main` alone for a `deploy: push` one, `main` and
the tag pattern `v*` for a `deploy: release` one, since its weekly rebuild
runs from `main`. Create it before the first deploy; a Deploy job naming a
missing environment creates it with no policy at all, and an environment
with no policy lets any branch join the tailnet
([secrets](../reference/secrets.md)):

```sh
gh api -X PUT repos/jterrazz/<repo>/environments/<env> \
  -F 'deployment_branch_policy[protected_branches]=false' \
  -F 'deployment_branch_policy[custom_branch_policies]=true'
gh api -X POST repos/jterrazz/<repo>/environments/<env>/deployment-branch-policies \
  -f name=main -f type=branch
```

Stagger the schedule's minute across apps. The weekly rebuild takes a
floating base tag's patches (`node:24-alpine`) within a week, for about
three runner minutes an app on a private repository's quota; a fix to a
known vulnerability does not wait for it, since Renovate's security lane
opens it at once. An exact tag moves through the Renovate preset beside the
workflows:

```json
{
    "$schema": "https://docs.renovatebot.com/renovate-schema.json",
    "extends": ["github>jterrazz/studio-actions//renovate/apps"]
}
```

[`renovate/apps.json`](../../renovate/apps.json) says what it moves and what
it merges by itself.

## Compiling a service or site

Add these inputs to the Deploy call. The action supplies the Dockerfile and
Bun 1.5.0. Keep one root lock (`bun.lock` or `package-lock.json`) and a
`.dockerignore` excluding local environment files, dependencies, generated
output and Git metadata. The frozen install runs in a Linux arm64 builder.

```yaml
with:
    image-name: example
    bun-entry: src/server.ts
    bun-health: /ready
    bun-bytecode: true
```

The service imports its dependencies directly. Use `@jterrazz/telemetry/register`
before the app and wrap HTTP and database operations explicitly. The probe
starts the exact digest on a read-only filesystem with no external network,
credentials or capabilities. Serve the health path on port 3000 with a 2xx
response. The deployment manifest must also enable a read-only root.
A service requiring migrations, workers or generated native code can keep
its own Dockerfile. The scanner recognizes a root Bun lock and explicit
compile commands there.

For Astro 7, set `bun-entry: astro`, `bun-bytecode: true` and
`bun-health: /`. The build reads the project's Astro config, substitutes
the fetch adapter and resolves the server entry from the build config.
Prerendered pages, fonts, scripts and images become file imports in the
executable. Exact public paths and both HTML layouts resolve before SSR.
The adapter passes unmatched routes to Astro, including custom error pages.
No launch-time extraction or writable `/tmp` is needed. A private content
tree read through the filesystem, such as signed articles, can accompany
the executable with `bun-content: content`. It keeps its relative path under
`/app` and stays outside the public file index. Include only publishable data.

Qualify dynamic image processing, site-specific build steps, redirects,
cookies, CSP and SSR routes in the consuming project. Test the home page,
a prerender, an asset and a missing route on the final image. A custom build
can use the same adapter by copying the pinned `actions/build-image/bun`
directory as `studio-bun` and running `node studio-bun/astro.mjs` before
compiling the generated `studio-site.mjs`.

## Pinning the pipeline

Use the full commit SHA of a green Self-test for every shared action and
workflow in a repository. Update all references together in a pull request.
When the cluster is rebuilt, refresh the public server CA from the node
console in `actions/connect-cluster/server-ca.crt` before updating callers.

## A probe of its own

A scheduled probe (an upstream drift, a platform contract) is `watch.yaml`,
named Watch, one job per probe. It is the repository's own: no shared
workflow serves it.

## Caching the build

CI restores and saves `.artifacts/` around the check. A repository benefits
by writing its tool state there and nowhere else:

| Tool       | Where to point it                                        |
| ---------- | -------------------------------------------------------- |
| tsc        | `tsBuildInfoFile: ".artifacts/tsc/tsconfig.tsbuildinfo"` |
| vitest     | `cacheDir: '.artifacts/vitest'`                          |
| knip       | `"cacheLocation": ".artifacts/knip"`                     |
| Next.js    | `distDir: '.artifacts/next'`                             |
| cargo      | `CARGO_TARGET_DIR=.artifacts/cargo`                      |
| playwright | `outputDir: '.artifacts/playwright'`                     |

`dist/` stays out: a release ships what the commit says.
