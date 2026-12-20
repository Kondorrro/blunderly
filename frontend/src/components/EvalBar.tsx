import type { BoardOrientation } from "react-chessboard/dist/chessboard/types";

import type { AnalysisLine, Side } from "../types/analysis";

interface EvalBarProps {
  topLine: AnalysisLine | null;
  turn: Side;
  orientation: BoardOrientation;
  isCheckmate: boolean;
}

export function formatEvaluation(
  line: AnalysisLine | null,
  isCheckmate: boolean,
  turn: Side
): string {
  if (isCheckmate) {
    return turn === "white" ? "0-1" : "1-0";
  }
  if (!line) {
    return "0.00";
  }
  if (line.score_mate !== null) {
    if (line.score_mate === 0) {
      return "#";
    }
    const sign = line.score_mate > 0 ? "+" : "-";
    return `${sign}M${Math.abs(line.score_mate)}`;
  }
  if (line.score_cp !== null) {
    const pawns = line.score_cp / 100;
    const sign = pawns > 0 ? "+" : "";
    return `${sign}${pawns.toFixed(2)}`;
  }
  return "0.00";
}

function getWhiteFillPercent(
  line: AnalysisLine | null,
  isCheckmate: boolean,
  turn: Side
): number {
  if (isCheckmate) {
    return turn === "white" ? 0 : 100;
  }
  if (!line) {
    return 50;
  }
  if (line.score_mate !== null) {
    if (line.score_mate === 0) {
      return turn === "white" ? 0 : 100;
    }
    return line.score_mate > 0 ? 100 : 0;
  }
  if (line.score_cp !== null) {
    const normalized = 50 + 50 * Math.tanh(line.score_cp / 400);
    return Math.max(4, Math.min(96, normalized));
  }
  return 50;
}

export function EvalBar({ topLine, turn, orientation, isCheckmate }: EvalBarProps) {
  const whitePercent = getWhiteFillPercent(topLine, isCheckmate, turn);
  const label = formatEvaluation(topLine, isCheckmate, turn);
  const whiteLeading = whitePercent >= 50;
  const labelAtBottom = orientation === "white" ? whiteLeading : !whiteLeading;

  return (
    <div
      className="eval-bar"
      aria-label={`Position evaluation: ${label}`}
      role="meter"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(whitePercent)}
    >
      <div
        className="eval-bar__white"
        style={{
          height: `${whitePercent}%`,
          top: orientation === "black" ? 0 : "auto",
          bottom: orientation === "white" ? 0 : "auto",
        }}
      />
      <span
        className={`eval-bar__label ${whiteLeading ? "eval-bar__label--dark" : "eval-bar__label--light"} ${
          labelAtBottom ? "eval-bar__label--bottom" : "eval-bar__label--top"
        }`}
      >
        {label}
      </span>
    </div>
  );
}
