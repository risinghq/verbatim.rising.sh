import { type Accessor, createSignal, onSettled } from "solid-js";
import {
  EXTENSION_ID,
  type ExtensionMessage,
  type ExtensionReply,
  type ExtensionStatus,
} from "@verbatim/contract";
import { issueToken, revokeToken } from "../data/account";

type ChromeRuntime = {
  sendMessage: (id: string, message: ExtensionMessage, callback: (reply: unknown) => void) => void;
  lastError?: { message?: string };
};

type Failure = { ok: false; error: string };

export const NOT_INSTALLED = "The extension is not installed in this browser.";

/** Chrome exposes `chrome.runtime` to a page only when an extension lists the page as externally connectable. */
function runtime(): ChromeRuntime | null {
  const chrome = (globalThis as { chrome?: { runtime?: ChromeRuntime } }).chrome;
  return chrome?.runtime?.sendMessage ? chrome.runtime : null;
}

function send<Reply>(message: ExtensionMessage): Promise<Reply | Failure> {
  const chrome = runtime();
  if (!chrome) return Promise.resolve({ ok: false, error: NOT_INSTALLED });
  return new Promise((resolve) => {
    chrome.sendMessage(EXTENSION_ID, message, (reply) => {
      const failure = chrome.lastError?.message;
      if (failure || !reply) {
        resolve({ ok: false, error: failure ?? "The extension did not answer." });
        return;
      }
      resolve(reply as Reply);
    });
  });
}

export const pingExtension = () => send<ExtensionStatus>({ type: "verbatim:ping" });

export const connectExtension = (token: string, account: string) =>
  send<ExtensionReply>({ type: "verbatim:connect", token, account });

export const allowMicrophone = () => send<ExtensionReply>({ type: "verbatim:allowMicrophone" });

/** Issues a token for this browser's extension; a token the extension refused is revoked at once. */
export async function linkExtension(account: string): Promise<ExtensionReply> {
  const issued = await issueToken("Chrome extension");
  const reply = await connectExtension(issued.token, account);
  if (!reply.ok) await revokeToken(issued.id);
  return reply;
}

/**
 * The extension's status, null until it first answers. Asked again whenever the
 * tab regains focus, so an install shows without a reload.
 */
export function createExtensionStatus(): { status: Accessor<ExtensionStatus | null>; check: () => void } {
  const [status, setStatus] = createSignal<ExtensionStatus | null>(null);
  const check = () => void pingExtension().then((answer) => setStatus(answer));
  onSettled(() => {
    check();
    const onVisible = () => {
      if (document.visibilityState === "visible") check();
    };
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", onVisible);
    };
  });
  return { status, check };
}
