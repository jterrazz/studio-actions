# Secrets

A consuming repository stores no secret at all. Every credential a Deploy
or a Publish needs is the job's own GitHub OIDC token, exchanged at each service that
accepts it; the calling job only grants
`permissions: { contents: read, id-token: write }`.

| Service       | What the token is exchanged for                                          | Where                                                  |
| ------------- | ------------------------------------------------------------------------- | ------------------------------------------------------ |
| Infisical     | The registry account, `REGISTRY_PUSH_USERNAME` and `REGISTRY_PUSH_PASSWORD`, read from project `studio-ci`, environment `prod`, path `/` | `connect-infra`, machine identity with OIDC auth       |
| Infisical     | The Slack webhook, `ALERTS_WARNING_WEBHOOK_URL`, from the same project, environment and path | `notify-failure`, same OIDC identity |
| Tailscale     | A node key through a trust credential, tagged `tag:ci` by default | `connect-infra`                                        |
| The cluster   | The user `github:jterrazz/<repo>`, audience `studio-infrastructure`      | `connect-cluster`, an exec plugin minting fresh tokens |

The operator reads `REGISTRY_PULL_USERNAME` and `REGISTRY_PULL_PASSWORD`
for the pods.

The identifiers in the actions' inputs (Infisical identity id, Tailscale client
ids and audiences) are not secrets. Infisical, Tailscale and the apiserver
each trust a `jterrazz` workflow on `main` or on a `v*` tag, the ref a
`deploy: release` environment ships from: Infisical's identity through one
subject pattern, Tailscale through two trust credentials, one per ref, since a
credential matches one subject (the comments in
`actions/connect-infra/action.yaml` own the exact subjects). A pull request's
run, or a branch's, is trusted by none of them, so it cannot deploy.

The Deploy job declares a GitHub environment, which turns its token's subject
into `repo:…:environment:<env>`. Tailscale trusts it through a third
credential, `studio-ci-deploy`. Deploy requests `tag:ci` until the credential
can issue `tag:ci-deploy` alone. During this time even a job in an environment
created on a branch can reach the same tailnet services as Build.
If the credential has both tags, requesting either one alone requires
explicit ownership in the [tailnet policy](https://tailscale.com/docs/features/tags).
In that case set `tailscale-environment-tag` to `tag:ci,tag:ci-deploy` to
match the full set during the transition. This retains all access of `tag:ci`.
The job never retries with a wider set.

Set the Deploy input `tailscale-environment-tag` to `tag:ci-deploy` for the
first rollout with the restricted credential. The policy lets that tag
reach only the node's API server on TCP 6443. A refused tag fails the job.
The environment's branch policy still limits a real deploy to `main` and
`v*`. Infisical does not trust it, so that job holds no registry account:
Build stages the chart and the digest for it. The cluster reads the token's
`ref` and owner, not its subject, so it admits the job as before.

The tailnet policy names the hosts `agent-mac`, `cluster-host` and `macbook`.
Its deploy grant targets `tag:cluster` on TCP 6443. The policy tests deny
TCP 22, 80, 443 and 9100 from `tag:ci-deploy`. The grant and tests live in
`studio-infrastructure/src/kubernetes/policy/tailscale.json`.

Keep the old credential until every active caller pins the restricted
workflow, older runs have drained and a production job has proved the API
reachable and SSH and HTTPS blocked. Then revoke the old credential. Build and Verify use separate ref credentials for
registry access.

## What the trust still leaves open

Two things are wider than a deploy needs. Each closes outside this
repository, and the last step of each is a line here.

- **Every repository pushes with one registry account.** It may write any
  image and any chart. A chart is therefore taken for its content
  (`scripts/stage.sh`, its digest over every file against the pin), never
  for its tag. An image has no such check: one
  account per repository, each limited to its own `<app>/**`, with the
  platform's account alone on `charts/**`, is the registry's configuration
  and Infisical's (one identity and one folder per repository, since a
  shared identity reads every folder); `connect-infra` then reads the
  repository's own.
- **Every repository of the account is trusted.** The subjects are
  `repo:jterrazz@18480834/*`: a repository created tomorrow deploys from its
  `main`. Narrowing it is a list of repositories in each service's trust
  (Infisical's identity, the Tailscale credentials, the apiserver's rule),
  held where those are configured.

`registry-credentials`, the pull secret a pod mounts, is never handed to the
chart: the Infisical operator syncs it into the namespace. What an app's own
runtime secrets are, and where they live (`/applications/<app>` in project
`studio-infrastructure`, derived by the chart from the app's name), is
`studio-infrastructure`'s [manifest chart](https://github.com/jterrazz/studio-infrastructure/blob/main/src/kubernetes/charts/manifest/README.md).

`publish-npm.yaml` hands `npm publish` no token either: its publish job grants
`id-token: write`, which provenance signs with and npm's trusted publishing
authenticates with.

## Warning notifications

On 16 December 2026 the studio chose direct delivery so a cluster outage
cannot silence CI. Rotate the **Studio** Slack app’s incoming webhook for `#alerts-warning` once
in Infisical at `studio-ci`, environment `prod`, path `/`. No repository
needs a GitHub secret for it. The identity can read the entire project.
Each action requests its own keys by name to keep the webhook out of
registry jobs and both registry accounts out of the warning job.

Follow [Warn](../../.github/workflows/warn.yaml) for each caller. Listen for
completed runs of its own workflows on `main`. Grant only `id-token: write`
and call the pinned `notify-failure` action without checking out the failed
revision. Slack receives `CI · <repo> · <workflow>` and a link to the failed run. A cancellation or a run
that never started sends nothing.

To test delivery, dispatch Warn on `main` in studio-actions with the test
box checked. One step fails on purpose. The next sends a message marked
TEST and confirms Slack returned HTTP 200 and `ok`. Start a new dispatch
for another test. A rerun cannot repeat the test.
