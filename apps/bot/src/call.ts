import { type Browser, chromium, type Page } from "playwright-core";
import { type Chrome, launchChrome } from "./chrome";
import { type Chunk, Chunker, RATE } from "./chunker";
import type { Config } from "./config";
import { joinCall } from "./join";
import { meet, othersInCall, speakingNames } from "./meet";
import { type Sound, startSound } from "./sound";
import { encodeWav, fromPcm16 } from "./wav";

/** What the Worker asked for: put the bot in this call for this lesson. */
export type CallRequest = { lessonId: string; meetUrl: string; origin: string };

/** Why the bot leaves a call. Only `ended` comes from the Worker, which already knows. */
export type LeaveReason = "ended" | "alone" | "quiet" | "removed" | "too long" | "failed";

/** The rules that make the bot leave on its own. */
export const LEAVE = {
  aloneMs: 60_000,
  quietMs: 10 * 60_000,
  maxMs: 4 * 60 * 60_000,
  checkMs: 5_000,
  speakersMs: 250,
};

/** The Worker drops a piece that started more than a minute before it arrived. */
const MAX_AGO_MS = 60_000;

/** A speaker the page could not name still gets their lines. */
const UNKNOWN_SPEAKER = "Someone in the call";

/** The bot in one Meet call: it joins, sends what it hears, and leaves. */
export class Call {
  #sound: Sound | undefined;
  #chrome: Chrome | undefined;
  #browser: Browser | undefined;
  #page: Page | undefined;
  #speakers: string[] = [];
  #sends = new Set<Promise<void>>();
  #timers: ReturnType<typeof setInterval>[] = [];
  #leaving: Promise<void> | undefined;
  readonly #chunker = new Chunker((chunk) => this.#send(chunk));

  constructor(
    readonly request: CallRequest,
    private readonly config: Config,
    private readonly onGone: () => void,
  ) {}

  /** Runs the call until a leave rule or the Worker ends it. */
  async run() {
    try {
      this.#sound = await startSound();
      this.#chrome = await launchChrome(this.config.chrome, this.config.profile, this.#sound.server);
      this.#browser = await chromium.connectOverCDP(this.#chrome.cdpUrl);
      const context = this.#browser.contexts()[0]!;
      const page = context.pages()[0] ?? (await context.newPage());
      this.#page = page;
      if (!(await joinCall(page, this.request.meetUrl, (message) => this.#log(message)))) {
        return await this.leave("failed");
      }
      this.#log("in the call");
      this.#sound.record((pcm, at) => this.#chunker.push(fromPcm16(pcm), at, this.#speakers));
      this.#watch(page);
    } catch (cause) {
      this.#log(`failed: ${String(cause)}`);
      await this.leave("failed");
    }
  }

  /** Leaves once, whatever asks first. Pieces already cut are still sent. */
  leave(reason: LeaveReason): Promise<void> {
    this.#leaving ??= this.#leave(reason);
    return this.#leaving;
  }

  async #leave(reason: LeaveReason) {
    this.#log(`leaving: ${reason}`);
    for (const timer of this.#timers) clearInterval(timer);
    this.#chunker.flush();
    await Promise.allSettled(this.#sends);
    if (this.#page)
      await meet
        .leave(this.#page)
        .click({ timeout: 5_000 })
        .catch(() => undefined);
    await this.#browser?.close().catch(() => undefined);
    await this.#chrome?.stop();
    await this.#sound?.stop();
    if (reason !== "ended" && reason !== "failed")
      await this.#post("left").catch((cause) => this.#log(String(cause)));
    this.onGone();
  }

  #watch(page: Page) {
    const joinedAt = Date.now();
    let lastCompany = joinedAt;
    this.#timers.push(
      setInterval(() => {
        page.evaluate(speakingNames).then(
          (names) => (this.#speakers = names),
          () => (this.#speakers = []),
        );
      }, LEAVE.speakersMs),
      setInterval(async () => {
        const now = Date.now();
        const lastVoice = Math.max(joinedAt, this.#chunker.lastVoiceAt);
        const tip = meet.tip(page);
        if (await tip.isVisible().catch(() => false)) await tip.click().catch(() => undefined);
        const others = await page.evaluate(othersInCall).catch(() => 0);
        if (others > 0) lastCompany = now;
        if (
          !(await meet
            .inCall(page)
            .isVisible()
            .catch(() => false))
        )
          void this.leave("removed");
        else if (now - lastCompany >= LEAVE.aloneMs) void this.leave("alone");
        else if (now - lastVoice >= LEAVE.quietMs) void this.leave("quiet");
        else if (now - joinedAt >= LEAVE.maxMs) void this.leave("too long");
      }, LEAVE.checkMs),
    );
  }

  #send(chunk: Chunk) {
    const agoMs = Date.now() - chunk.startedAt;
    if (agoMs > MAX_AGO_MS) return this.#log(`dropped a piece from ${agoMs} ms ago`);
    const query = new URLSearchParams({
      speaker: chunk.speaker ?? UNKNOWN_SPEAKER,
      agoMs: String(Math.round(agoMs)),
    });
    const sent = this.#post(`pieces?${query}`, encodeWav(chunk.samples, RATE))
      .catch((cause) => this.#log(String(cause)))
      .finally(() => this.#sends.delete(sent));
    this.#sends.add(sent);
  }

  async #post(path: string, body?: Uint8Array<ArrayBuffer>) {
    const url = new URL(`/api/bot/lessons/${this.request.lessonId}/${path}`, this.request.origin);
    const response = await fetch(url, {
      method: "POST",
      headers: { authorization: `Bearer ${this.config.secret}`, "content-type": "audio/wav" },
      body,
    });
    // The lesson ended on the Worker's side while the bot still heard the call.
    if (response.status === 409) void this.leave("ended");
    else if (!response.ok) throw new Error(`${url.pathname}: ${response.status} ${await response.text()}`);
  }

  #log(message: string) {
    console.log(`[${this.request.lessonId}] ${message}`);
  }
}
