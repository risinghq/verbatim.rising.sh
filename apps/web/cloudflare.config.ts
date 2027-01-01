import { bindings, defineConfig, triggers } from "cf/config";
import { AUDIO_BUCKET, D1_DATABASE_ID, JOBS_QUEUE } from "./resources.ts";
import * as entrypoint from "./src/worker.ts" with { type: "cf-worker" };

/**
 * The secrets src/secrets.d.ts types as optional. Local dev hands the Worker
 * only the secrets declared here, and a deploy fails when a declared one is
 * unset, so they are declared in development alone.
 */
const optionalSecrets = {
  REPLICATE_API_TOKEN: bindings.secret(),
  SCORING_CALLBACK_SECRET: bindings.secret(),
  PRONUNCIATION_URL: bindings.secret(),
  PRONUNCIATION_KEY: bindings.secret(),
  PRONUNCIATION_SECRET: bindings.secret(),
  RTK_API_TOKEN: bindings.secret(),
  BOT_URL: bindings.secret(),
  BOT_SECRET: bindings.secret(),
};

export default defineConfig(({ mode }) => ({
  worker: {
    name: "verbatim",
    compatibilityDate: "2026-10-01",
    entrypoint,
    domains: ["verbatim.rising.sh"],
    workersDev: true,
    assets: {
      notFoundHandling: "single-page-application",
      // The Worker answers these paths. Any other is a file, or a page the browser renders.
      runWorkerFirst: ["/_server/*", "/api/*", "/auth/*", "/logout", "/scoring/*"],
    },
    triggers: [triggers.queue({ name: JOBS_QUEUE, maxBatchSize: 10, maxRetries: 10 })],
    env: {
      // Its migrations live in drizzle/, which the d1 scripts in package.json pass as --dir.
      DB: bindings.d1({ id: D1_DATABASE_ID }),
      AUDIO: bindings.r2({ name: AUDIO_BUCKET }),
      JOBS: bindings.queue({ name: JOBS_QUEUE }),
      // Whisper transcribes each recording (src/server/transcribe.ts).
      // `remote` only takes effect where vite.config.ts turns remote bindings on.
      AI: bindings.ai({ dev: { remote: true } }),
      SESSION_SECRET: bindings.secret(),
      GOOGLE_CLIENT_ID: bindings.secret(),
      GOOGLE_CLIENT_SECRET: bindings.secret(),
      ...(mode === "development" ? optionalSecrets : {}),
    },
    observability: { enabled: true, redactQueryString: true, issues: { enabled: true } },
  },
}));
