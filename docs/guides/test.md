# Testing

A change is proven here, at its own commit, before `@main` hands it to every
repository. `.github/workflows/self-test.yaml` (Self-test) runs on every
push and pull request, and calls each action by its `./` path and the shared
Check workflow by its own, so what runs is the change itself, not `main`'s
copy.

## What Self-test proves

| Job                              | Proves                                                                                                         |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Docs                             | `make lint`: the manual's layout, prose and links, every comment's kind, the names and the secrets             |
| Scripts                          | actionlint over the workflows, shellcheck over `scripts/` and `tests/`, the unit tests, and `plan-deploy` on a fixture manifest |
| Manifest · fixtures              | `tests/chart.sh`: the source tag packages to the pinned digest, and Build's check takes the honest archive only, a file planted at any depth, changed or missing, a link and a path leaving the chart refused; `render-manifest` on the passing fixture's manifest; `tests/manifests.sh`: its dashboard, rule group and `files` source are in the render, and every unit of `tests/fixtures/units/` is refused in words that name its fault, a host `tests/fixtures/grants.yaml` does not grant included; the deploy context `deployer/context.sh` in the pinned chart writes |
| Deploy · dry run                 | `deploy-docker.yaml` itself, loaded whole at this commit, on a fixture whose one environment deploys on a tag: Plan renders and plans nothing, Check runs this repository's `make build`, `lint` and `test` |
| Expect the dry Deploy to deploy nothing | read from the run's jobs: Plan and Check passed, and no Build, Scan, Deploy or Verify ran |
| Workflow / Check                 | the shared `check.yaml` itself, called at this commit: it fetches its own pipeline beside the workspace and runs the check, Manifest pass included, as it does in a caller |
| Check · passing fixture          | `actions/check` on `tests/fixtures/projects/passing`: every pass recorded green, hadolint's warning as a note, the manifest rendered, mutation run |
| Check · failing fixture          | the same action on a project whose lint fails: the report names Lint failed, with the passes the toolchain's verdict line lists, and the passes after it not run |
| Expect the failing fixture to fail | the failing fixture's Check step really failed, read from its outcome, while its job stays green            |
| Scan · known-vulnerable image    | `scan-image` on an image holding lodash 4.17.11 (a critical with a fix): reporting warns and passes, enforcing fails, a `.trivyignore.yaml` exception lets it through |

The unit tests (`node --test tests/*.test.mjs`, no dependency to install)
cover three decisions:

- **The registry account** for curl and Helm, with a complete push
  pair, empty fields and missing keys.
- **The plan**, over the manifests in `tests/fixtures/manifests/`: a push, a
  `v*` tag, the weekly schedule (both builds, and one when `main` is the newest
  tag), a tag with no release environment, a dispatch on a branch (nothing
  deploys) and on a default branch not named `main`, a shared
  app, and an environment naming neither `deploy` value.
- **The summary**, over the reports in `tests/fixtures/reports/`: a deployed
  run (title, commit line, environments, checks, image, release hint), a run
  blocked at each stage (Plan with no report at all, Check naming what failed
  inside the pass, Build, Scan, Deploy, Verify naming the probe), a cancelled
  run, a superseded Verify, plus the checks report the action writes.

Run them on a laptop with `make test`; `make lint` needs
Node alone. The Manifest gate runs there too, with a helm and a scratch
directory named: `HELM=$(command -v helm) RUNNER_TEMP=$(mktemp -d) tests/manifests.sh`.

## What Self-test cannot prove

A Deploy needs the tailnet, the registry and the cluster, which only a
caller's identity is trusted with, on `main` or a `v*` tag. So the jobs of
`deploy-docker.yaml` that connect are proven by their parts here, the
workflow as a whole by the dry run (it loads, plans and checks), and a
deploy by a real run:

1. Land the action change with its Self-test green.
2. Run one app's Deploy by hand, `gh workflow run deploy.yaml -R jterrazz/<app>`,
   and read its summary; the job log holds the same Markdown under
   "Summary (Markdown)".
3. Then let the other apps' next pushes or the weekly rebuild take it.

A change to a shared workflow's own YAML (its jobs, needs, matrix or
concurrency) is checked by actionlint here and executed only in a caller.
Pointing one caller's `uses:` at a branch instead of `@main` runs the whole
pipeline of that branch, its actions and scripts included, before `main` has
it: a pull request's Check proves a branch that way, and a Deploy from the
caller's `main` proves the rest.

## The cost of being wrong

Every caller references `@main`. A broken shared workflow lands on every
repository's next run at once: revert the commit, and the next run of each
caller is healed. A caller that cannot wait writes the last good commit
after `@`, which pins every action with it.
