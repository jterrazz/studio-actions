# Compile a service or a site with Bun

Turn a service, or an Astro 7 site, into one executable in a small image. You write no
`Dockerfile`: a few lines in your Deploy file are enough.

## Before you start

- Your repository [deploys already](wire-a-repository.md#deploy-an-app), or you have its files ready.
- It has exactly one lockfile at the root, `bun.lock` or `package-lock.json`. The scan reads
  it to know what is inside the executable, and refuses to guess between two.
- Its `.dockerignore` excludes `.env` files, dependencies, generated output and `.git`, since the
  whole folder is sent to the build.
- Its manifest turns on a read-only root, so the app runs in production as it was tested.

## Compile a service

1. **Name the entry file** in `deploy.yaml`:

    ```yaml
    with:
        image-name: example
        bun-entry: src/server.ts
        bun-health: /ready
        bun-bytecode: true
    ```

2. **Answer on port 3000.** The path in `bun-health` must return a 2xx status.

3. **Load telemetry first**, if you use it: import `@jterrazz/telemetry/register` before the
   app, and wrap HTTP and database calls yourself. Import your dependencies directly, so that
   they end up in the executable.

4. **Push.** The pipeline builds with Bun 1.5.0 for Arm, then starts the exact image it pushed,
   with no network, no writable disk and no privileges. If the health path does not answer
   within about twenty tries, the run stops with
   `Compiled image failed its read-only health check`.

A service that needs database migrations, workers or generated native code can keep its own
`Dockerfile`. The scan still recognises a `bun.lock` at the root, or a compile command in that
file, and reads the lockfile.

## Compile an Astro site

```yaml
with:
    image-name: example-web
    bun-entry: astro
    bun-bytecode: true
    bun-health: /
```

The build reads your own Astro configuration. Pages rendered in advance, fonts, scripts and
images go inside the executable, and are served before any page rendered on demand. What matches
nothing goes to Astro, so your custom error page still works. Nothing is unpacked at startup, so
no writable `/tmp` is needed.

**If the site reads files while it runs**, such as articles, add `bun-content: content`. The
folder is copied beside the executable, under `/app`. It is not served as a public file, but
anyone who gets the image can read it, so put only publishable text there.

## Check the parts only you know

Before you rely on it, try these on the final image: the home page, a page rendered in advance,
an image, and a page that does not exist. Then try whatever your site adds: resized images,
redirects, cookies, a content security policy, pages rendered on demand.

A site with its own build steps can reuse the same adapter:

1. Copy `actions/build-image/bun`, at your pinned commit, into the project as `studio-bun`.
2. Run `node studio-bun/astro.mjs`.
3. Compile the `studio-site.mjs` it wrote.

## Next

- [Workflows](../reference/workflows.md#compile-with-bun) lists the five options and their defaults.
- [What can stop a deploy](../concepts/what-can-stop-a-deploy.md#the-scan) explains how a
  compiled image is scanned.
