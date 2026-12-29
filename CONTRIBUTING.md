# Contributing to Baseline PDF

## Requirements

- Node.js (current LTS) and npm

## Run it

```sh
npm ci
npm run dev
```

## Branches and pull requests

- `main` is always in a working state.
- Work happens on a branch named for what it does: `fix/...`, `feat/...`, `docs/...`, `chore/...`. Branches opened by the daily maintenance run start with `agent/`.
- Every change reaches `main` through a pull request, with its checks passing. Pull requests are squash merged.

## Before opening a pull request

- `npm run build` passes (type check and production build)
- `npm run check:export` passes
- The change was tried in the browser on a real PDF, and saving still works

## Commits

- A subject line in the imperative, under 72 characters: "Keep justification when a line is edited", not "Fixed text bug".
- A short body when the reason is not obvious: what changed and why.
- Commits carry the author's name only. No co-author or tool attribution lines.

## Writing

Issues, pull requests, commit messages and documents are written plainly: short sentences, specific facts, real numbers and dates, no filler, no emoji, no em or en dashes. Say what was checked and what was not.
