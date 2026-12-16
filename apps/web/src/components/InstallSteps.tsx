import { createCopy } from "../lib/copy";

const EXTENSIONS_PAGE = "chrome://extensions";

/**
 * How to load the extension unpacked from the zip the deploy serves.
 * Pages cannot link to chrome:// addresses, so the address is copied instead.
 */
export function InstallSteps() {
  const { copied, copy } = createCopy();
  return (
    <ol class="steps">
      <li>
        <strong>Download the extension</strong>
        <span>
          <a class="button primary" href="/verbatim-extension.zip" download="">
            Download Verbatim for Chrome
          </a>
        </span>
      </li>
      <li>
        <strong>Unzip it</strong>
        <span class="muted">Keep the folder somewhere it can stay, such as Documents.</span>
      </li>
      <li>
        <strong>Open Chrome's extensions page</strong>
        <span class="muted">
          Paste <code>{EXTENSIONS_PAGE}</code> into the address bar.{" "}
          <button type="button" class="button small" onClick={() => void copy(EXTENSIONS_PAGE)}>
            {copied() ? "Copied" : "Copy address"}
          </button>
        </span>
      </li>
      <li>
        <strong>Turn on Developer mode</strong>
        <span class="muted">The switch is in the top right corner.</span>
      </li>
      <li>
        <strong>Click Load unpacked and pick the folder</strong>
        <span class="muted">Then come back to this tab. It connects by itself.</span>
      </li>
    </ol>
  );
}
