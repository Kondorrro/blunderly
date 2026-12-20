import { AnalysisPanel } from "../components/AnalysisPanel";
import { BoardControls } from "../components/BoardControls";
import { ChessBoardView } from "../components/ChessBoardView";
import { EvalBar } from "../components/EvalBar";
import { useChessAnalysis } from "../hooks/useChessAnalysis";

export function AnalysisPage() {
  const chess = useChessAnalysis();

  return (
    <div className="analysis-layout">
      <div className="board-stage">
        <EvalBar
          topLine={chess.topLine}
          turn={chess.status.turn}
          orientation={chess.orientation}
          isCheckmate={chess.status.isCheckmate}
        />
        <ChessBoardView
          fen={chess.currentFen}
          orientation={chess.orientation}
          arrows={chess.bestMoveArrows}
          onMove={chess.makeMove}
        />
      </div>

      <aside className="side-column">
        <AnalysisPanel
          status={chess.status}
          depth={chess.depth}
          onDepthChange={chess.setDepth}
          multipv={chess.multipv}
          onMultipvChange={chess.setMultipv}
          autoAnalyze={chess.autoAnalyze}
          onAutoAnalyzeChange={chess.setAutoAnalyze}
          analysis={chess.analysis}
          isAnalyzing={chess.isAnalyzing}
          error={chess.analysisError}
          onAnalyze={chess.runAnalysis}
        />

        <BoardControls
          currentFen={chess.currentFen}
          sanMoves={chess.sanMoves}
          currentIndex={chess.currentIndex}
          totalPositions={chess.totalPositions}
          fenError={chess.fenError}
          onUndo={chess.undoMove}
          onRedo={chess.redoMove}
          onGoToMove={chess.goToMove}
          onReset={chess.resetBoard}
          onFlip={chess.flipBoard}
          onLoadFen={chess.loadFen}
        />
      </aside>
    </div>
  );
}
