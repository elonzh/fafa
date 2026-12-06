import { createRootRoute, createRoute, createRouter } from "@tanstack/react-router";
import { App } from "@/App";

export interface LibrarySearch {
  article?: string;
  tab?: "style" | "deliver";
}

const rootRoute = createRootRoute({
  component: App,
});

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  component: () => null,
});

const libraryRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/libraries/$libraryId",
  validateSearch: (search: Record<string, unknown>): LibrarySearch => ({
    ...(typeof search.article === "string" && search.article.length > 0 ? { article: search.article } : {}),
    ...(search.tab === "deliver" ? { tab: "deliver" } : {}),
  }),
  component: () => null,
});

const routeTree = rootRoute.addChildren([indexRoute, libraryRoute]);

export const router = createRouter({
  routeTree,
  defaultNotFoundComponent: () => null,
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
