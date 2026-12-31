import ChevronsUpDown from "@lucide/solid/icons/chevrons-up-down";
import LogOut from "@lucide/solid/icons/log-out";
import Settings from "@lucide/solid/icons/settings";
import type { Me } from "../shared/people";
import { useAccount } from "../lib/account";
import { Avatar } from "../ui/Avatar";
import styles from "./ProfileMenu.module.css";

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
    <div class={styles.foot}>
      <button type="button" class={styles.pair} popovertarget={MENU_ID}>
        <Avatar name={me().name} picture={me().picture} />
        <span class={styles.text}>
          {me().name}
          <span class={styles.role}>{pairLine(me())}</span>
        </span>
        <ChevronsUpDown class={styles.chevron} size={14} aria-hidden="true" />
      </button>
      <div id={MENU_ID} popover class={styles.menu} ref={menu}>
        <p class={styles.account}>{me().email}</p>
        <a class={styles.item} href="/settings" onClick={() => menu?.hidePopover()}>
          <Settings size={16} aria-hidden="true" />
          Settings
        </a>
        <form method="post" action="/logout">
          <button type="submit" class={[styles.item, styles.danger]}>
            <LogOut size={16} aria-hidden="true" />
            Sign out
          </button>
        </form>
      </div>
    </div>
  );
}
