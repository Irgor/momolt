# momolt

momolt is a **mobile-only training simulator** for bike-style food delivery: you go online, get synthetic orders around Tallinn-ish geography, follow a map and simple “pace” guidance, hit pickup and drop-off checkpoints, then see an earnings-style wrap-up. Nothing here dispatches real couriers or talks to a production dispatch stack—it is deliberately **offline-first mock logic** plus real browser APIs (GPS, map tiles, routing HTTP) so practice feels plausible on a phone.

The flow is driven by a small **explicit state machine** (`offline` → waiting → offer → collect → deliver → complete) with guardrails so only one active order exists and mode switches stay predictable.

## Stack

React 19 and TypeScript, Vite, Leaflet for the map, Vitest and Testing Library for tests, ESLint and Prettier for consistency.

## Prerequisites

Node.js 20+ and npm 10+ (or compatible).

## Run locally

```bash
npm ci
npm run dev
```

The dev server binds with `--host` so other devices on your network can load it by IP and port. **Geolocation** in mobile browsers usually needs HTTPS or localhost; if the map shows but GPS never resolves, try USB port forwarding to `localhost` or an HTTPS tunnel—same constraint as any web app using `navigator.geolocation`.

## Other commands

- `npm run build` — typecheck and emit `dist/`
- `npm run preview` — serve the production build locally
- `npm run test` / `npm run test:watch` — unit tests
- `npm run lint` — ESLint
- `npm run format` / `npm run format:write` — Prettier check / fix

## Where the logic lives

Routing and retries live under `src/map/`. Order economics and mock generation sit under `src/domain/`. Delivery transitions are centralized in `src/app/stateMachine.ts`, so the UI mostly binds views and timers to that single transition API.
