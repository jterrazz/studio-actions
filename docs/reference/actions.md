# Actions

The building blocks of the workflows, one line each. You need them directly only if your
repository writes its own workflow. Each folder's `action.yaml` lists its inputs.

## Check a change

| Action                                                            | What it does                                                        |
| ----------------------------------------------------------------- | ------------------------------------------------------------------- |
| [`check`](../../actions/check)                                    | The whole check, with its report                                    |
| [`changes`](../../actions/changes)                                | Says what a pull request touched, so useless jobs can be skipped    |
| [`render-manifest`](../../actions/render-manifest)                | Renders a manifest with the pinned chart, in every environment      |
| [`cache-artifacts`](../../actions/cache-artifacts)                | Restores or saves `.artifacts/`                                     |
| [`resolve-mutation-range`](../../actions/resolve-mutation-range)  | Finds the commit a change started from                              |

## Publish a package

[`publish-npm`](../../actions/publish-npm) verifies the package directory under
the checkout, reads the final manifest and publishes with the calling job's identity.

## Deploy an app

| Action                                             | What it does                                                                          |
| -------------------------------------------------- | ------------------------------------------------------------------------------------- |
| [`plan-deploy`](../../actions/plan-deploy)         | Lists what to build and where it goes                                                 |
| [`connect-infra`](../../actions/connect-infra)     | Joins the private network and signs in to the registry                                |
| [`build-image`](../../actions/build-image)         | Builds the image for Arm and pushes it as `sha-<7>`                                   |
| [`stage-deploy`](../../actions/stage-deploy)       | Hands the chart and the digest to Deploy, which then needs no registry account        |
| [`staged-digest`](../../actions/staged-digest)     | Refuses a build that came from another commit                                         |
| [`scan-image`](../../actions/scan-image)           | Scans an image with Trivy, and signs the result                                       |
| [`connect-cluster`](../../actions/connect-cluster) | Lets `kubectl` and `helm` act as this job                                             |
| [`deploy-app`](../../actions/deploy-app)           | Checks the signature and the namespace, then installs with Helm                       |
| [`verify-app`](../../actions/verify-app)           | Waits for the rollout, calls the addresses, moves the alias                           |
| [`prune-images`](../../actions/prune-images)       | Deletes old images                                                                    |
| [`write-summary`](../../actions/write-summary)     | Reads every report and gives the verdict                                              |

## Say that it failed

| Action                                           | What it does                                    |
| ------------------------------------------------ | ----------------------------------------------- |
| [`notify-failure`](../../actions/notify-failure) | Sends Slack a link to a run that failed on `main` |

## Why some of them look odd

- **`connect-infra` writes the registry's address in `/etc/hosts`.** The name leads into the private
  network, and a GitHub machine sometimes never finishes looking it up. The action then checks that
  the registry asks for a login (401) before it sends one.
- **`build-image` runs Buildx with `network=host`.** In its own network, the builder does not see
  the private one, and the push fails to find the registry.
- **`connect-cluster` asks GitHub for a new identity each time it needs one.** A long rollout never
  outlives it.
- **`check` removes the error matchers of `setup-node`.** They repeated each type error the
  toolchain already shows, and GitHub displays only ten per step.
