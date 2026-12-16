import solid from "@solidjs/vite-plugin";
import { fileRoutes } from "filesystem-routing/vite";

/** How the app compiles. The site and its tests share it. */
export const app = [
  // Before `solid`, so it reads the exports of a route from the source.
  fileRoutes({ httpMethods: true }),
  solid({
    start: {
      middleware: "./src/middleware.ts",
      clientSetup: "./src/client-setup.ts",
      // The toolbar's import breaks the client entry without an error.
      devtools: false,
    },
    ssr: false,
    serverFunctions: true,
  }),
];
