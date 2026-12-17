// cloudflare.config.ts binds these, and the e2e seed writes to their local copies.
// The e2e helpers import this file and not the config, which loads the whole Worker.
export const D1_DATABASE_ID = "e69860a2-3175-4e92-b3cc-4d4988ad5980";
export const AUDIO_BUCKET = "verbatim-audio";
export const JOBS_QUEUE = "verbatim-jobs";
