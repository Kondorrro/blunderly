import type { GameAnalyzeResponse } from "./analysis";

export type Outcome = "win" | "loss" | "draw";

export interface SavedGameSummary {
  id: number;
  created_at: string;
  white: string;
  black: string;
  event: string;
  date: string;
  result: string;
  white_accuracy: number;
  black_accuracy: number;
  depth: number;
  ply_count: number;
  /** From the user's side; null if they did not play or the game is unfinished. */
  outcome: Outcome | null;
}

export interface SavedGameList {
  games: SavedGameSummary[];
  total: number;
}

export interface SavedGame {
  id: number;
  pgn: string;
  analysis: GameAnalyzeResponse;
}
