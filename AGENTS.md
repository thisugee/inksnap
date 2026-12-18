# Agent instructions

inksnap recognizes the shape a hand-drawn stroke was meant to be (a line, an arrow, an arc, a curved arrow, a rectangle, an ellipse, a diamond or a polygon of three to six corners) and gives it back as clean geometry to snap to, or returns `null` so it stays ink. One file of source, `src/index.ts`, published to npm as `inksnap`.

## Commands

```sh
pnpm install
pnpm test        # vitest, src/index.test.ts
pnpm typecheck   # tsc, src and demo
pnpm build       # tsdown: dist/index.js (ESM) and dist/index.cjs, with types
pnpm format      # prettier
pnpm demo        # the drawing demo at http://localhost:3830
pnpm gif         # records assets/demo.gif from the demo (needs Chrome and ffmpeg)
```

Run `pnpm typecheck`, `pnpm test` and `pnpm format:check` before calling a change done.

## Rules

- **No dependencies.** The package has none and must keep it that way. perfect-freehand and vite are dev dependencies for the demo only, and `src/` never imports them.
- **No DOM and no Node APIs in `src/`.** It runs in browsers, workers, Node and anywhere else JavaScript does. `pnpm typecheck` checks `src/` on its own with neither (`tsconfig.lib.json`), so a browser or Node global there fails it.
- **A wrong guess is worse than none.** When a change makes more strokes snap, it must not make clear non-shapes (zigzags, handwriting, scribbles) snap. Every threshold change needs a test of a stroke that should snap and one that shouldn't.
- **Bug reports come with points.** The demo's **Copy stroke** button copies a stroke as JSON. A fix for a reported stroke adds that stroke to the tests.
- **The public API is what `src/index.ts` exports**: `recognizeStroke`, `shapeName`, `fitOutline`, `shapePath` and their types. Changing a result's shape or an option's meaning is a breaking change. Keep the README's API section and `CHANGELOG.md` in step with it.
- **Size matters.** It is about 2 KB minified and gzipped. Say in the pull request if a change grows it noticeably.

## Releasing

Add the version's notes to `CHANGELOG.md`, bump `version` in `package.json`, commit, and publish a GitHub release tagged `v<version>`. The release workflow publishes to npm with provenance.
