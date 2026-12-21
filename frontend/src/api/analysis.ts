import type {
  AnalyzeRequest,
  AnalyzeResponse,
  GameAnalyzeRequest,
  GameAnalyzeResponse,
} from "../types/analysis";

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || "/api").replace(/\/$/, "");

async function postJson<TResponse>(
  path: string,
  payload: unknown,
  fallbackMessage: string,
  signal?: AbortSignal
): Promise<TResponse> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal,
  });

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

  return (await response.json()) as TResponse;
}

export function analyzePosition(
  payload: AnalyzeRequest,
  signal?: AbortSignal
): Promise<AnalyzeResponse> {
  return postJson<AnalyzeResponse>("/analyze", payload, "Analysis failed", signal);
}

export function analyzeGame(
  payload: GameAnalyzeRequest,
  signal?: AbortSignal
): Promise<GameAnalyzeResponse> {
  return postJson<GameAnalyzeResponse>("/analyze/game", payload, "Game analysis failed", signal);
}
