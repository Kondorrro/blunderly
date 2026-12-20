export type Side = "white" | "black";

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
