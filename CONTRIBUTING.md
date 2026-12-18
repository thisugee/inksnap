# Contributing

Thanks for helping. inksnap is small on purpose, so the most useful contributions are strokes it gets wrong.

## Reporting a stroke it gets wrong

1. Draw it in the demo: clone the repository, then `pnpm install && pnpm demo`.
2. Press **Copy stroke**, which copies the last stroke's points as JSON.
3. [Open a bug report](https://github.com/thisugee/inksnap/issues/new?template=bug_report.yml) with the points, what you meant to draw and what you got.

A stroke that snapped to the wrong shape and one that snapped when it should have stayed ink are both bugs. The second is worse.

## Setting up

You need Node 22 or later and pnpm 12 (`corepack enable` gives you the version in `package.json`).

```sh
pnpm install
pnpm demo        # draw at http://localhost:3830, reloading as you change src/
pnpm test
pnpm typecheck
pnpm format
```

## Changing how it recognizes shapes

- Every stroke is resampled to 96 points before anything else, so tests can use as few or as many points as are convenient.
- Thresholds are named constants at the top of `src/index.ts`. When you change one, add a test with a stroke that should now snap and one that still shouldn't: a zigzag, a scribble or a half-drawn box.
- Bug fixes add the reported stroke to `src/index.test.ts`.
- No dependencies, and nothing from the DOM or Node in `src/`.

## Pull requests

- Keep them focused on one change, with tests.
- Add a line under **Unreleased** in `CHANGELOG.md` for anything a user would notice.
- If you changed what the demo shows, `pnpm gif` records the README's GIF again (it needs Google Chrome and ffmpeg). Leave it alone otherwise.

By contributing, you agree that your contributions are licensed under the MIT license.
