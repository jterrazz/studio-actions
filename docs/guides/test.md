# Prove a change before anyone uses it

Every pull request here runs the pipeline on small invented projects, with the code of the
pull request itself. You know that it works before a real repository tries it.

## On your machine

```sh
make test
```

It needs Node.js alone. It covers the decisions that are pure logic:

- **the plan**: what is built and deployed for a push, a tag, the weekly run, a side branch;
- **the summary**: a missing, duplicate or mismatched report must fail;
- **the registry account**: complete, with an empty field, with a key missing;
- **the smaller scripts**: pruning, warnings, the classification of a change, the Bun build.

`make lint` checks these pages and the comments. To judge the example manifests, you also need
`helm`, `yq` and `jq`:

```sh
HELM=$(command -v helm) \
RUNNER_TEMP=$(mktemp -d) \
tests/manifests.sh
```

## What Self-test proves

[`self-test.yaml`](../../.github/workflows/self-test.yaml) runs on each pull request and on `main`.

| Job                                     | It proves that                                                                                  |
| --------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Docs                                    | `make lint` passes                                                                              |
| Scripts                                 | `make check-scripts` and the unit tests pass, and Plan answers rightly on an example            |
| Manifest · fixtures                     | A good manifest renders, and each bad one is refused in words that name its fault               |
| Workflow / Check                        | The shared Check workflow loads and passes, called as a real repository would                   |
| Deploy · dry run                        | The whole Deploy workflow loads, plans nothing and still checks                                  |
| Expect the dry Deploy to deploy nothing | Plan, Check and Summary passed. Build, Scan, Deploy and Verify did not run                      |
| Check · passing fixture                 | Every pass is recorded green, and a `Dockerfile` with an unpinned package is refused            |
| Check · failing fixture                 | A failed lint is recorded as failed, and the passes after it as not run                         |
| Expect the failing fixture to fail      | That failure was real, although its job stays green                                             |
| Scan · known-vulnerable image           | A known flaw is reported, blocks, and is let through by a written exception                      |
| Pipeline checks                         | All of the above agree. It is the one result to look at                                          |

- **The manifest job also attacks the chart archive**: a file added, changed or missing, a link, a
  path that leads outside. Each must be refused.
- **The scan runs only when your change can affect it**: `.github/`, `scripts/`, the build and scan
  actions, the test fixtures. Its image holds lodash 4.17.11, a critical flaw fixed in 4.17.12.
- **It also compiles a small Bun service** with lodash inside the executable, and checks that the
  scan still finds it. To run that part alone, you need Docker, and Trivy at
  `$RUNNER_TEMP/trivy`: `bash tests/compiled.sh`.

## What only a real deploy proves

A Deploy needs the private network, the registry and the cluster. They trust `main` and `v*` tags
of a real repository, never a pull request. So the last proof is one app:

1. **Merge your change** with Self-test green.
2. **Move the pin of one app**, and wait for `Verified deployments`.
3. **Move the others.** If something is wrong, put the old commit back: the workflow and all its
   actions return together.

## Test the failure message

From this repository only, run the workflow Warn by hand on `main`, with its box ticked. One step
fails on purpose, and Slack receives a message marked `[TEST]`. The job is green only if Slack
answered 200 and `ok`. To test again, start a new run: a re-run sends nothing.

## Next

- [Change the pipeline](develop.md) lists the rules your change must keep.
- [What can stop a deploy](../concepts/what-can-stop-a-deploy.md) explains what the real run checks
  that this one cannot.
