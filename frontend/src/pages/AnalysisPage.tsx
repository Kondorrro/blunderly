import { useState } from "react";

import { AnalysisPanel } from "../components/AnalysisPanel";
import { BoardControls } from "../components/BoardControls";
import { ChessBoardView } from "../components/ChessBoardView";
import { EvalBar } from "../components/EvalBar";
import { DEFAULT_PIECE_SET, isPieceSetId, type PieceSetId } from "../components/pieceSets";
import { useChessAnalysis } from "../hooks/useChessAnalysis";

const PIECE_SET_STORAGE_KEY = "blunderly.pieceSet";

function readInitialPieceSet(): PieceSetId {
  try {
    const stored = window.localStorage.getItem(PIECE_SET_STORAGE_KEY);
    return isPieceSetId(stored) ? stored : DEFAULT_PIECE_SET;
  } catch {
    return DEFAULT_PIECE_SET;
  }
}

export function AnalysisPage() {
  const chess = useChessAnalysis();
  const [pieceSet, setPieceSet] = useState<PieceSetId>(readInitialPieceSet);

  const handlePieceSetChange = (nextSet: PieceSetId) => {
    setPieceSet(nextSet);
    try {
      window.localStorage.setItem(PIECE_SET_STORAGE_KEY, nextSet);
    } catch {
      // Ignore storage errors (e.g., restricted browsing mode).
    }
  };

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
          pieceSet={pieceSet}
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
          gameDepth={chess.gameDepth}
          gameAnalysis={chess.gameAnalysis}
          isAnalyzingGame={chess.isAnalyzingGame}
          gameError={chess.gameError}
          pieceSet={pieceSet}
          onPieceSetChange={handlePieceSetChange}
          onUndo={chess.undoMove}
          onRedo={chess.redoMove}
          onGoToMove={chess.goToMove}
          onReset={chess.resetBoard}
          onFlip={chess.flipBoard}
          onLoadFen={chess.loadFen}
          onGameDepthChange={chess.setGameDepth}
          onAnalyzePgn={chess.analyzePgn}
        />
      </aside>
    </div>
  );
}
