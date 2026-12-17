import { PORT, WEB, resetState, siteEnv } from "./site";
import { seed } from "./seed";

/**
 * Starts the site on fresh seeded state: empty D1 and R2 under e2e/.state,
 * migrated and seeded, then the Vite dev server on PORT.
 */
export async function serve(): Promise<Bun.Subprocess> {
  await resetState();
  await seed();
  return Bun.spawn(["bunx", "vite", "--port", String(PORT), "--strictPort"], {
    cwd: WEB,
    env: siteEnv,
    stdio: ["inherit", "inherit", "inherit"],
  });
}

if (import.meta.main) {
  const site = await serve();
  for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => site.kill(signal));
  process.exit(await site.exited);
}
