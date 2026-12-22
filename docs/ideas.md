# Ideas

Things I might build next, in no particular order.

**Prove it works (the stuff reviewers actually look for)**
- **A real test suite in the repo, running in CI.** Every feature here is verified by the end-to-end scripts in `tests/e2e/` against a real server and database, but only when I remember to run them. Move them into Playwright, run them on every PR with GitHub Actions against a throwaway Neon branch, and put the green badge at the top of this README.
- **Neon branch per pull request.** Every PR gets its own copy of the database, so migrations get tested on real data before they ever touch production.
- **Lighthouse and accessibility scores in CI** (axe-core plus Lighthouse budgets), failing the build if performance or a11y drops.
- **Architecture Decision Records (ADRs).** Short docs on *why*: JWT without Redis, Postgres rate limiting, cursor pagination, cache tags. Reviewers love the why more than the what.
- **An honest "how I built this with an agent" write-up.** What the agent got wrong, what I caught, and the bugs that only showed up in testing. Turn the doomer argument into the content.

**Features with real engineering underneath**
- **Rabbit hole maps.** Posts link to each other; render the whole site (or one person's obsessions) as an interactive graph you can fall through. Very on brand, very screenshot-able.
- **Semantic search and "related posts"** with pgvector embeddings right inside Neon. No extra service, and "it understands meaning, not just keywords" is a strong demo.
- **Marginalia.** Highlight a sentence in a post and leave a note in the margin, like a library book. Comments, but way cooler.
- **Passkey login (WebAuthn).** No passwords at all. Feels like the future, and it is hard to get right.
- **Federation (ActivityPub).** Follow a Rabbit Holes writer from Mastodon. Absurdly impressive for a side project.
- **Live notifications** with server-sent events, plus a weekly email digest.
- **Code blocks that look great** (Shiki syntax highlighting), since half my posts will be about Rust and OCaml anyway.
- **Draft autosave and version history,** with a diff view between revisions.
- **Series.** Multi-part deep dives with "previous / next" navigation, for the 4-part OCaml saga that is definitely coming.
- **Offline reading** as an installable PWA.

**Grown-up operations**
- **Observability:** error tracking and tracing (Sentry or OpenTelemetry), so I find out about bugs before readers do.
- **Privacy-friendly analytics** (views and reads per post) without selling anyone's soul to a tracker.
- **Load testing** and a write-up of the Postgres query plans behind Discover's ranking.

