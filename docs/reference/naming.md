# Naming

What to call each file, job and step, so that a run reads the same in every repository.

| Level            | Rule                                                            | Example                                       |
| ---------------- | --------------------------------------------------------------- | --------------------------------------------- |
| Workflow file    | The workflow's name, in kebab-case, ending in `.yaml`           | `check.yaml`                                  |
| Workflow         | One capitalised word that says why it runs                      | Check, Deploy, Publish, Watch                 |
| Run title        | `run-name`: what, where, started by what                        | Deploy main · weekly rebuild                  |
| Job              | A short name, then its target after `·`                         | Plan, Build · sha-a0636b8, Deploy · prod      |
| Job id           | One short word, the job's name in lowercase                     | `deploy`                                      |
| Step             | A verb and its object, four words at most                       | Check out, Build image, Roll out              |
| Composite action | A verb and its object, in kebab-case                            | `scan-image`                                  |
| Shared workflow  | The family, then what it serves when there are several          | `deploy.yaml`, `publish-npm.yaml`             |
| Emoji            | In a summary, to show a state (✅ ⚠️ ❌). Never in a name       |                                               |

Everything is in English, like GitHub's own pages.

## Why a job id is one word

GitHub writes it in front of every job of the workflow you call. `deploy` gives "Deploy / Build ·
sha-a0636b8". A longer id would fill the line before the useful part.

## One exception

This repository tests itself with Self-test, not Check. Here, `check.yaml` is the workflow every
other repository calls.
