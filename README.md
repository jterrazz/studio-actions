# studio-actions

One pipeline that every `@jterrazz` repository calls to check its code, publish its
package or put its app online, with one small file on the caller's side.

## Why it exists

Picture twenty repositories, each with its own copy of the same CI file. A scanner
needs an urgent fix. You patch the first copy, then the second, and by the tenth they
no longer look alike. Six months later nobody knows which one is right.

Here the pipeline is written once. A repository keeps a `Makefile` that knows how to
build, lint and test it, and a few lines that call this one. Change the pipeline here,
prove it, then move each caller to the new commit when you choose.

## How it works

The `Makefile` is the whole contract. The pipeline never asks whether you write
TypeScript or Go: it runs `make build`, `make lint` and `make test`.

```text
        your repository
  Makefile + one small file
              │
              ▼
        studio-actions
              │
   ┌──────────┼──────────┐
   ▼          ▼          ▼
 Check      Publish    Deploy
 is it      put it     put it
 sound?     on npm     online
```

- **Check** installs, builds, lints and tests, on every pull request.
- **Publish** checks the package again, then sends it to npm using the identity of the GitHub job.
- **Deploy** builds an image, scans it, rolls it out, and asks the app if it answers.
  An image that fails on the way never becomes `latest`.

Check needs nothing but GitHub. Deploy is tied to one cluster, described in
[studio-infrastructure](https://github.com/jterrazz/studio-infrastructure).

## Try it

In a repository with a `Makefile` that has `build`, `lint` and `test`, add one file:

```yaml
# .github/workflows/check.yaml
name: Check
on:
    push: { branches: [main] }
    pull_request: { branches: [main] }
jobs:
    check:
        name: Check
        uses: jterrazz/studio-actions/.github/workflows/check.yaml@<full-commit-sha>
```

Replace `<full-commit-sha>` with a commit of `main` whose Self-test is green. Open a
pull request. The run's page then ends on:

```text
Check passed
4 passed (0 cached), 1 off.
```

This project has a lockfile, so four passes ran: install, build, lint and test. The one
that is off is mutation testing, which waits for a `mutation` target in your `Makefile`.

## Find your way

| You want to                             | Read                                                         |
| --------------------------------------- | ------------------------------------------------------------ |
| Give your repository this pipeline      | [Wire a repository](docs/guides/wire-a-repository.md)        |
| Follow one commit until it is online    | [Architecture](docs/concepts/architecture.md)                |
| Know what stops a bad release           | [What can stop a deploy](docs/concepts/what-can-stop-a-deploy.md) |
| Look up an option                       | [Workflows](docs/reference/workflows.md)                     |
| Change the pipeline itself              | [Develop](docs/guides/develop.md)                            |
| See every page                          | [The map](docs/README.md)                                    |
