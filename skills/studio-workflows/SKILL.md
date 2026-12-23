---
name: studio-workflows
description: "Shared CI/CD workflows for jterrazz projects: the Check, Deploy, Publish and Warn families (check.yaml, deploy.yaml, publish-npm.yaml). Use when setting up GitHub Actions, configuring CI, deploying or publishing, reading a run's summary, or debugging a workflow failure in a jterrazz repo."
---

# studio-workflows

Applications pin Check, Deploy and individual actions by commit. Move
their references together after Self-test. A reusable workflow resolves
its own actions at that revision. Some package workflows track main.
Warn belongs to the caller. Watch checks platform drift in infrastructure.
See the architecture guide for the current jobs and their actions.

## Where to read

The map of the corpus is `docs/README.md`, in the `studio-actions`
repository.

| Need                                                                  | Read                               |
| --------------------------------------------------------------------- | ---------------------------------- |
| What happens between a push and a running app                         | `docs/concepts/architecture.md`    |
| What can refuse a release: manifest, scan, signature, rollout         | `docs/concepts/what-can-stop-a-deploy.md` |
| The options of a workflow, and the reports a run leaves               | `docs/reference/workflows.md`      |
| Which actions exist                                                   | `docs/reference/actions.md`        |
| Compiling a service or an Astro site with Bun                         | `docs/guides/compile-with-bun.md`  |
| What a file, a job or a step is named                                 | `docs/reference/naming.md`         |
| Changing a workflow, an action or a script                            | `docs/guides/develop.md`           |
| Proving a change before a consumer feels it                           | `docs/guides/test.md`              |
| Setting a repository up: the files per family                         | `docs/guides/wire-a-repository.md` |
| Why a caller stores no secret (GitHub OIDC)                           | `docs/reference/secrets.md`        |
| The `manifest.yaml` a Docker app owns, and what each section renders   | [the manifest chart](https://github.com/jterrazz/studio-infrastructure/blob/main/src/kubernetes/charts/manifest/README.md), in `studio-infrastructure` |

## Always

- Node.js 24, unless a caller says otherwise.
- An npm package's Publish file is `publish.yaml`, the name its npm trusted
  publisher names: renaming it stops publishing.
- No stored secret: a deploying or publishing job grants `id-token: write`.
- Every Deploy and Publish checks first; a Deploy reads its summary for the
  verdict, the job logs for the detail.
