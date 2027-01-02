# Pull Request Palace

**Step inside a pull request.**

Pull Request Palace turns a GitHub pull request into a room you can sit in. The changed files stand in an arc of about 140 degrees in front of you, and each one keeps its place while you review. The name refers to Sherlock Holmes's mind palace: you remember things by where they are.

It is meant for large pull requests, especially those written by agents, where a long list of files is hard to keep in your head. It will run in a VR headset, on a computer and on a phone.

It is a static website. There is no backend, no account for public pull requests, no tracking and no cookies.

## Status

You can open any public GitHub pull request, or the bundled demo, and review it in 2D. The 3D room and VR come next (see [Roadmap](#roadmap)).

## Use it

Paste a link such as `https://github.com/owner/repo/pull/123`, or `owner/repo#123`. The address of an open pull request (`?pr=<link>`) can be shared and opens it for others too.

The data comes straight from `api.github.com`. Opening a pull request takes at least five requests, and GitHub allows 60 per hour and network without a token.

### Access token

A token is optional. It opens private pull requests and raises the limit. Create a [fine-grained personal access token](https://github.com/settings/personal-access-tokens/new) for the repository with **read** access to:

- Metadata
- Contents
- Pull requests
- Actions (optional, for GitHub Actions results)
- Commit statuses (optional, for CI services that report this way)

The token stays in the browser tab (`sessionStorage`), is sent only to `api.github.com`, and is gone when you close the tab or choose **Clear token**. GitHub doesn't let fine-grained tokens read check runs of private repositories. There the app shows one result per GitHub Actions workflow instead, and checks from other apps can be missing.

### Limits

- GitHub delivers at most 3,000 files of a pull request and leaves out binary files and very large diffs. The app says so and links to GitHub.
- Comments are the review comments on files. General comments in the conversation are not shown.
- Nothing is written back to GitHub.

## Run it locally

You need Node.js 22.12 or newer.

```sh
npm install
npm run dev
```

Vite prints the address. Add `?demo` to open the demo directly.

## Build and test

| Command                | What it does                                            |
| ---------------------- | ------------------------------------------------------- |
| `npm test`             | Unit tests                                              |
| `npm run build`        | Type check, then build into `dist/`                     |
| `npm run test:e2e`     | Browser tests against the build under the Pages subpath |
| `npm run format:check` | Check formatting (`npm run format` fixes it)            |

The browser tests need a build and, once, `npx playwright install chromium-headless-shell`.

## Deployment

GitHub Pages serves the `gh-pages` branch. Set this once under **Settings → Pages → Source: Deploy from a branch → `gh-pages` / (root)**.

- Every push to `main` replaces the site at the root of that branch and keeps `pr-preview/`.
- Every pull request from a branch in this repository gets a preview under `pr-preview/pr-<number>/`. A comment on the pull request links to it. The preview is removed when the pull request closes.

Asset paths are relative, so the same build works under `/pull-request-palace/` and at the root of a custom domain. Set `BASE_PATH` when building if you need a fixed base path.

## Keyboard shortcuts

| Key       | Action                               |
| --------- | ------------------------------------ |
| `j` / `k` | Next / previous hunk                 |
| `n` / `p` | Next / previous file                 |
| `x`       | Mark the hunk reviewed or unreviewed |
| `u`       | Go to the first unreviewed hunk      |
| `?`       | Show the shortcuts                   |

## Architecture

TypeScript and plain DOM, built with Vite. There are no runtime dependencies.

- `src/core/` has the platform-neutral change model (`ChangeSet`, `FileChange`, `Hunk` and others), the diff parser, file grouping, navigation and review progress. It knows nothing about GitHub or the DOM.
- `src/providers/` turns a source into a `ChangeSet` and declares which optional features it supports. The demo ships with the app. `github/` loads pull requests from the REST API, and its response types stay in that directory.
- `src/ui/` has the landing page and the 2D review view.

Review progress is stored in `localStorage` for each pull request. Hunks are recognised by their content, so when new commits arrive only the changed hunks reopen.

## Roadmap

1. **Static shell and demo data** (done)
2. **Live GitHub data** (done): public pull requests through the GitHub REST API, share links, clear rate-limit errors and an optional token that is kept for the session only
3. **Spatial review arc:** the 3D scene for desktop and mobile
4. **WebXR:** seated review in VR with point-and-pinch, thumb gestures and controllers
5. **Symbol relationships:** see how the selected file or symbol connects to others, with uncertain matches marked as such
6. **Public polish:** documentation, social preview, accessibility and performance

## License

[MIT](LICENSE)
