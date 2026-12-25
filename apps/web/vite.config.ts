import { cloudflare } from "@cloudflare/vite-plugin";
import { ui } from "@risinghq/ui/vite";
import { defineConfig, type Plugin } from "vite";
import { app } from "./vite.app.ts";
import { signInAsSeeded } from "./vite.sign-in.ts";

/**
 * The build renders the page shell by loading the `ssr` bundle in Node, which
 * has no `cloudflare:workers`. The shell reads no binding, so an empty module
 * stands in. The deployed Worker is a bundle of its own and has the real one.
 */
const shellWithoutBindings: Plugin = {
  name: "shell-without-bindings",
  apply: "build",
  enforce: "pre",
  applyToEnvironment: (environment) => environment.name === "ssr",
  resolveId: (id) => (id === "cloudflare:workers" ? "\0no-bindings" : undefined),
  load: (id) => (id === "\0no-bindings" ? "export const env = {};" : undefined),
};

export default defineConfig(({ command }) => ({
  plugins: [
    ...app,
    ui({ context: "app" }),
    shellWithoutBindings,
    signInAsSeeded,
    // In dev the Worker is the one server environment, so all server code runs in workerd.
    cloudflare({
      viteEnvironment: { name: command === "build" ? "worker" : "ssr" },
      // Workers AI has no local runtime. A remote binding needs a Cloudflare
      // token at start, so it is opt-in: without it Whisper calls fail and a
      // lesson keeps its earlier lines.
      remoteBindings: process.env.VERBATIM_REMOTE_AI === "1",
    }),
  ],
}));
