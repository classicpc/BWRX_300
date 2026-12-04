import { createStart, createCsrfMiddleware, createMiddleware } from "@tanstack/react-start";

import { renderErrorPage } from "./lib/error-page";

// Last line of defence for server errors: log what went wrong and show the friendly error
// page. Errors that already carry an HTTP status (like a 404 or a redirect) are rethrown so
// the router can handle them normally.
const errorMiddleware = createMiddleware().server(async ({ next }) => {
  try {
    return await next();
  } catch (error) {
    if (error != null && typeof error === "object" && "statusCode" in error) {
      throw error;
    }
    console.error(error);
    return new Response(renderErrorPage(), {
      status: 500,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }
});

// TanStack Start adds its own CSRF protection when this file doesn't exist. Since we now
// have a start.ts, that default is switched off, so we add it back by hand. It only checks
// server function calls, which are the ones that can change state.
const csrfMiddleware = createCsrfMiddleware({
  filter: (ctx) => ctx.handlerType === "serverFn",
});

// requestMiddleware runs on every request. functionMiddleware would only run on server
// functions, where whatever the client sends along can't be trusted. If you add more
// middleware later, push onto these lists instead of replacing them.
export const startInstance = createStart(() => ({
  requestMiddleware: [errorMiddleware, csrfMiddleware],
}));
