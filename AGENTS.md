# Working on Pull Request Palace

Read `README.md` for the product idea, architecture and commands.

## Non-negotiable constraints

Do not weaken these, even for a good feature. Ask Andreas first.

1. **No backend.** The product is a static website on GitHub Pages: no server, database, serverless function, proxy or paid API.
2. **No tracking.** No analytics, ads, cookies or third-party embeds. The browser talks to GitHub directly and to nobody else. The content security policy in `vite.config.ts` enforces this; extend it only for `api.github.com`.
3. **Tokens stay private.** Public pull requests need no token. An optional token may live in memory or `sessionStorage` only and is sent only to `api.github.com`. Never put it in a URL, share link, QR code, log, error message or persistent storage such as `localStorage`. Always offer a way to clear it. Never ship an OAuth client secret.
4. **Useful without VR.** The same URL must work well on a phone and a desktop.
5. **Seated-first.** Everything needed for a review sits in an arc of about 140 degrees in front of the user. Nobody has to turn around. No forced locomotion or artificial rotation.
6. **No keyboard required in VR.** Point-and-pinch and thumb microgestures are the primary input. Controllers and keyboard shortcuts are optional.
7. **Checking off never advances.** A thumb tap (or `x`) toggles the current hunk and stays on it. Moving on is always a separate action, so a false recognition does not lose the reviewer's place.
8. **Selected neighborhood only.** The relationship layer draws connections of the selected file or symbol, never the whole graph. Every connection has a type and a confidence, and a name-only match is never shown as proven.

## Conventions

- `src/core/` must not depend on a provider, the DOM or GitHub response shapes. Providers map their data into the core model and declare capabilities; the UI hides what a provider does not support.
- GitHub is the only planned provider for now. Do not add multi-provider UI or settings.
- Keep the bundle lean: plain DOM, no UI framework.
- Text from pull requests is untrusted. Render it as text (see `h()` in `src/ui/dom.ts`), never with `innerHTML`.
- Never show status by color alone, respect `prefers-reduced-motion`, and keep everything outside the canvas usable by keyboard.
- Do not hard-code absolute asset paths. The build has to work under `/pull-request-palace/` and on a custom domain.
- Heuristics such as grouping or risk cues are labelled as heuristics.

## Workflow

- One reviewable pull request per roadmap milestone. Andreas reviews and merges; never merge your own pull request.
- Before pushing, run `npm run format:check && npm test && npm run build && npm run test:e2e`.
- `src/providers/demo/demo.patch` is a regular Git diff. If you edit it by hand, keep the line counts in the `@@` headers correct; the unit tests check them.
