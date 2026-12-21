import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Subprocess } from "bun";
import { RATE } from "./chunker";

/** The sound card of one call: Chrome plays the call into it and the bot records it. */
export type Sound = {
  /** The PULSE_SERVER value that points Chrome at this call's sink. */
  server: string;
  /** Records the sink as 16-bit mono frames at RATE, each with the wall clock time it started. */
  record: (onFrame: (pcm: Int16Array, at: number) => void) => void;
  stop: () => Promise<void>;
};

const SINK = "call";

/**
 * Starts a PulseAudio server with one null sink for one call. Chrome decodes a
 * call's audio only while an output device plays it, and Meet keeps that audio
 * out of reach of the page, so the bot records what Chrome plays. A server per
 * call keeps two calls from hearing each other.
 */
export async function startSound(): Promise<Sound> {
  const dir = await mkdtemp(join(tmpdir(), "verbatim-sound-"));
  const socket = join(dir, "native");
  const server = `unix:${socket}`;
  const config = [
    `load-module module-native-protocol-unix auth-anonymous=1 socket=${socket}`,
    `load-module module-null-sink sink_name=${SINK}`,
    `set-default-sink ${SINK}`,
  ].join("\n");
  await Bun.write(join(dir, "default.pa"), config);
  const env = { ...process.env, PULSE_RUNTIME_PATH: dir, PULSE_STATE_PATH: dir };
  const pulse = Bun.spawn(
    ["pulseaudio", "-n", "-F", join(dir, "default.pa"), "--exit-idle-time=-1", "--use-pid-file=no"],
    { env, stdio: ["ignore", "ignore", "ignore"] },
  );
  let recorder: Subprocess<"ignore", "pipe", "ignore"> | undefined;
  const stop = async () => {
    recorder?.kill();
    pulse.kill();
    await Promise.all([recorder?.exited, pulse.exited]);
    await rm(dir, { recursive: true, force: true });
  };
  const record = (onFrame: (pcm: Int16Array, at: number) => void) => {
    recorder = Bun.spawn(
      [
        "parec",
        `--server=${server}`,
        `--device=${SINK}.monitor`,
        "--format=s16le",
        `--rate=${RATE}`,
        "--channels=1",
        "--latency-msec=100",
      ],
      { stdio: ["ignore", "pipe", "ignore"] },
    );
    void readFrames(recorder.stdout, onFrame);
  };
  try {
    await waitFor(socket, pulse);
    return { server, record, stop };
  } catch (cause) {
    await stop();
    throw cause;
  }
}

/** Cuts the recorder's byte stream into whole samples; a read can end mid-sample. */
export async function readFrames(
  stream: AsyncIterable<Uint8Array>,
  onFrame: (pcm: Int16Array, at: number) => void,
) {
  let rest = new Uint8Array(0);
  for await (const chunk of stream) {
    const bytes = new Uint8Array(rest.length + chunk.length);
    bytes.set(rest);
    bytes.set(chunk, rest.length);
    const whole = bytes.length - (bytes.length % 2);
    rest = bytes.slice(whole);
    if (whole === 0) continue;
    const pcm = new Int16Array(bytes.buffer, 0, whole / 2);
    onFrame(pcm, Date.now() - (pcm.length / RATE) * 1000);
  }
}

async function waitFor(socket: string, pulse: Subprocess) {
  for (let tries = 0; tries < 100; tries += 1) {
    if (pulse.exitCode !== null) throw new Error(`PulseAudio exited with ${pulse.exitCode}`);
    if (
      await stat(socket).then(
        () => true,
        () => false,
      )
    )
      return;
    await Bun.sleep(50);
  }
  throw new Error("PulseAudio did not open its socket");
}
