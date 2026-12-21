import type { Page } from "playwright-core";

/**
 * Everything the bot knows about Meet's page. Meet changes its markup without
 * notice, so a broken join or a missing speaker name starts here.
 */
export const meet = {
  join: (page: Page) => page.getByRole("button", { name: /ask to join|join now/i }),
  // Shown instead of the join button while Meet still lists the bot's account
  // in the call, as after a crash. It moves that session here without a knock.
  switchHere: (page: Page) => page.getByRole("button", { name: /switch here/i }),
  withoutDevices: (page: Page) =>
    page.getByRole("button", { name: /continue without microphone and camera/i }),
  // The lobby has a leave button too, so only a button the lobby lacks proves
  // the bot was admitted. A CSS match, because a tip dialog hides the toolbar
  // from the accessibility tree while it stays on screen.
  inCall: (page: Page) =>
    page.locator("button[aria-label^='Raise hand' i], button[aria-label='Share screen' i]").first(),
  // Meet opens tips such as "Others may see your video differently" as modal
  // dialogs over the call. The leave button cannot be clicked under one.
  tip: (page: Page) => page.getByRole("button", { name: /^got it$/i }).first(),
  leave: (page: Page) => page.getByRole("button", { name: /leave call/i }),
  refused: (page: Page) =>
    page.getByText(/you can't join this call|denied your request|removed from the (call|meeting)/i),
};

/**
 * Runs in the page: the names on the tiles whose level meter shows speech.
 * A tile's first `QgSmzd` element is its meter, and it carries `sxlEM` only
 * while that person speaks. The name badge is the tile's only span with a
 * tooltip; buttons carry the others. The bot's own tile has the effects button.
 */
export function speakingNames(): string[] {
  const names = new Set<string>();
  for (const tile of document.querySelectorAll<HTMLElement>("[data-participant-id]")) {
    if (!tile.querySelector("[jsname=QgSmzd]")?.classList.contains("sxlEM")) continue;
    if (tile.querySelector("[aria-label='Backgrounds and effects']")) continue;
    const name = tile.querySelector("span[data-tooltip-id]")?.textContent?.trim();
    if (name) names.add(name);
  }
  return [...names];
}

/** Runs in the page: how many people other than the bot are in the call. */
export function othersInCall(): number {
  const ids = new Set<string>();
  for (const tile of document.querySelectorAll<HTMLElement>("[data-participant-id]")) {
    ids.add(tile.dataset.participantId ?? "");
  }
  return Math.max(0, ids.size - 1);
}
