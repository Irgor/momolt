# momolt

Mobile-first **mock food-delivery training** web app (React + TypeScript + Vite). This repository contains the **application package** (everything under the former `src/` tree: app code, tooling, and docs that you chose to include).

## Requirements

- **Node.js** 20+ (LTS recommended)
- **npm** 10+

## Quick start

```bash
npm ci
cp .env.example .env   # optional locally; see Environment
npm run dev
```

Dev server listens on **all interfaces** (`--host`) so you can open the app from a phone on the same Wi‑Fi (use your machine’s LAN IP, or HTTPS tunnel / `adb reverse` for geolocation—see below).

## Scripts

| Command              | Purpose                          |
| -------------------- | -------------------------------- |
| `npm run dev`        | Vite dev server (LAN `--host`)   |
| `npm run build`      | `tsc -b` + production bundle     |
| `npm run preview`    | Serve `dist` locally (`--host`)  |
| `npm run lint`       | ESLint                           |
| `npm run test`       | Vitest (single run)              |
| `npm run test:watch` | Vitest watch mode                |
| `npm run format`     | Prettier check                   |
| `npm run format:write` | Prettier write                 |

## Environment variables

Vite only exposes variables prefixed with **`VITE_`** to the client bundle. Do **not** put secrets in `VITE_*`—they are public in the built JS.

| Variable                 | Description |
| ------------------------ | ----------- |
| `VITE_APP_NAME`          | App label (optional) |
| `VITE_MAP_PROVIDER`      | Map stack hint (optional) |
| `VITE_ROUTING_PROVIDER`  | Routing hint (optional) |
| `VITE_ROUTING_BASE_URL`  | OSRM-compatible **base URL** (no trailing `/route/...`). Default in code targets a public demo server; for production prefer **your own** OSRM instance. |

**Local:** copy `.env.example` → `.env` and adjust.

**Vercel:** Project → Settings → Environment Variables. Add the same keys for **Production** (and **Preview** if you want previews to route differently). No `.env` file should be committed.

## Geolocation on a real phone

Browsers require a **secure context** (`https:` or `http://localhost`) for Geolocation.

- **LAN IP over HTTP** (`http://192.168.x.x:5173`) → geolocation is typically **blocked**.
- Options: **HTTPS** (e.g. Cloudflare Tunnel to your dev machine), **`adb reverse`** to `localhost`, or deploy to **Vercel** (HTTPS) for testing.

## Deploying (Vercel)

This folder is the **repo root** if you pushed only this tree.

1. **New Project** → import the Git repository.
2. **Root Directory:** leave **empty** (`.` ) — `package.json` is at the root of this repo.
3. **Build Command:** `npm run build`  
4. **Output Directory:** `dist`  
5. **Install Command:** `npm ci` (recommended; requires `package-lock.json` committed).

Set `VITE_*` variables in the Vercel dashboard as above. Turn on **Preview Deployment Protection** if you do not want public preview URLs.

## Product / design specs

If your Git repo contains **only** this app package, product specs (`specs/`, PRD, plan) may live **outside** this repository (e.g. parent monorepo). Keep them in sync with releases however your team prefers (submodule, separate docs repo, or copy into this repo).

## Tech stack (high level)

- **UI:** React 19, CSS
- **Map:** Leaflet + react-leaflet, OSM tiles
- **Routing:** fetch to OSRM-compatible HTTP API (`src/map/routing.ts`)
- **State:** React state + explicit delivery state machine (`src/app/stateMachine.ts`)
- **Tests:** Vitest, Testing Library
- **Quality:** ESLint, Prettier

## License

Private / as per your repository settings.
