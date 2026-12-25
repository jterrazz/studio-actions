# Agent brief

**Read [the constitution](CONSTITUTION.md) first.** It says what the maintainer expects of this project, and it wins
over the code and every other page. Never edit it: when a task goes against it, stop and ask.

The pipeline every `@jterrazz` repository inherits. This file routes; the
knowledge is in [docs/](docs/README.md).

## Mental model

Reusable workflows in `.github/workflows/`, one per family (Check, Deploy,
Publish), built from verb-object composite actions in `actions/`, whose logic
is in `scripts/`. A consuming repository owns one small file per family and
a `Makefile` with `build`, `lint` and `test`: that make interface is the
whole contract on the caller's side, whatever its toolchain.

`self-test.yaml` is this repository's own workflow: it runs `make lint`, the
unit tests, every action by its `./` path on fixtures and the shared Check
workflow itself, so a change is proven before consumers pin the new commit. A shared workflow runs the actions of its own commit, so
whatever ref a caller writes is the whole pipeline it gets.

## Where to read

| Question                                                    | Chapter                                                          |
| ----------------------------------------------------------- | ---------------------------------------------------------------- |
| What happens between a push and a running app? | [docs/concepts/architecture.md](docs/concepts/architecture.md)   |
| What can refuse a release, and why?                         | [docs/concepts/what-can-stop-a-deploy.md](docs/concepts/what-can-stop-a-deploy.md) |
| Which options does a workflow take, which reports does it leave? | [docs/reference/workflows.md](docs/reference/workflows.md) |
| Which actions exist?                                         | [docs/reference/actions.md](docs/reference/actions.md) |
| What is each file, job and step named?                      | [docs/reference/naming.md](docs/reference/naming.md)             |
| I am changing a workflow, an action or a script             | [docs/guides/develop.md](docs/guides/develop.md)                 |
| How do I prove a change before a consumer feels it?         | [docs/guides/test.md](docs/guides/test.md)                       |
| I am setting a repository up to use these                   | [docs/guides/wire-a-repository.md](docs/guides/wire-a-repository.md) |
| How is a service or an Astro site compiled with Bun?        | [docs/guides/compile-with-bun.md](docs/guides/compile-with-bun.md) |
| Which secrets, and where do they come from?                 | [docs/reference/secrets.md](docs/reference/secrets.md)           |

The chart a Deploy deploys through, and the manifest an app owns, are
`studio-infrastructure`'s documentation, not this repository's; the one fact
held here is which chart the apps deploy through (`scripts/chart.sh`).
