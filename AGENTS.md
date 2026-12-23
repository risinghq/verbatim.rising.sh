# AGENTS.md

Read [docs/architecture.md](docs/architecture.md) and
[docs/development.md](docs/development.md) first.

- Serve lesson and take audio only through `serveObject` in
  `apps/web/src/server/storage.ts`, behind the routes in `docs/auth.md`. Never
  hand out an R2 URL.
- Resolve access with a helper from `apps/web/src/server/people/access.ts`
  before a function reads or writes lesson data.
- Authorize each `/scoring/*` route with `authorizeRun`, using a purpose of its
  own.
- Create review cards only through `insertAnnotation` in
  `apps/web/src/server/review/annotations.ts`.
- Write an `annotations` row with `source: "auto"` only from
  `confirmSuggestion`. Model output goes to `suggestions`.
- Never update a `lines` row's `text` or `ord`.
- Send only takes to the pronunciation scorer, never a lesson recording.
- Change the schema in `apps/web/src/server/db/schema.ts` and run
  `bun run db:generate` in `apps/web`. Never edit `apps/web/drizzle/` or
  `apps/web/.cloudflare` by hand.
- Put a name or shape the Worker and the site share in `apps/web/src/shared`.
- Put a component's styles in the module of the same name beside it, and never
  style one component from another ([styles](docs/architecture.md#styles)).
- Change the matching page in `docs/` in the same change as the behaviour it
  describes.
- Format with `bun run format`. Run `bun run check` before you finish.
