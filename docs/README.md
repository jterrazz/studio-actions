# Documentation map

Every page of the manual, by what you came to do.

## Do something

- [Wire a repository](guides/wire-a-repository.md): the files to add so your repository
  is checked, published or deployed.
- [Compile with Bun](guides/compile-with-bun.md): ship a service or an Astro site as one
  executable, with no Dockerfile to write.
- [Develop](guides/develop.md): which file to open for a change here, and the rules that
  keep the pipeline in one piece.
- [Test](guides/test.md): what is proven before a caller sees your change, and how to
  roll it out.

## Understand

- [Architecture](concepts/architecture.md): follow one commit from a push to a running app.
- [What can stop a deploy](concepts/what-can-stop-a-deploy.md): the six moments where a
  bad release is refused.
- [The build cache](concepts/artifacts-cache.md): why the second run is faster, and what
  is left out on purpose.

## Look up

- [Workflows](reference/workflows.md): every input of Check, Deploy and Publish, and the
  reports a run leaves.
- [Actions](reference/actions.md): the building blocks, one line each.
- [Naming](reference/naming.md): what to call a file, a job and a step.
- [Secrets](reference/secrets.md): why your repository stores none.
