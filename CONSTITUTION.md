# Constitution

What I, the maintainer, expect of Studio actions. Only I change this page: an agent may question it, never edit it.
When the code disagrees with it, the code is wrong.

An article marked _To confirm_ was understood from the project, and waits for my word.

## Why it exists

Twenty repositories cannot each keep their own pipeline. This one checks, publishes and deploys for all of them, so that a fix is made once.

## What I expect

1. **Written once.** A repository keeps a few lines and calls this one.
2. **The same commands everywhere.** Building, checking and testing work the same on my Mac and here.
3. **It costs little.** A minute of machine that proves nothing is removed.
4. **A failure says why.** The reader finds the cause without reading a thousand lines. _To confirm._

## What I refuse

5. **No stored publishing key.** A package is published through a signed identity.
6. **No green by silence.** A skipped or unavailable check never passes for a success. _To confirm._

## Where it goes

7. **Faster, never looser.** Every small gain counts, but a check stays exact.

## Where it stops

8. **It runs what a repository declares.** How a project is built or tested stays in the project. _To confirm._
