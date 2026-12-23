/** The apps a lesson can be held in, besides our own room. */
export type CallApp = "meet" | "zoom";

const LINKS: Record<CallApp, RegExp> = {
  /** The one shape Meet gives out. */
  meet: /^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}$/,
  /** A meeting number or a personal link, on Zoom's own hosts. The query holds the passcode. */
  zoom: /^https:\/\/(?:[a-z0-9-]+\.)*zoom\.(?:us|com)\/(?:j\/\d{9,12}|my\/[\w.-]+)\/?(?:\?[\w=&.%-]*)?$/i,
};

/** The app a call link opens, or undefined when it is not a call link. */
export function callApp(url: string): CallApp | undefined {
  if (LINKS.meet.test(url)) return "meet";
  if (LINKS.zoom.test(url)) return "zoom";
  return undefined;
}
