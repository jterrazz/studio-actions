# Secrets

A consuming repository stores no secret at all. Every credential a Deploy
or a Publish needs is the job's own GitHub OIDC token, exchanged at each service that
accepts it; the calling job only grants
`permissions: { contents: read, id-token: write }`.

| Service       | What the token is exchanged for                                          | Where                                                  |
| ------------- | ------------------------------------------------------------------------- | ------------------------------------------------------ |
| Infisical     | The registry account, `REGISTRY_PUSH_USERNAME` and `REGISTRY_PUSH_PASSWORD`, read from project `studio-ci`, environment `prod`, path `/` | `connect-infra`, machine identity with OIDC auth       |
| Tailscale     | A node key tagged `tag:ci`, through a trust credential                   | `connect-infra`                                        |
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
credential, for every environment; the environment's branch policy is what
limits it to `main` and `v*`. Infisical does not trust it, so that job holds
no registry account: Build stages the chart and the digest for it. The
cluster reads the token's `ref` and owner, not its subject, so it admits the
job as before.

## What the trust still leaves open

Three things are wider than a deploy needs. Each closes outside this
repository, and the last step of each is a line here.

- **The environment credential admits any environment.** Its subject is
  `…:environment:*`: a job of any repository of the account, on any branch,
  that names an environment with no branch policy (or a missing one, which
  GitHub creates without one) joins the tailnet as `tag:ci`. A Deploy job
  needs the API server alone. Closing it: a `tag:ci-deploy` in the tailnet
  policy, allowed to reach port 6443 of the node and nothing else; the
  environment credential allowed to take that tag only; then
  `tailscale-environment-tag` in `actions/connect-infra` becomes
  `tag:ci-deploy`.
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

Install a dedicated Slack incoming webhook in `#alerts-warning` and set
`ALERTS_WARNING_WEBHOOK_URL` in the calling repository. Call the pinned
`actions/notify-failure` with that secret as `webhook` in a read-only
`workflow_run` job on completed Check, Deploy and Watch workflows. Never
check out a triggering revision. The action accepts only failed runs on
the same repository's main branch. Slack receives a link to the run.
