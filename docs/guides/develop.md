# Change the pipeline

Find the file to open, keep the rules that hold the pipeline together, and know what must
move at the same time. Nothing you merge here reaches a repository until it moves its pin.

## Start on your machine

Clone the repository. You need Node.js alone:

```sh
make test
make lint
```

The first runs the unit tests. The second downloads the checker, then reads these pages, the comments and the names. For
the workflows and shell scripts, install `zizmor`, [Actionlint 1.17.1](https://github.com/kjanat/actionlint/releases/tag/v1.17.1)
and `shellcheck`, then run
`make check`, which does everything.

## Which file to open

| To change                                        | Open                                                                          |
| ------------------------------------------------ | ----------------------------------------------------------------------------- |
| What a check runs, installs or records           | `actions/check/action.yaml`, `scripts/{gate,install,mutation,hadolint}.sh`    |
| Which pull requests skip the check               | `scripts/changes.sh`                                                          |
| What a Deploy builds, and where it goes          | `scripts/plan.mjs`                                                            |
| The order of its jobs                            | `.github/workflows/deploy.yaml`                                               |
| One step of it                                   | `build-image`, `scan-image`, `deploy-app`, `verify-app` or `prune-images`, in `actions/` |
| How an environment is rolled out                 | `scripts/rollout.sh`, `scripts/stage.sh`                                      |
| How a manifest is judged                         | `scripts/manifest.sh`, and `deployer/context.sh` in the chart                 |
| Which chart the apps use                         | `chart.lock`                                                                  |
| The verdict at the end                           | `scripts/summary.mjs`                                                         |
| `npm publish`                                    | `.github/workflows/publish-npm.yaml`, `actions/publish-npm`, `scripts/publish-npm.sh` |
| How a job reaches the infrastructure             | `actions/connect-infra`, `actions/connect-cluster`                            |

## Six rules, and what breaks without them

- **A workflow calls its actions with `$/actions/…`.** GitHub then takes them from the
  workflow's own commit. A fixed branch would mix two versions.
- **A shared workflow never calls another.** The names pile up, and a job shows as
  "deploy / Check / Check". What they share goes in an action.
- **An action never calls another action of this repository.** It has no safe way to name it:
  `@main` would run the code of `main` inside the branch you are testing. The job calls them one
  after the other.
- **The logic is in a script**, in `scripts/`. A unit test can run a script, not a block of YAML.
  The action finds it with `$GITHUB_ACTION_PATH/../../scripts/…`.
- **An option is an input, never a skipped step.** A run then lists only what happened.
- **A tool is a binary with a checksum** (Trivy, hadolint, actionlint, helm), and a third-party
  action is pinned to a commit. A tag can be rewritten by whoever takes over its repository.

A job passes its facts on as a JSON report that Summary reads. Job outputs carry only what a
later job needs to decide whether to run.

## Say why in the comment

When a step looks odd, a comment gives the constraint behind it. It opens with its kind, and
`make lint` checks that:

| Word         | It introduces                               |
| ------------ | ------------------------------------------- |
| `invariant:` | What must stay true                         |
| `hazard:`    | What goes wrong if you change it carelessly |
| `outside:`   | A fact about someone else's tool            |
| `value:`     | Why this number, or this trade              |

Good models: why Buildx uses `network=host` (`actions/build-image`), why Trivy is a binary
(`actions/scan-image`). A step whose name says it all needs none.

## Move to a new chart

Once studio-infrastructure has published `manifest-v<version>`:

```sh
make pin-chart VERSION=8.4.1
```

It downloads that version, checks its digest, and rewrites `chart.lock`. The version and the
digest always move together: one without the other fails every run. You need `helm` and `yq`.

## Move these together

- **A page you rename** is also named in `docs/README.md`, `CLAUDE.md` and
  `skills/studio-workflows/SKILL.md`.
- **A report whose shape changes** needs its tests: missing and duplicate reports in
  `tests/summary.test.mjs`, digests that differ in `tests/delivery.test.mjs`.
- **The Helm version** in `scripts/helm.sh`: Renovate moves the version, you copy the checksums.
- **The cluster's public certificate**, `actions/connect-cluster/server-ca.crt`, after the cluster
  is rebuilt. Take it from the node itself, before any caller moves its pin.

## Next

- [Test](test.md) says what proves your change, and how it reaches the first app.
- [Actions](../reference/actions.md) lists what each building block does.
