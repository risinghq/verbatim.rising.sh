/** What the bot service reads from its environment at start. */
export type Config = {
  /** The Bearer token the Worker sends and the bot sends back. */
  secret: string;
  /** The signed-in Chrome profile each call copies. */
  profile: string;
  /** The Worker origins the bot may call back. The secret goes to no other origin. */
  origins: string[];
  port: number;
  chrome: string;
};

export function readConfig(env: Record<string, string | undefined>): Config {
  const secret = env.BOT_SECRET ?? "";
  if (secret.length < 32) throw new Error("BOT_SECRET must hold at least 32 characters");
  const profile = env.BOT_PROFILE;
  if (!profile) throw new Error("BOT_PROFILE must name the signed-in Chrome profile");
  return {
    secret,
    profile,
    origins: (env.BOT_ORIGINS ?? "https://verbatim.rising.sh").split(",").map((origin) => origin.trim()),
    port: Number(env.PORT ?? 8787),
    chrome: env.CHROME ?? "google-chrome",
  };
}
