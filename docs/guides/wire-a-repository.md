# Wire a repository

You will have a repository that checks every pull request, and publishes or deploys by
itself. Count one `Makefile`, and one small file for each thing you want.

## Before you start

Write a `Makefile` with three targets, whatever your language:

```make
build:
	npx tsc
lint:
	npx eslint .
test:
	npx vitest run
```

Two more are read when they exist: `mutation`, run after the tests, and
`node_modules/.install` (or `node_modules`), used to install so that `make build` does not
install again. Without one, the lockfile decides (`npm ci` for `package-lock.json`).

Make `lint`, `test` and `mutation` depend on `build` when they read its output.
Check calls `make build` once. The later calls pass `-o build` so GNU Make reuses
that output within the same job. Keep it intact through the last test. If a
target needs a different build, give that prerequisite a separate name.
Local calls such as `make test` still build their own prerequisites.

In every example, `<full-commit-sha>` is a commit of this repository's `main` whose
Self-test is green. [Pin it once](#pin-the-pipeline), the same everywhere.

## Check every change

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
```

Open a pull request: a job named `Check / Check` appears on it. If your tests open a real
browser, add `with: { browsers: true }` to install Chromium Headless Shell
and the system libraries used by Playwright's default headless launch. A suite
that opens a visible window or uses the full `chromium` channel must also run
`npx playwright install chromium` in its own setup before the first launch.

## Publish a package to npm

A GitHub Release starts it. Give it the same options as your Check, so that both run the
same tests:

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

If the root is private and the build assembles a package elsewhere, give the job
`with: { package-directory: .artifacts/package }`. The build still runs from the root.
Check the assembled manifest and match its version to the release tag.

On npmjs.com, the package's owner names this file once as its trusted publisher. Keep the
name `publish.yaml`: npm trusts that exact name, and renaming the file stops publishing.

When it worked, the run's page shows `✅ Published` with a link to the version.

## Deploy an app

This part needs access to the cluster of
[studio-infrastructure](https://github.com/jterrazz/studio-infrastructure).

1. **Describe the app** in a folder it owns:

    ```text
    .infrastructure/
    ├─ manifest.yaml
    └─ telemetry/
       ├─ dashboards/<kind>.json
       └─ alerts/<name>.yaml
    ```

    Each environment of the manifest says `deploy: push` or `deploy: release`. The
    [manifest chart](https://github.com/jterrazz/studio-infrastructure/blob/main/src/kubernetes/charts/manifest/README.md)
    explains every section. The `smoke` block of a route is what Verify calls after a
    rollout.

2. **Create the GitHub environments first**, one per environment of the manifest. For
   `prod`, that follows `main`:

    ```sh
    gh api -X PUT repos/jterrazz/<repo>/environments/prod \
      -F 'deployment_branch_policy[protected_branches]=false' \
      -F 'deployment_branch_policy[custom_branch_policies]=true'
    gh api -X POST \
      repos/jterrazz/<repo>/environments/prod/deployment-branch-policies \
      -f name=main -f type=branch
    ```

    For `deploy: release`, allow the tag pattern `v*` as well as `main`, which its weekly
    rebuild runs from. Do not skip this step: a job that names a missing environment
    creates it with no rule at all, and any branch could then use it.

3. **Add the workflow.** `image-name` must equal `identity.name` in the manifest, or the
   run stops at Plan:

    ```yaml
    # .github/workflows/deploy.yaml
    name: Deploy
    run-name: Deploy ${{ github.ref_name }} · ${{ github.event_name == 'schedule' && 'weekly rebuild' || github.event_name == 'workflow_dispatch' && format('manual run by {0}', github.triggering_actor) || format('push by {0}', github.triggering_actor) }}

    on:
        push:
            branches: [main]
            tags: ['v*'] # only when an environment is `deploy: release`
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

    Pick another minute than your other apps, so they do not all rebuild at once.

4. **Keep Check on pull requests only.** Remove `push` from its file: Deploy already
   checks each commit of `main`.

5. **Merge.** The run ends on `Verified deployments: 1`.

For several apps in one repository, point `dockerfile:` and `manifest:` at each app's
folder, and limit its push with `paths:`. The build still starts from the root.

No `Dockerfile` yet? [Compile with Bun](compile-with-bun.md) does without.

### Keep its base image fresh

A tag such as `node:24-alpine` takes its fixes at the weekly rebuild. An exact version, such as
`caddy:2.10.2`, needs Renovate to move it:

```json
{
    "$schema": "https://docs.renovatebot.com/renovate-schema.json",
    "extends": ["github>jterrazz/studio-actions//renovate/apps"]
}
```

A fix for a known flaw opens at once, without waiting for the week.
[`renovate/apps.json`](../../renovate/apps.json) says what it merges by itself.

## Hear about a failure on main

Add a job after your required checks. It calls [Warn](../../.github/workflows/warn.yaml) only on
a failed run of `main`. Set `needs` to the job that decides the verdict and use the same release
as your other shared workflows.

```yaml
  warn:
    needs: check
    if: failure() && github.ref == 'refs/heads/main' && github.event_name != 'pull_request'
    permissions:
      id-token: write
    uses: jterrazz/studio-actions/.github/workflows/warn.yaml@<commit>
    with:
      failed: true
```

Slack then receives `CI · my-app · Deploy failed on main.` with a link to the run. A
cancelled run sends nothing.

The job may only ask for `id-token: write`, and never downloads the code that failed: it has
an identity that the failed code must not borrow.

## Make the next run faster

Check keeps `.artifacts/` between runs. Add it to `.gitignore` and point your tools there:

| Tool       | Where to point it                                        |
| ---------- | -------------------------------------------------------- |
| tsc        | `tsBuildInfoFile: ".artifacts/tsc/tsconfig.tsbuildinfo"` |
| vitest     | `cacheDir: '.artifacts/vitest'`                          |
| knip       | `"cacheLocation": ".artifacts/knip"`                     |
| Next.js    | `distDir: '.artifacts/next'`                             |
| cargo      | `CARGO_TARGET_DIR=.artifacts/cargo`                      |
| playwright | `outputDir: '.artifacts/playwright'`                     |

Keep `dist/` out of it. [Why](../concepts/artifacts-cache.md#what-is-left-out-on-purpose).

## Pin the pipeline

Use one full commit for every workflow and action you call here, and move them together in
one pull request. Two different commits would mean two halves of a pipeline nobody tested
together.

## Choose the machine it runs on

By default, jobs run on GitHub's own Arm machines. The repository variable `STUDIO_RUNNER`
changes that for Check and Deploy:

| Value           | Where it runs                                                                    |
| --------------- | -------------------------------------------------------------------------------- |
| Unset           | GitHub's Arm machines                                                            |
| `ubuntu-latest` | GitHub's x64 machines, useful when Arm has an outage                             |
| `studio-vm`     | Your own runner, for a private repository that registered one                    |

A pull request from a fork always stays on GitHub's machines, because it runs code from a
stranger. After a change, start a new run: a waiting job keeps the machine it asked for.
Images are built for Arm in every case.

## Watch something of your own

To check something on a schedule, such as an outside API that may change, write
`watch.yaml`, named Watch, with one job per thing to check. Nothing here is shared for it.

## If it goes wrong

| You see                                              | It means                                    | Do this                                        |
| ---------------------------------------------------- | ------------------------------------------- | ---------------------------------------------- |
| `identity.name (…) differs from …`                   | The manifest and the workflow use two names | Give both the same one                         |
| `… is not granted to my-app`                         | The platform did not give you this address  | Add it in studio-infrastructure, merged first  |
| `each environment names deploy: push or deploy: release` | An environment has no `deploy`, or a typo | Write one of the two                           |
| `No deployment planned`                              | This branch or tag matches no environment   | Nothing, if you expected it                    |
| `Checkout differs from plan`                         | The build did not get the planned commit    | Start a new run                                |

## Next

- [Architecture](../concepts/architecture.md) follows your commit through the run you just started.
- [Workflows](../reference/workflows.md) lists every option you can add under `with:`.
- [Naming](../reference/naming.md) keeps your files recognisable to everyone else.
