# Why the second run is faster

Compilers remember their last run in small files. CI keeps those files between two runs,
so your next push does not start from nothing.

## One folder for every tool

Say your tests use Vitest and your types TypeScript. Each writes its notes under one
folder, `.artifacts/`:

```text
.artifacts/
├─ tsc/
├─ vitest/
├─ knip/
└─ playwright/
```

One folder means one cache for the whole repository, whatever its tools.
[`actions/check`](../../actions/check) restores it before the first pass and saves it after
the last. A repository that writes its own check calls
[`actions/cache-artifacts`](../../actions/cache-artifacts) for the same thing.

You have one thing to do: [point your tools
there](../guides/wire-a-repository.md#make-the-next-run-faster). If nothing is written
there, nothing breaks: there is just nothing to restore.

## Each run saves its own copy

GitHub never lets a run rewrite a cache. So each run saves under a new name:

```text
artifacts-<os>-<arch>
         -<hash of the lockfiles>
         -<branch>
         -<run id>
```

With a fixed name, the first green run of a branch would be frozen there, and every later
push would drift further away from it.

A new run then takes the closest copy it finds:

1. the latest run of the same branch;
2. the latest run of any branch with the same lockfiles;
3. in `actions/check` only, the latest run of any branch, whatever its lockfiles.

That is how a new branch, or a `v*` tag, starts from what `main` left. `cache-artifacts`
stops at the second step, because some tools do not like files prepared for other
dependencies: Vite can rebuild its own in the middle of a browser test and make it fail.

## A failed run is saved too

It compiled before it failed, and its next attempt is when a warm start helps you most. If
the run stopped before the restore, there is nothing to save, and nothing is saved.

## What is left out on purpose

- **`dist/`**: a release must contain what the commit says, not what a cache remembers.
- **`node_modules/`**: npm's own cache already covers it.
- **The layers of a Docker image** have a separate cache, one per image, kept by
  [`actions/build-image`](../../actions/build-image).

Both caches share the 10 GB GitHub gives a repository. When it is full, GitHub removes
the entries used longest ago, which are the ones no run would pick.

## Next

- [Wire a repository](../guides/wire-a-repository.md#make-the-next-run-faster) says where to
  point each tool.
- [Architecture](architecture.md#the-check) shows the passes this cache serves.
