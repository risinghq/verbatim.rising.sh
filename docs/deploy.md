# Deploy

A push to `master` deploys once `bun run check` passes. Nothing is deployed by
hand. [`ci.yml`](../.github/workflows/ci.yml) has two deploy jobs:

- `deploy` applies new migrations, runs `bun run deploy` in `apps/web`, then
  checks that the site answers. It uses the Actions secrets
  `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
- `deploy-scorer` runs `bun run deploy` in `apps/scorer`. It uses
  `MODAL_TOKEN_ID` and `MODAL_TOKEN_SECRET`, a Modal API token.

A later push waits for a running deploy and never cancels it.

The Worker serves `verbatim.rising.sh` as a custom domain.
[`cloudflare.config.ts`](../apps/web/cloudflare.config.ts) binds its D1
database, R2 bucket and queue, whose ids live in
[`resources.ts`](../apps/web/resources.ts). Run every `cf` command on this page
from `apps/web`.

A page left open across a deploy keeps working: a server function's id comes
from its name and its file's path. Renaming one or moving its file retires the
id, so merge such a change when no lesson is open. The refusal carries the
`X-Server-Function-Unknown` header, and the page then asks the person to reload
([`api.ts`](../apps/web/src/lib/api.ts)). It does not reload by itself, because
that would stop a recording.

## A new Cloudflare account

Create the resources once, then put the printed database id in `resources.ts`
and in the `db:migrate:*` scripts in `package.json`:

```sh
bunx cf d1 create --name verbatim
bunx cf r2 buckets create --name verbatim-audio
bunx cf queues create --queue-name verbatim-jobs
```

## Secrets

Worker secrets are set once and survive every deploy:

```sh
bunx cf workers secrets update SESSION_SECRET --worker verbatim --type secret_text --text "$(openssl rand -hex 32)"
bunx cf workers secrets update GOOGLE_CLIENT_ID --worker verbatim --type secret_text --text "<client id>"
bunx cf workers secrets update GOOGLE_CLIENT_SECRET --worker verbatim --type secret_text --text "<client secret>"
bunx cf workers secrets update RTK_API_TOKEN --worker verbatim --type secret_text --text "<token>"
```

`RTK_API_TOKEN` is an API token scoped to RealtimeKit alone
([rooms](rooms.md#configuration)). The optional `BOT_URL` and `BOT_SECRET` point
at the Meet notes bot ([rooms](rooms.md#google-meet)). Make `BOT_SECRET` with
`openssl rand -hex 32` and set it on both the Worker and the bot. The optional
scoring secrets are in [scoring](scoring.md#setup).

Changing `SESSION_SECRET` signs everyone out.

## Google OAuth client

Create a Web application OAuth client in Google Cloud. Add the redirect URI
`https://<host>/auth/google/callback` for each host that serves the Worker, and
use its id and secret for `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. Sign-in
asks for the `openid`, `email` and `profile` scopes.

## Migrations

`bun run db:migrate:remote` applies every migration in `apps/web/drizzle/` that
the database has not seen. CI runs it before each deploy.
