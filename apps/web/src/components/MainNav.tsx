import { For, Show } from "solid-js";
import { useLocation } from "@solidjs/router";
import AudioLines from "@lucide/solid/icons/audio-lines";
import Layers from "@lucide/solid/icons/layers";
import MessageCircleQuestionMark from "@lucide/solid/icons/message-circle-question-mark";
import Settings from "@lucide/solid/icons/settings";
import TrendingUp from "@lucide/solid/icons/trending-up";
import { useAccount } from "../lib/account";
import styles from "./MainNav.module.css";

type Section = { href: string; label: string; icon: typeof Layers; tone: string };

const REVIEW = "/review";

const SECTIONS: Section[] = [
  { href: "/", label: "Lessons", icon: AudioLines, tone: "blue" },
  { href: REVIEW, label: "Review", icon: Layers, tone: "orange" },
  { href: "/questions", label: "Questions", icon: MessageCircleQuestionMark, tone: "purple" },
  { href: "/trends", label: "Trends", icon: TrendingUp, tone: "green" },
  { href: "/settings", label: "Settings", icon: Settings, tone: "neutral" },
];

/** The links to the app's sections, with the one the page belongs to marked. */
export function MainNav() {
  const { me } = useAccount();
  const location = useLocation();
  // A page under a section belongs to it, and the lessons section holds each lesson and the room.
  const isWithin = (href: string) => {
    const path = `${location.pathname}/`;
    if (href === "/") return path.startsWith("/lessons/") || path.startsWith("/room/");
    return path.startsWith(`${href}/`);
  };
  /** The router removes a "page" it wrote when the address changes, so a page further in needs its own value. */
  const current = (href: string) => {
    if (location.pathname === href) return "page";
    return isWithin(href) ? "true" : undefined;
  };

  return (
    <nav class={styles.nav} aria-label="Main">
      <For each={SECTIONS}>
        {(section) => (
          <a href={section.href} class={styles.link} preload="eager" aria-current={current(section.href)}>
            <section.icon class={styles.icon} data-tone={section.tone} size={16} aria-hidden="true" />
            <span>{section.label}</span>
            <Show when={section.href === REVIEW && me().dueCards > 0}>
              <span class={styles.count} aria-label={`${me().dueCards} due`}>
                {me().dueCards}
              </span>
            </Show>
          </a>
        )}
      </For>
    </nav>
  );
}
