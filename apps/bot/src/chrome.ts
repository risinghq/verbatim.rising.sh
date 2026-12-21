import { cp, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Subprocess } from "bun";

/** A Chrome the bot drives over CDP, on its own copy of the signed-in profile. */
export type Chrome = { cdpUrl: string; stop: () => Promise<void> };

/**
 * Meet refuses headless and automated browsers, so the bot runs a real Chrome
 * with a window. Without a display it starts Xvfb, shared by every call.
 */
let display: string | undefined = process.env.DISPLAY;

function ensureDisplay(): string {
  if (display) return display;
  display = ":99";
  // Xvfb holds no pipe of ours, so it never keeps a caller's output open.
  const xvfb = Bun.spawn(["Xvfb", display, "-screen", "0", "1280x800x24", "-nolisten", "tcp"], {
    stdio: ["ignore", "ignore", "ignore"],
  });
  process.on("exit", () => xvfb.kill());
  return display;
}

/**
 * Starts Chrome on a copy of the base profile, so calls never share a profile
 * lock and a call cannot change the account's saved state. The profile was
 * made with the basic password store; Chrome must use the same one to read
 * its cookies.
 */
export async function launchChrome(
  binary: string,
  baseProfile: string,
  soundServer: string,
): Promise<Chrome> {
  const dir = await mkdtemp(join(tmpdir(), "verbatim-bot-"));
  await cp(baseProfile, dir, {
    recursive: true,
    filter: (source) => !/Singleton(Lock|Cookie|Socket)$/.test(source),
  });
  const chrome = Bun.spawn(
    [
      binary,
      `--user-data-dir=${dir}`,
      "--remote-debugging-port=0",
      "--password-store=basic",
      "--no-first-run",
      "--no-default-browser-check",
      "--autoplay-policy=no-user-gesture-required",
      "--deny-permission-prompts",
      "--window-position=0,0",
      "--window-size=1280,800",
      "--lang=en-US",
      "about:blank",
    ],
    {
      env: { ...process.env, DISPLAY: ensureDisplay(), PULSE_SERVER: soundServer },
      stdio: ["ignore", "ignore", "ignore"],
    },
  );
  const stop = async () => {
    chrome.kill();
    await chrome.exited;
    await rm(dir, { recursive: true, force: true });
  };
  try {
    return { cdpUrl: `http://127.0.0.1:${await debuggingPort(dir, chrome)}`, stop };
  } catch (cause) {
    await stop();
    throw cause;
  }
}

/** Chrome writes the port it picked into the profile once it listens. */
async function debuggingPort(dir: string, chrome: Subprocess): Promise<number> {
  for (let tries = 0; tries < 150; tries += 1) {
    if (chrome.exitCode !== null) throw new Error(`Chrome exited with ${chrome.exitCode}`);
    const port = await readFile(join(dir, "DevToolsActivePort"), "utf8").then(
      (text) => Number(text.split("\n")[0]),
      () => 0,
    );
    if (port > 0) return port;
    await Bun.sleep(100);
  }
  throw new Error("Chrome did not open its debugging port");
}
