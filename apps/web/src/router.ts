import { pageRoutes } from "virtual:file-routes";
import { createRouter, eagerPreload, intentPreload, pendingLinks } from "@solidjs/router";
import { fileRoutes } from "@solidjs/router/fs";

export const Router = createRouter({
  routes: fileRoutes(pageRoutes),
  preloadLinks: [intentPreload(), eagerPreload()],
  links: pendingLinks,
});
