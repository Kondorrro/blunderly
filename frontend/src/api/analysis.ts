import type {
  AnalyzeRequest,
  AnalyzeResponse,
  GameAnalyzeRequest,
  GameAnalyzeResponse,
} from "../types/analysis";
import { request } from "./client";

async function postJson<TResponse>(
  path: string,
  payload: unknown,
  fallbackMessage: string,
  signal?: AbortSignal
): Promise<TResponse> {
  const response = await request(
    path,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal,
    },
    fallbackMessage
  );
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
