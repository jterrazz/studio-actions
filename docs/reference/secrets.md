# Secrets

Your repository stores none. A deploy proves who it is with a token GitHub makes for that one job,
and each service gives it only what the job needs.

## One line in your workflow

```yaml
permissions:
    contents: read
    id-token: write
```

`id-token: write` lets the job ask GitHub for a signed note: "this is repository `my-app`, on branch
`main`". The note expires in minutes. There is no key to copy, leak or renew. This method is called
OIDC.

## What the note opens

| Service     | What the job gets                                    | Used by                           |
| ----------- | ---------------------------------------------------- | --------------------------------- |
| Infisical   | The registry account, for the length of the job      | `connect-infra`                   |
| Infisical   | The address that sends to Slack, and nothing else    | `notify-failure`                  |
| Tailscale   | A place on the private network                       | `connect-infra`                   |
| The cluster | An identity named after your repository              | `connect-cluster`                 |
| npm         | The right to publish this one package                | `publish-npm.yaml`                |
| Sigstore    | A signature on the scanned image                     | `scan-image`                      |

Each value is asked for by its name. A job that pushes an image never sees the Slack address, and a
job that warns never sees the registry account.

The long identifiers in the actions' files are not secrets. They say which door to knock on, not how
to open it.

## Who is believed

Infisical, Tailscale and the cluster believe a job that runs on `main` or on a `v*` tag. A pull
request or another branch gets nothing, so it cannot deploy.

### The Deploy job gets less than the others

It runs inside a GitHub environment, such as `prod`. Its note then names the environment instead of
the branch, which changes two things:

- **Infisical refuses it.** The job never holds the registry account. Build hands it the chart and the
  image's digest instead.
- **Tailscale gives it a narrower tag**, `tag:ci-deploy`, that reaches only the cluster's API.

The rule on the environment still decides which branches may use it. That is why you
[create it first](../guides/wire-a-repository.md#deploy-an-app).

## What your app needs while it runs

The app's own secrets are not the pipeline's business. The cluster reads them from the vault and gives
them to the app. The
[manifest chart](https://github.com/jterrazz/studio-infrastructure/blob/main/src/kubernetes/charts/manifest/README.md)
says how to ask for one.
