# From a push to a running app

You push one commit, and a few minutes later people use it. Here is what happens in
between, so that you know where to look when it stops.

## One commit, six jobs

Take an app called `my-app`. You merge a pull request, and `main` moves to commit
`a0636b8`. Its `deploy.yaml` calls the shared Deploy workflow, which starts this:

```text
            Plan
        ┌────┴────┐
        ▼         ▼
      Check     Build
        │         ▼
        │        Scan
        └────┬────┘
             ▼
          Deploy
             ▼
          Verify
             ▼
          Summary
```

1. **Plan reads your manifest**, the file that says which environments exist and what
   they need. `prod` says `deploy: push`, so this push goes to `prod`. If the manifest is
   wrong, the run stops here, before an image is built.
2. **Check and Build start together.** One runs your tests, the other builds the image
   `sha-a0636b8`. Waiting for the first would only make you wait.
3. **Scan looks for known flaws** in the image that was just pushed, then signs what it
   saw.
4. **Deploy rolls the image out**, only if the tests and the scan both passed. It names
   the image by digest, the fingerprint of its content, so a tag moved meanwhile
   changes nothing.
5. **Verify asks the app.** It waits for every copy to be ready and calls the public
   addresses. Only then does `latest` move to this image.
6. **Summary gives one answer**: `Verified deployments: 1`. A missing report counts as a
   failure, because silence is not proof.

[What can stop a deploy](what-can-stop-a-deploy.md) opens each of these gates.

## Which push goes where

Each environment names what it follows:

| The manifest says | This environment takes                        | Image alias |
| ----------------- | --------------------------------------------- | ----------- |
| `deploy: push`    | Every push to `main`                          | `latest`    |
| `deploy: release` | Every `v*` tag                                | The tag     |

- **Once a week, both are rebuilt**, from the head of `main` and from the newest `v*` tag.
  Nobody touched the app, yet its base image received security fixes. Check is skipped
  then: the code was already checked, only the image changed.
- **Any other branch deploys nothing.** The cluster accepts only `main` and `v*` tags.
- **An environment with neither value fails the run**, so that a typo is not mistaken for
  "nothing to do".

## The Check

Check is the same everywhere: beside a pull request, in a Deploy and before a Publish.
In order, it installs the dependencies, then runs `make build`, `make lint`, a linter over
the `Dockerfile`, the rendering of the manifest, `make test` and `make mutation`. What your
repository does not have is not run.

Each pass leaves a line: passed, failed or off, and how long it took. A pass your toolchain
proved from its own cache is recorded as cached, so a very fast run does not look suspect.

### Mutation testing reads only your change

Mutation testing breaks your code on purpose and expects a test to notice. Doing that to a
whole project takes too long, so it covers the lines your push or pull request changed.
That is why Check downloads the whole history: it needs the commit you started from.

- **A pull request that only touches `docs/` or a Markdown file at the root** stops after
  reading the list of files. Nothing to build.
- **A change to delivery files alone** (`.github/`, `.infrastructure/`, `Dockerfile`,
  `.dockerignore`, `renovate.json`) is checked without mutation.
- **A Publish leaves it off**, and a Deploy too unless you set `mutation: true`. The push
  that brought the commit already measured it.

### A newer push replaces an older run

Push twice to a pull request, and the first run is cancelled. A push to `main` never is:
no later run would measure its own lines again.

## Deploys wait for each other

Two deploys of `my-app` to `prod` never overlap, and a running one is never cancelled
halfway. If three are waiting, GitHub keeps the newest. The older commits are inside it
anyway.

If Verify finds that the environment already runs another image, it fails and moves no
alias.

## The Publish

For an npm package, `publish-npm.yaml` runs Check, builds at the root and publishes
the selected package with public access. npm recognises the GitHub job itself, so no
long-lived token is stored. For public repositories the workflow also requests
provenance, a signature that lets anyone see which commit made the package.

The publish step is given 4 minutes. A healthy one takes seconds, and a struggling
registry would otherwise hold the job for more than ten before failing.

## Four families, the same words everywhere

| Family  | File in your repository | Starts on                                        | Shared workflow    |
| ------- | ----------------------- | ------------------------------------------------ | ------------------ |
| Check   | `check.yaml`            | A pull request, and a push to `main` for a library | `check.yaml`       |
| Deploy  | `deploy.yaml`           | A push to `main`, a `v*` tag, the weekly rebuild | `deploy.yaml`      |
| Publish | `publish.yaml`          | A GitHub Release                                 | `publish-npm.yaml` |
| Watch   | `watch.yaml`            | A schedule                                       | None: it is yours  |

An app that deploys has no Check on a push to `main`. Its Deploy already checks that
commit, beside the build.

A fifth small file, `warn.yaml`, [sends a message when a run on `main`
fails](../guides/wire-a-repository.md#hear-about-a-failure-on-main).

## The commit you pin is the whole pipeline

A workflow is made of [actions](../reference/actions.md), and an action of scripts in
[`scripts/`](../../scripts). When you call a workflow at one commit, GitHub takes its
actions and scripts from that same commit. You never run half of an old version with half
of a new one, and going back means changing one line.

## Next

- [What can stop a deploy](what-can-stop-a-deploy.md) shows how each gate refuses a bad release.
- [Wire a repository](../guides/wire-a-repository.md) gives you the files to copy.
- [Workflows](../reference/workflows.md) lists every option.
