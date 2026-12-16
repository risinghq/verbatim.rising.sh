import initSqlJs, { type SqlJsStatic } from "sql.js";
import sqlWasmUrl from "sql.js/dist/sql-wasm-browser.wasm?url";
import type { DeckCard } from "@verbatim/contract";
import { packAnkiApkg, type AudioFetcher, type PackApkgOptions } from "./package";

let sqlPromise: Promise<SqlJsStatic> | null = null;
function loadSql(): Promise<SqlJsStatic> {
  sqlPromise ??= initSqlJs({ locateFile: () => sqlWasmUrl });
  return sqlPromise;
}

const fetchBrowserAudio: AudioFetcher = async (url) => {
  const res = await fetch(url, { credentials: "same-origin" });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error("Could not load a model recording, so nothing was exported. Try again.");
  return {
    bytes: new Uint8Array(await res.arrayBuffer()),
    contentType: res.headers.get("Content-Type"),
  };
};

/** Builds an Anki `.apkg` Blob in the browser, loading `sql.js` on demand. */
export async function buildAnkiApkg(
  cards: DeckCard[],
  options: Omit<PackApkgOptions, "fetchAudio"> = {},
): Promise<{ blob: Blob; audioCount: number }> {
  const sql = await loadSql();
  const { bytes, audioCount } = await packAnkiApkg(sql, cards, {
    ...options,
    fetchAudio: fetchBrowserAudio,
  });
  return {
    blob: new Blob([bytes.slice()], { type: "application/apkg" }),
    audioCount,
  };
}
