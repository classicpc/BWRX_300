type RuntimeErrorOptions = {
  mechanism?: "manual" | "onerror" | "unhandledrejection" | "react_error_boundary";
  handled?: boolean;
  severity?: "error" | "warning" | "info";
};

// Logs an error from the browser, along with the page it happened on. For now this only
// goes to the console. `_options` is accepted so a real error tracker can be plugged in
// later without changing every caller.
export function reportRuntimeError(
  error: unknown,
  context: Record<string, unknown> = {},
  _options?: RuntimeErrorOptions,
) {
  if (typeof window === "undefined") return;
  console.error("[runtime-error]", {
    source: "react_error_boundary",
    route: window.location.pathname,
    message: describeThrown(error),
    ...context,
  });
}

const MAX_SERIALIZED_LENGTH = 2000;

// Turns whatever was thrown (an Error, a failed Response, a string, or any object) into a
// short readable message. Anything that has to be JSON-stringified is capped in length.
function describeThrown(error: unknown): string {
  if (error instanceof Response) {
    return `Response ${error.status}${error.url ? ` at ${error.url}` : ""}`;
  }
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  const { message } = (error ?? {}) as { message?: unknown };
  if (typeof message === "string" && message.length > 0) return message;
  try {
    return JSON.stringify(error)?.slice(0, MAX_SERIALIZED_LENGTH) ?? String(error);
  } catch {
    return String(error);
  }
}
