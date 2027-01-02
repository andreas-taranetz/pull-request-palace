# Pull Request Palace

A static website that turns a GitHub pull request into a spatial review room.

## Commands

- `npm run dev`: local server
- `npm run format:check && npm test && npm run build && npm run test:e2e`: run before every push

## Architecture

`src/core/` holds the platform-neutral model and logic. It must not depend on the DOM, a provider or GitHub response shapes. Providers in `src/providers/` map their data into the core model and declare their capabilities.

## Hard constraints

Ask Andreas before weakening any of these.

- **No backend:** no server, database, serverless function or proxy.
- **No tracking:** no analytics, cookies or third-party embeds.
- **Tokens stay private:** never put a token in a URL, log, error message or persistent storage such as `localStorage`. The GitHub token lives only in `TokenStore` (memory and `sessionStorage`) and is sent only to `api.github.com`. Never show it again after it was entered.
- **Relative base path:** no hard-coded absolute asset paths. The build must work under `/pull-request-palace/` and on a custom domain.

## Working rules

- Keep each pull request to one roadmap milestone. Andreas reviews and merges; never merge your own.
- Keep the bundle lean: plain DOM, no UI framework.
- Render pull request text as text, never with `innerHTML`.
