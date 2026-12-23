// Secrets a deploy may leave unset. cloudflare.config.ts lists the required ones.
interface OptionalSecrets {
  /** Unset disables lesson analysis. */
  REPLICATE_API_TOKEN?: string;
  /** Signs the per-run audio and callback URLs Replicate is given. */
  SCORING_CALLBACK_SECRET?: string;
  /** Unset disables take scoring. The base URL of the pronunciation scorer. */
  PRONUNCIATION_URL?: string;
  /** Modal proxy auth in front of the scorer. */
  PRONUNCIATION_KEY?: string;
  PRONUNCIATION_SECRET?: string;
  /** Unset disables lesson rooms. A token with Realtime Admin on the account. */
  RTK_API_TOKEN?: string;
  /** Unset disables the Google Meet notes bot. The base URL of its service. */
  BOT_URL?: string;
  /** Shared with the notes bot service, which sends it back with each piece. */
  BOT_SECRET?: string;
}

interface Env extends OptionalSecrets {}

declare namespace Cloudflare {
  interface Env extends OptionalSecrets {}
}
