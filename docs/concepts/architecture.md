# Architecture

This repository is a catalogue: reusable workflows in `.github/workflows/`,
which every `@jterrazz` repository calls, and the composite actions in
`actions/` they are built from. A workflow is named after the intent of its
run, never after the tool it calls; an action is named verb-object, after
what it does. [Naming](../reference/naming.md) holds the rules.

## Four families

Every workflow a repository carries belongs to one of four families, the
same name in every repository.

| Family  | Caller file    | Runs on                                          | Shared workflow                       |
| ------- | -------------- | ------------------------------------------------ | ------------------------------------- |
| Check   | `check.yaml`   | a pull request; a push to `main` for a library   | `check.yaml`                          |
| Deploy  | `deploy.yaml`  | a push to `main`, a `v*` tag, the weekly rebuild | `deploy.yaml`                  |
| Publish | `publish.yaml` | a GitHub Release (npm) or a `v*` tag (Go)        | `publish-npm.yaml`, `publish-go.yaml` |
| Watch   | `watch.yaml`   | a schedule                                       | none: a probe is the repository's own |

A Docker app has no Check on a push to `main`: its push is its release, and
Deploy checks that commit while it builds the image. A library's push to
`main` is checked by Check, and its Publish checks again.

## The Check

`actions/check` is the whole check, in one composite action, so that every
family runs the same one and no reusable workflow calls another. In order:
it installs the dependencies, then runs `make build`, `make lint`,
hadolint over the Dockerfile when there is one, the render of the app's
manifest when there is one, `make test`, and `make mutation` over the change. The `Makefile` is the whole contract on the
caller's side ([wiring a repository](../guides/wire-a-repository.md)).

Each option is an input, decided inside the action, so the job lists only
what ran: no skipped Playwright or mutation steps. Each pass is recorded
with its outcome and duration, and a pass the toolchain proved from its
cache ("nothing ran") is recorded as cached. Those records become the checks
table, written to the job's summary in a Check run and handed to the Summary
job in a Deploy run.

| Input             | Default      | Effect                                                                                    |
| ----------------- | ------------ | ----------------------------------------------------------------------------------------- |
| `node-version`    | `24`         | Sets Node up with an npm cache; an empty string skips it                                  |
| `go-version`      | empty        | Sets Go up                                                                                |
| `go-version-file` | empty        | Sets Go up from a file such as `go.mod`; wins over `go-version`                           |
| `browsers`        | `false`      | Provisions Playwright chromium, cached by the version the lockfile names                  |
| `mutation`        | `true`       | Runs the `mutation` target, where the Makefile has one, over the change the event carries |
| `dockerfile`      | `Dockerfile` | The file hadolint reads, when it exists; warnings and errors fail the check                            |
| `manifest`        | `.infrastructure/manifest.yaml` | The app's manifest, rendered when it exists ([the manifest](#the-manifest)) |
| `working-directory` | `.`        | The project's directory, where its Makefile is                                            |

**Install** is its own pass. A Makefile that installs through a stamp
(`node_modules/.install`, or a `node_modules` target) installs by that
rule, so the later `make build` finds the stamp fresh and never installs
twice; any other project installs from its lockfile (`npm ci`,
`bun install --frozen-lockfile`). npm's audit and funding notes are silenced
for the whole job: the image scan and Renovate's security lane own that.

What a red check shows:

- **Annotations** are the toolchain's own: `@jterrazz/typescript` 12.2 and
  later writes an `::error` on each finding's file and line, so setup-node's
  problem matchers are dropped and no finding is annotated twice.
- **The checks table** names what failed inside a pass: the toolchain's
  failed passes (`Lint ✗ failed · types`), or Vitest's count of failed tests.

**Mutation** measures the lines a push or a pull request changed, since the
commit the event started from, which is why the caller checks the whole
history out for pull requests and pushes that measure mutation. Check keeps
its job on a pull request confined to root Markdown or the manual. It stops
after classifying the diff. Delivery changes alone skip mutation. A missing
base runs every gate.
A release and a Deploy (unless the app asks with `mutation: true`) leave it
off: the push that brought the commit measured it. A schedule skips Check
altogether: it rebuilds a commit a push already checked, and Scan reads the
new image.

**Concurrency.** A newer Check cancels a pull request's older run, or a
branch push's. A push to `main` is never cancelled: its mutation range is
measured by no later run, so it queues in a group of its own commit.

## The Deploy

`deploy.yaml` builds an app's image and deploys it to the cluster
[jterrazz/studio-infrastructure](https://github.com/jterrazz/studio-infrastructure)
runs, through its manifest chart.

```text
Plan ─┬─ Check ──────────────────────┐
      └─ Build · sha-<7> ─ Scan ──────┴─ Deploy · <env> ─ Verify · <env> ─ Summary
```

- **Plan** first renders the app's manifest (`.infrastructure/manifest.yaml`)
  with the pinned chart, in every environment: a manifest the chart refuses
  stops the run here, before an image is built
  ([the manifest](#the-manifest)). It then reads it:
  each environment names `deploy: push` (every push to `main`) or
  `deploy: release` (a `v*` tag). The weekly schedule rebuilds both: `main`'s
  HEAD for the `push` environments and the newest `v*` tag for the `release`
  ones, so a release environment takes its base image's patches though nobody
  tags. Any other ref, a dispatch on a branch, deploys nothing: the cluster
  admits CI from `main` and `v*` tags alone. An environment naming neither
  value fails the run here.
- **Check** runs `actions/check` beside the build: the image builds while the
  tests run, and deploys only if both pass.
- **Build** pushes the image as `sha-<7>`, the commit it was built from, with
  its OCI labels, and records its digest, size and base. It then stages the
  deploy: the manifest chart at the pinned version, taken only when it is
  the chart Plan rendered with, and that digest, as an artifact.
  Its layers come from GitHub's cache, one scope per image, so a push that
  keeps the lockfile skips both `npm ci` layers.
- **Scan** downloads the same stage as Deploy. Both compare its commit to
  the checkout. Trivy reads the image by digest even if its tag has moved.
  Summary requires the scan report to name the exact image Build pushed.
- **Deploy · \<env\>** rolls it out with `helm upgrade --install`, by digest,
  one job per environment, inside the GitHub environment of that name: its
  branch policy decides which refs deploy, and the job's history is the
  environment's. It reads nothing from the registry, only what Build staged.
- **Verify · \<env\>** waits for the rollout, then probes public URLs according to
  their `studio.jterrazz.com/smoke-*` annotations. For a private route it reads
  the Deployment through the Kubernetes API. All replicas must be ready and
  the kubelet probe must cover the route's GET path after prefix removal.
  This checks application readiness. The platform suite checks private TLS
  and routing. Only then does the alias
  (`latest`, or the `v*` tag) move onto the digest, so an image that failed
  its scan, rollout or probes is never `latest`. Old tags are pruned last.
- **Summary** renders the run's one answer, on success and on failure alike.

**Concurrency.** Deploys queue per app and environment and are never
cancelled; GitHub keeps the newest pending one, so a run waiting behind a
deploy gives way to a newer commit. A Verify that finds its namespace already
running a newer digest fails closed and moves no alias. Verify checks the
deployment receipt, every requested replica and every application container.
Summary requires matching build, deploy and verify reports for every planned
target. An empty plan can finish without these reports. Before registry login,
an anonymous TLS request must return the registry challenge (401).

| Input                      | Default                            | Effect                                                            |
| -------------------------- | ---------------------------------- | ----------------------------------------------------------------- |
| `image-name`               | required                           | The app's name: its image, and the manifest's `identity.name`     |
| `manifest`                 | `.infrastructure/manifest.yaml`    | The app's manifest; `telemetry/` beside it holds its dashboards and alert rules |
| `dockerfile`               | `Dockerfile`                       | Built with the repository root as context                         |
| `bun-entry` | empty | Source path or `astro` selects the shared Bun compiler and digest probe |
| `bun-trim`, `bun-bytecode` | `true`, `false` | Independent compilation flags with ESM output |
| `bun-health` | `/healthz` | Path the binary checks on loopback |
| `bun-content` | empty | Private read-only directory preserved beside the binary |
| `timeout`                  | `5m`                               | Helm's wait, headroom for cert-manager on a first deploy          |
| `mutation`                 | `false`                            | Mutation in Check, for an app whose push to `main` is its release |
| `node-version`, `browsers` | `24`, `false`                      | Passed to Check                                                   |

A monorepo app points `dockerfile:` and `manifest:` into its own directory
and scopes its push trigger with `paths:`; the build context stays the root.

### The manifest

An app's deploy contract is one file, `manifest.yaml`, judged by one chart:
`studio-infrastructure`'s `charts/manifest`, whose schema is strict and whose
templates refuse what a schema cannot say (a consumer its provider does not
admit, a volume that leaves the app's directory, a rule file Grafana would
refuse). [`chart.lock`](../../chart.lock) pins it once, as a pair:
the version the registry serves, and the digest of its content, the line
`studio-infrastructure`'s `charts/manifest.digests` records for that version.
The digest covers every file of the packaged chart, at every depth, with
nothing excluded.

- **Before a merge**, Check renders the manifest with the pinned chart, in
  every environment, with what a deploy would hand it and a placeholder
  digest. It needs no identity, so a pull request's run does it too: it
  packages `manifest-v<version>` from the public repository and verifies
  the digest against `chart.lock`.
- **Its hosts are granted**: each host a release routes is checked against
  `applications` in `studio-infrastructure`'s `policy/applications.yaml`
  at `main`, which the cluster's ownership policy enforces at install. This is
  the consumer side of the chart's contract: the platform keeps no copy of an
  app's manifest, so the app's own run is where its manifest meets the
  platform's grants (the self-test's fixtures read a stand-in, `grants`).
- **In a Deploy**, Plan renders it the same way before anything builds.
  Build then pulls the version from the registry and takes it only when its
  digest is the pin (`chart_verify`); an archive holding a link, or a path
  that leaves the chart, is refused before it is digested. Every repository
  pushes to the registry with one account, so a chart is taken for what it
  contains, never for its tag.
- **The deployer's part** is the chart's `deployer/context.sh`,
  the one place it is built, for the render and for the rollout alike: the
  environment, the image by digest, the repository, and the content of
  `telemetry/dashboards/*.json`, `telemetry/alerts/*.yaml` and every
  `files` source beside the manifest.

The apps take a newer chart when the pair moves, in one commit here: nothing
an infrastructure change publishes reaches a deploy before that. The commit
the pin names is an address, not a proof: any commit that packages to the
digest serves, and a docs commit changes no digest. One that does not, or
that GitHub no longer serves, fails every run at its first step. A manifest that writes `context`, `defaults` or `global`, or
keeps a folder an older contract read (`application.yaml`, `dashboards/`,
`alerts/`, `observability/`), is refused.

### The summary

Each expected gate needs one record. Only Install and Mutation can be
disabled for their documented reasons. A cached pass still needs a record.
Check fails on incomplete evidence. Deploy needs its artifact ID unless
a schedule skipped Check. Summary reads that exact artifact separately
from other reports and rejects duplicates before judging delivery.
The required Self-test verdict also checks which jobs ran on a dry Deploy
and whether the change called for a scan.

Every job writes its facts as a JSON report artifact (`plan`, `check`,
`build-<7>`, `scan-<7>`, `deploy-<env>`, `verify-<env>`), and Summary renders
them with the job results into the run's Markdown summary: a title (deployed
where, or blocked at which stage), the commit line, one row per environment
(image, digest, URL, state, the untouched ones too), the checks table, the
image (size against the one it replaces, base, findings, exceptions) and the
Trivy report, folded. When a `release` environment stayed behind, it says
which tag ships the commit. A failure names the stage that blocked and what
to do: the fixable CVEs for a scan, the failed passes for a check; a stage
that failed beside it (Build, beside a red Check) is named too.
[`scripts/summary.mjs`](../../scripts/summary.mjs) is the renderer; its tests
pin the format.

### The scan

For a [compiled image](../guides/wire-a-repository.md#compiling-a-service-or-site),
Scan checks out the same commit, scans the root lock including development
dependencies and appends its results to the scan of the immutable image.
A missing or ambiguous lock, an unreadable graph or an omitted name and
version stops the run. The same exceptions and severity gate cover both.
Trivy converts that combined report to CycloneDX. Cosign binds the inventory
hash to the same digest, provenance, repository, commit and run as before.

A **critical** vulnerability **with a published fix** blocks the deploy; a
critical with no fix and everything rated high
is reported only, since no rebuild could clear it. An exception lives in the
repository's `.trivyignore.yaml`, one entry per CVE with a `statement` and an
`expired_at`. Trivy and hadolint are binaries pinned by version and checksum,
not marketplace actions whose tags can be rewritten.

The gate is enforced since 2026-10-29. It shipped report-only the day
before, when three production images carried criticals, all in the lint
toolchain's Go binaries that npm kept as production dependencies through
optional peers; `@jterrazz/typescript` 12.1.0, `@jterrazz/intelligence` 9.0.1
and `@jterrazz/manifest` 0.6.0 took them out.

## The Publish

`publish-npm.yaml` checks the package (no mutation), then runs
`npm publish --access public --provenance` with the job's OIDC token: npm's
trusted publishing authenticates with it and provenance signs with it. npm
trusts one workflow file per package, by name, so a caller's file keeps the
name its trusted publisher names. The publish step is bounded at 4 minutes:
when the registry degrades, a publish hangs instead of failing.

`publish-go.yaml` checks with Go set up, then cross-compiles `binary-name`
from `build-path` for each `targets` pair into `$RUNNER_TEMP/dist`, stamps
`ldflags` (its `{tag}` becomes the release tag), writes a `checksums.txt` of
the binaries, and uploads them all to a GitHub Release. `go-version-file`
(`go.mod`) replaces `go-version` when set.

## The actions

| Action                                                           | Does                                                                                |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| [`check`](../../actions/check)                                   | The whole check, recorded as a checks table                                         |
| [`render-manifest`](../../actions/render-manifest)               | Renders an app's manifest with the pinned chart, for a repository whose check is its own |
| [`plan-deploy`](../../actions/plan-deploy)                       | Resolves the builds and deployments of a Deploy run                                 |
| [`notify-failure`](../../actions/notify-failure) | Reads the warning webhook over OIDC and links a failed main run directly in Slack |
| [`connect-infra`](../../actions/connect-infra)                   | Reads the registry account from Infisical, joins Tailscale, logs in to the registry |
| [`connect-cluster`](../../actions/connect-cluster)               | Points kubectl and helm at the cluster as the job's GitHub OIDC identity            |
| [`build-image`](../../actions/build-image)                       | Builds and pushes `sha-<7>` with Buildx on the runner's tailnet                     |
| [`scan-image`](../../actions/scan-image)                         | Scans an image with Trivy                                                           |
| [`stage-deploy`](../../actions/stage-deploy)                     | Hands Deploy the manifest chart and the image's digest, so it needs no registry account |
| [`deploy-app`](../../actions/deploy-app)                         | Creates the namespace the app owns, then `helm upgrade --install` of its manifest, by digest |
| [`verify-app`](../../actions/verify-app)                         | Waits for the rollout, probes the routes, moves the alias                           |
| [`prune-images`](../../actions/prune-images)                     | Deletes old tags, keeping `latest`, three `v*` and five `sha-*` builds              |
| [`write-summary`](../../actions/write-summary)                   | Gathers the reports and renders the summary                                         |
| [`cache-artifacts`](../../actions/cache-artifacts)               | The `.artifacts` cache, for a repository whose check is its own                     |
| [`resolve-mutation-range`](../../actions/resolve-mutation-range) | The commit a change started from, for a repository whose check is its own           |

An action's logic lives in [`scripts/`](../../scripts), which the action
reaches through its own path, so it is the same code a unit test runs. A
shared workflow fetches its own commit of this repository beside the
workspace as each job's first step, and calls the actions from there: the
ref a caller writes after `@` is the whole pipeline it runs. A few
facts behind the actions:

- **connect-infra** joins Tailscale through the trust credential for its ref
  (`main`, or a `v*` tag), or, in a job that declares a GitHub environment,
  through the environment credential, reading nothing from Infisical. It then
  resolves the registry's CNAME over the
  tailnet and pins it in `/etc/hosts`: the runner's resolver sometimes never
  chases it.
- **build-image** runs Buildx with `network=host`, so buildkit resolves the
  registry's `*.ts.net` name through Tailscale; without it the push NXDOMAINs.
- **scan-image** signs a statement binding the image digest, source commit,
  repository and run to the hashes of a Trivy CycloneDX inventory and
  BuildKit provenance. The proof artifact stays in the caller for 30 days.
  Keyless signing records the signing identity and a hash in Sigstore's
  public transparency log.
- **deploy-app** reconstructs the statement from its checkout and staged
  digest. Cosign must verify a GitHub signature from the shared Deploy
  workflow pinned by commit, for this caller and workflow SHA. It then
  checks the platform-provided namespace, restricted Pod Security labels
  and RoleBinding before Helm runs.
- **prune-images** keeps a recent `sha-*` build because another run may be
  about to deploy it, and deletes a digest only when no kept tag shares it.
  The registry's blobs are swept by the infrastructure's weekly `registry-gc`.

What the manifest holds, and what the cluster promises an app in return, are
`studio-infrastructure`'s [manifest chart](https://github.com/jterrazz/studio-infrastructure/blob/main/src/kubernetes/charts/manifest/README.md).
