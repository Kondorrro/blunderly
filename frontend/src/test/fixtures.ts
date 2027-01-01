import { Chess } from "chess.js";

import type {
  AnalysisLine,
  AnalyzeResponse,
  AnalyzedMove,
  GameAnalyzeResponse,
  MoveClassification,
  SideSummary,
} from "../types/analysis";
import type { SavedGameSummary } from "../types/games";

export function makeLine(overrides: Partial<AnalysisLine> = {}): AnalysisLine {
  return {
    multipv: 1,
    depth: 15,
    score_cp: 0,
    score_mate: null,
    best_move: null,
    pv_uci: [],
    pv_san: [],
    ...overrides,
  };
}

export function makeAnalysis(fen: string, line: Partial<AnalysisLine> = {}): AnalyzeResponse {
  const game = new Chess(fen);
  return {
    fen,
    turn: game.turn() === "w" ? "white" : "black",
    is_game_over: game.isGameOver(),
    lines: [makeLine(line)],
  };
}

const EMPTY_SUMMARY: SideSummary = {
  accuracy: 90,
  brilliant: 0,
  best: 0,
  excellent: 0,
  good: 0,
  inaccuracy: 0,
  mistake: 0,
  blunder: 0,
};

/** Build a game review by playing the given moves from the initial position. */
export function makeGame(
  moves: Array<[san: string, classification: MoveClassification]>
): GameAnalyzeResponse {
  const game = new Chess();
  const initialFen = game.fen();
  const analyzed = moves.map(([san, classification], index): AnalyzedMove => {
    const move = game.move(san);
    return {
      ply: index + 1,
      move_number: Math.floor(index / 2) + 1,
      color: move.color === "w" ? "white" : "black",
      san: move.san,
      uci: move.lan,
      fen_before: move.before,
      fen_after: move.after,
      eval_before_cp: 0,
      eval_before_mate: null,
      eval_after_cp: (index + 1) * 10,
      eval_after_mate: null,
      best_move_uci: move.lan,
      best_move_san: move.san,
      cp_loss: 0,
      win_loss: 0,
      accuracy: 100,
      classification,
    };
  });
  return {
    game_id: 1,
    metadata: { white: "Alice", black: "Bob", event: "", date: "", result: "*" },
    initial_fen: initialFen,
    initial_eval_cp: 0,
    initial_eval_mate: null,
    depth: 12,
    moves: analyzed,
    white: EMPTY_SUMMARY,
    black: EMPTY_SUMMARY,
  };
}

export function makeSummary(overrides: Partial<SavedGameSummary> = {}): SavedGameSummary {
  return {
    id: 1,
    created_at: "2027-01-01T12:00:00+00:00",
    white: "Alice",
    black: "Bob",
    event: "",
    date: "2026.12.31",
    result: "1-0",
    white_accuracy: 91.5,
    black_accuracy: 80,
    depth: 12,
    ply_count: 40,
    outcome: null,
    ...overrides,
  };
}
