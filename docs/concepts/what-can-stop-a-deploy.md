# What can stop a deploy

A release passes six gates before `latest` points to it. Each one exists because
something can go wrong that the others would not see.

## The manifest

Your app describes itself in one file, `.infrastructure/manifest.yaml`: its environments,
its addresses, what it needs. One Helm chart turns that file into what the cluster runs.
Suppose you misspell a key. You want to read that on your pull request, not at the end of
a deploy.

So the manifest is rendered early, in every environment, by the same chart that will
deploy it:

- **On a pull request**, in Check. It needs no access, so it works there too.
- **In a Deploy**, in Plan, before anything is built.

It refuses a key the chart does not know, a volume outside the app's own folder, or a
service that does not accept your app as its client. It also refuses the folders and files
an older format used (`application.yaml`, `dashboards/`, `alerts/`, `observability/`),
because nobody reads them any more and a dashboard left there would vanish silently.

A manifest that writes `context`, `defaults` or `global` is refused too. Those belong to
the chart and to the deploy itself.

### The addresses are granted elsewhere

Your app cannot give itself an address. Each host in the manifest must be granted to the
app in
[`policy/applications.yaml`](https://github.com/jterrazz/studio-infrastructure/blob/main/src/kubernetes/policy/applications.yaml),
in studio-infrastructure. The cluster enforces the same list. Reading it early saves you
an image build.

### The chart is recognised by its content

[`chart.lock`](../../chart.lock) names a version and a digest, the fingerprint of every
file in the chart:

```text
8.2.0 sha256:8aff9c45c81e504396…
```

Check downloads the public source of that version and packages it. Build pulls the
packaged chart from the registry. Both must give this digest. A version number can be
written again over different files. A fingerprint cannot. An archive that holds a link, or
a path leading outside the chart, is refused before it is even measured.

Nothing published by the infrastructure reaches your app until this line changes here.

## The check

Every expected pass must leave a record. A missing one fails the run, exactly like a red
one: a step that never ran proves nothing. Only Install (no lockfile) and Mutation (off,
no target, only documentation changed) may be off, each with its written reason.

## The scan

Trivy reads the pushed image and compares what is inside with the list of known flaws.

- **A critical flaw with a published fix stops the release.** You can act: rebuild, or
  update what carries it.
- **A critical flaw with no fix is only reported**, like everything rated high. Blocking
  would leave you stuck, since no rebuild removes it.

To accept a flaw for a while, add it to `.trivyignore.yaml` with a `statement` that says
why and an `expired_at` date. The exception then ends by itself.

An executable [compiled with Bun](../guides/compile-with-bun.md) hides its libraries from
a scanner. For those, Scan also reads the lockfile of the same commit, development
dependencies included, and applies the same rule to both. A missing lockfile, two of them,
or a dependency the scanner failed to list all stop the run.

## The signature

After the scan, the job signs a statement: this image, from this commit, of this
repository, in this run, with this inventory of its content and this record of its build.

Before the rollout, Deploy rebuilds the statement from what it holds and checks the
signature with Cosign. It must come from the shared Deploy workflow, called at a full
commit. An image swapped between the two jobs would not match. The signature is recorded
in Sigstore's public log, with the identity that signed and a hash.

## The rollout

Deploy checks that the platform prepared the app's namespace: the right repository, app and
environment on its labels, the `restricted` security level, and the right to write granted
to this repository alone. Deploy never creates it.

Helm then installs the image by digest and waits, 5 minutes unless you say otherwise. If the
app does not start, Helm puts the previous version back. It keeps 10 revisions, so several
failed attempts never push the last good one out.

## The answer of the app itself

A container that started is not an app that works. Verify requires:

- **every copy ready**, all on this exact image, with none left from the previous one;
- **every public address to answer** as its `studio.jterrazz.com/smoke-*` annotations say.
  With no annotation, it calls `GET /` and expects 200. It tries six times over about a
  minute, because a certificate can come seconds after the app;
- **every private address to have a readiness probe on that same path.** Verify reads its
  state from Kubernetes instead of calling it. This shows that the app is ready. It does
  not test the private network, which the infrastructure tests on its side.

Then, and only then, `latest` or the `v*` tag moves to the image.

## After the release

Old images are deleted last, so a mistake there cannot block a release: it prints a
warning. These stay:

- `latest`, the three newest `v*` versions and the five newest `sha-*` builds;
- the two latest verified releases of each environment;
- every image a Deployment or one of its ReplicaSets still names.

If the list of tags or of running images is incomplete, nothing is deleted.

## Where it stops

These gates say that the image is the one you built, free of critical flaws with a known
fix, and that it answers. They do not say that your feature is right. Your tests do.

## Next

- [Workflows](../reference/workflows.md#reports) lists the report each gate leaves.
- [Wire a repository](../guides/wire-a-repository.md) sets a repository up to pass them.
