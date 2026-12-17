/**
 * Reads where the clusters of a WebM recording start. Chrome's MediaRecorder
 * writes clusters of unknown size about every five seconds, each opening with
 * a Timecode element in milliseconds. The bytes before the first cluster are
 * the header. The header followed by any run of whole clusters is a file a
 * decoder plays, with its clock starting at that first cluster.
 */

const CLUSTER_ID = [0x1f, 0x43, 0xb6, 0x75];
const TIMECODE_ID = 0xe7;

export type Cluster = { offset: number; timeMs: number };

/** The length of an EBML variable-size integer, from the leading zero bits of its first byte. */
function vintLength(byte: number): number {
  for (let length = 1; length <= 8; length++) {
    if (byte & (0x80 >> (length - 1))) return length;
  }
  return 0;
}

function clusterTime(bytes: Uint8Array, at: number): number | null {
  const sizeLength = vintLength(bytes[at] ?? 0);
  if (sizeLength === 0) return null;
  let cursor = at + sizeLength;
  if (bytes[cursor] !== TIMECODE_ID) return null;
  const valueLength = vintLength(bytes[cursor + 1] ?? 0) === 1 ? bytes[cursor + 1]! & 0x7f : 0;
  if (valueLength < 1 || valueLength > 6) return null;
  cursor += 2;
  if (cursor + valueLength > bytes.length) return null;
  let time = 0;
  for (let i = 0; i < valueLength; i++) time = time * 256 + bytes[cursor + i]!;
  return time;
}

/**
 * The first cluster at or after `from` in `bytes`. A match needs the cluster
 * id followed by a size and a Timecode, so Opus data that happens to hold the
 * id bytes is skipped.
 */
export function nextCluster(bytes: Uint8Array, from = 0): Cluster | null {
  for (let at = from; at + CLUSTER_ID.length < bytes.length; at++) {
    if (CLUSTER_ID.every((byte, i) => bytes[at + i] === byte)) {
      const timeMs = clusterTime(bytes, at + CLUSTER_ID.length);
      if (timeMs !== null) return { offset: at, timeMs };
    }
  }
  return null;
}
