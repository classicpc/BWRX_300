import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";

export const getRouter = () => {
  // Make a fresh QueryClient for every request. If it lived at module level, one visitor's
  // cached data could leak into the next visitor's server-rendered page.
  const queryClient = new QueryClient();

  const router = createRouter({
    routeTree,
    basepath: import.meta.env.BASE_URL.replace(/\/$/, "") || "/",
    context: { queryClient },
    scrollRestoration: true,
    // Treat preloaded data as stale right away so React Query decides when to refetch.
    // Cache timing should be configured on the QueryClient, not here.
    defaultPreloadStaleTime: 0,
  });

  return router;
};
