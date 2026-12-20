import type { AnalyzeRequest, AnalyzeResponse } from "../types/analysis";

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || "/api").replace(/\/$/, "");

export async function analyzePosition(
  payload: AnalyzeRequest,
  signal?: AbortSignal
): Promise<AnalyzeResponse> {
  const response = await fetch(`${API_BASE_URL}/analyze`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal,
  });

  if (!response.ok) {
    let message = `Analysis failed (HTTP ${response.status}).`;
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

  return (await response.json()) as AnalyzeResponse;
}
