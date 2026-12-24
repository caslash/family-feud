# Repository guide

Room-based Family Feud. See `README.md` for how it is played and run.

## Layout

- `packages/types`: types shared over the wire (`entities.ts`, `views.ts`).
- `apps/api`: NestJS server. It also serves the built web app.
  - `src/game/game.machine.ts`: all rules, one XState v5 machine per room, with
    `context`, `events`, `guards`, `actions` and pure `rules` beside it.
  - `game.views.ts`: what each role may see. `game.inbound.ts`: payload checks.
  - `game.gateway.ts`: who a socket is. `game.socket.actor.ts`: its messages.
  - `game.service.ts`: room lifecycle, broadcasting views, asking the judge.
  - `src/judge`: exact matching, then a local LLM. `src/question`: question pool.
- `apps/web`: React. `/board` is the TV, `/host` the emcee, `/` a player.

## Principles

- The server owns all game state. Clients render the latest `STATE` view and
  send events; they hold no rules. `CUE` events are only for sound and motion.
- Only `hostView` may contain unrevealed answers or suggestions. Tests enforce it.
- The host's screen hides unrevealed answers too, because people nearby can see
  it. They show only while the peek button is held (`lib/peek.tsx`).
- The judge suggests and the host decides. The game must work with no LLM.
- Never trust a payload for identity; the socket's seat supplies `playerId`.
- Everything must work offline over plain HTTP on a LAN, so no CDN assets and no
  secure-context browser APIs (`crypto.randomUUID`, Wake Lock).
- The host card is designed for an open iPhone Duo in landscape: 951 x 585 pt in Safari
  (669 full screen), 34 pt bottom inset, and a crease down the center.
  Keep controls out of the middle.
- State is in memory only. There is no database.

## Commands

Run from the root: `npm run dev`, `game`, `test`, `typecheck`, `lint`, `build`.
In development the web app is on port 5173 and proxies to the API on 3000.
Use the `nestjs-xstate` skill when changing the machine.

## Git

Branch from `develop` and open a pull request; `main` and `develop` are
protected. `develop` squash-merges with linear history.
