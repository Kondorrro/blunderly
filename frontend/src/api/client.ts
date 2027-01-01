const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || "/api").replace(/\/$/, "");

/** Send a request to the backend and throw an error with a readable message if it fails. */
export async function request(
  path: string,
  init: RequestInit,
  fallbackMessage: string
): Promise<Response> {
  const response = await fetch(`${API_BASE_URL}${path}`, init);

  if (!response.ok) {
    let message = `${fallbackMessage} (HTTP ${response.status}).`;
    try {
      const errorBody = (await response.json()) as { detail?: unknown };
      if (typeof errorBody.detail === "string" && errorBody.detail.trim()) {
        message = errorBody.detail;
      }
    } catch {
      // Keep default error message when body is not JSON.
    }
    throw new Error(message);
  }

  return response;
}
