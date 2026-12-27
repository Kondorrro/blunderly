import type { AnalyzeResponse } from "../types/analysis";
import type { GameStatus } from "../hooks/useChessAnalysis";
import { formatEvaluation } from "./EvalBar";

interface AnalysisPanelProps {
  status: GameStatus;
  depth: number;
  onDepthChange: (depth: number) => void;
  multipv: number;
  onMultipvChange: (multipv: number) => void;
  autoAnalyze: boolean;
  onAutoAnalyzeChange: (enabled: boolean) => void;
  analysis: AnalyzeResponse | null;
  hoveredMultipv: number | null;
  onLineHover: (multipv: number | null) => void;
  onLineClick?: (uciMove: string) => void;
  isAnalyzing: boolean;
  error: string | null;
  onAnalyze: () => void;
}

function getStatusText(status: GameStatus): string {
  if (status.isCheckmate) {
    const winner = status.turn === "white" ? "Black" : "White";
    return `Checkmate — ${winner} wins`;
  }
  if (status.isStalemate) {
    return "Stalemate — Draw";
  }
  if (status.isDraw) {
    return "Draw";
  }
  const sideLabel = status.turn === "white" ? "White to move" : "Black to move";
  return status.isCheck ? `${sideLabel} (check)` : sideLabel;
}

export function AnalysisPanel({
  status,
  depth,
  onDepthChange,
  multipv,
  onMultipvChange,
  autoAnalyze,
  onAutoAnalyzeChange,
  analysis,
  hoveredMultipv,
  onLineHover,
  onLineClick,
  isAnalyzing,
  error,
  onAnalyze,
}: AnalysisPanelProps) {
  return (
    <section className="card">
      <div className="panel-header">
        <h2>Engine Analysis</h2>
        <span className="status-pill">{getStatusText(status)}</span>
      </div>

      <div className="analysis-controls">
        <label className="field">
          <span>Depth: {depth}</span>
          <input
            type="range"
            min={8}
            max={20}
            value={depth}
            onChange={(event) => onDepthChange(Number(event.target.value))}
          />
        </label>

        <label className="field field--inline">
          <span>Lines</span>
          <select
            value={multipv}
            onChange={(event) => onMultipvChange(Number(event.target.value))}
          >
            {[1, 2, 3, 4, 5].map((count) => (
              <option key={count} value={count}>
                {count}
              </option>
            ))}
          </select>
        </label>

        <label className="checkbox-field">
          <input
            type="checkbox"
            checked={autoAnalyze}
            onChange={(event) => onAutoAnalyzeChange(event.target.checked)}
          />
          <span>Auto-analyze</span>
        </label>

        <button className="btn btn--primary" onClick={onAnalyze} disabled={isAnalyzing}>
          {isAnalyzing ? "Analyzing..." : "Analyze"}
        </button>
      </div>

      {error && <div className="error-banner">{error}</div>}

      <div className="pv-list" onMouseLeave={() => onLineHover(null)}>
        {isAnalyzing && !analysis && <p className="muted">Running Stockfish evaluation...</p>}
        {!isAnalyzing && !error && !analysis && (
          <p className="muted">Click Analyze to evaluate the current position.</p>
        )}
        {analysis?.lines.map((line) => {
          const evalLabel = formatEvaluation(line, status.isCheckmate, status.turn);
          const isPositive =
            (line.score_mate !== null && line.score_mate > 0) ||
            (line.score_cp !== null && line.score_cp >= 0);
          const isActive = hoveredMultipv === line.multipv;
          return (
            <div
              key={line.multipv}
              className={`pv-row pv-row--interactive ${isActive ? "pv-row--active" : ""}`}
              onMouseEnter={() => onLineHover(line.multipv)}
              onClick={() => line.best_move && onLineClick?.(line.best_move)}
              title={line.best_move ? "Hover to preview arrow, click to play move" : undefined}
            >
              <span className={`eval-badge ${isPositive ? "eval-badge--pos" : "eval-badge--neg"}`}>
                {evalLabel}
              </span>
              <span className="pv-depth">d{line.depth}</span>
              <span className="pv-moves">
                {line.pv_san.length > 0 ? line.pv_san.slice(0, 10).join(" ") : "Game over"}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}
