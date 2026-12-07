import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";

// Router factory used by TanStack Start on both the server and the client.
// Keeping it as a function makes request-scoped setup straightforward.
export const getRouter = () => {
  // Use a fresh QueryClient per request so server-rendered state is not shared.
  const queryClient = new QueryClient();

  const router = createRouter({
    routeTree,
    basepath: import.meta.env.BASE_URL.replace(/\/$/, "") || "/",
    context: { queryClient },
    scrollRestoration: true,
    // Let React Query decide when preloaded data should be refetched.
    defaultPreloadStaleTime: 0,
  });

  return router;
};
