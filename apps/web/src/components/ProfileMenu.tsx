import { ChevronsUpDown, LogOut, Settings } from "@lucide/solid";
import type { Me } from "@verbatim/contract";
import { useAccount } from "../lib/account";
import { Avatar } from "../ui";

const MENU_ID = "profile-menu";

function pairLine(me: Me): string {
  if (!me.partner) return "No partner";
  return me.role === "tutor" ? `Tutoring ${me.partner.name}` : `Learning with ${me.partner.name}`;
}

/** The signed-in person at the foot of the sidebar. The browser's popover handles Escape, outside clicks and focus. */
export function ProfileMenu() {
  const { me } = useAccount();
  let menu: HTMLDivElement | undefined;

  return (
    <div class="sidebar-foot">
      <button type="button" class="pair" popovertarget={MENU_ID}>
        <Avatar name={me().name} picture={me().picture} />
        <span class="pair-text">
          {me().name}
          <span class="pair-role">{pairLine(me())}</span>
        </span>
        <ChevronsUpDown class="pair-chevron" size={14} aria-hidden="true" />
      </button>
      <div id={MENU_ID} popover class="menu" data-elevation="overlay" ref={menu}>
        <p class="menu-account">{me().email}</p>
        <a class="menu-item" href="/settings" onClick={() => menu?.hidePopover()}>
          <Settings size={16} aria-hidden="true" />
          Settings
        </a>
        <form method="post" action="/logout">
          <button type="submit" class="menu-item danger">
            <LogOut size={16} aria-hidden="true" />
            Sign out
          </button>
        </form>
      </div>
    </div>
  );
}
