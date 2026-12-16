import { cloudflare } from "@cloudflare/vite-plugin";
import solid from "@solidjs/vite-plugin";
import { defineConfig } from "vite";

export default defineConfig({
  // The Worker answers /_server itself, in dev as in production.
  plugins: [solid({ serverFunctions: { devMiddleware: false } }), cloudflare()],
  builder: {
    // The client build finds the server functions and the Worker build registers them, so the
    // client goes first. The Cloudflare plugin builds whatever is left.
    async buildApp(builder) {
      const { client } = builder.environments;
      if (client) await builder.build(client);
    },
  },
});
