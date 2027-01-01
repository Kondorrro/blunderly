export type Side = "white" | "black";

export type MoveClassification =
  | "brilliant"
  | "best"
  | "excellent"
  | "good"
  | "inaccuracy"
  | "mistake"
  | "blunder";

export interface AnalyzeRequest {
  fen: string;
  depth?: number;
  multipv?: number;
}

export interface AnalysisLine {
  multipv: number;
  depth: number;
  score_cp: number | null;
  score_mate: number | null;
  best_move: string | null;
  pv_uci: string[];
  pv_san: string[];
}

export interface AnalyzeResponse {
  fen: string;
  turn: Side;
  is_game_over: boolean;
  lines: AnalysisLine[];
}

export interface GameAnalyzeRequest {
  pgn: string;
  depth: number;
}

export interface GameMetadata {
  white: string;
  black: string;
  event: string;
  date: string;
  result: string;
}

export interface AnalyzedMove {
  ply: number;
  move_number: number;
  color: Side;
  san: string;
  uci: string;
  fen_before: string;
  fen_after: string;
  eval_before_cp: number | null;
  eval_before_mate: number | null;
  eval_after_cp: number | null;
  eval_after_mate: number | null;
  best_move_uci: string | null;
  best_move_san: string | null;
  cp_loss: number;
  win_loss: number;
  accuracy: number;
  classification: MoveClassification;
}

export interface SideSummary {
  accuracy: number;
  brilliant: number;
  best: number;
  excellent: number;
  good: number;
  inaccuracy: number;
  mistake: number;
  blunder: number;
}

export interface GameAnalyzeResponse {
  /** Id of the saved game, or null if it could not be saved. */
  game_id: number | null;
  metadata: GameMetadata;
  initial_fen: string;
  initial_eval_cp: number | null;
  initial_eval_mate: number | null;
  depth: number;
  moves: AnalyzedMove[];
  white: SideSummary;
  black: SideSummary;
}
