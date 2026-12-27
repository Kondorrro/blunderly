import { forwardRef, useMemo } from "react";
import { Chessboard } from "react-chessboard";
import type {
  Arrow,
  BoardOrientation,
  CustomSquareProps,
  CustomSquareRenderer,
  PromotionPieceOption,
  Square,
} from "react-chessboard/dist/chessboard/types";
import type { PieceSymbol } from "chess.js";

import type { MoveBadge } from "../hooks/useChessAnalysis";
import { MoveClassificationBadge } from "./MoveClassificationBadge";
import { buildCustomPieces, type PieceSetId } from "./pieceSets";

interface ChessBoardViewProps {
  fen: string;
  orientation: BoardOrientation;
  arrows: Arrow[];
  pieceSet: PieceSetId;
  moveBadge?: MoveBadge | null;
  onMove: (sourceSquare: Square, targetSquare: Square, promotion?: PieceSymbol) => boolean;
}

export function ChessBoardView({
  fen,
  orientation,
  arrows,
  pieceSet,
  moveBadge,
  onMove,
}: ChessBoardViewProps) {
  const customPieces = useMemo(() => buildCustomPieces(pieceSet), [pieceSet]);

  const customSquare = useMemo<CustomSquareRenderer>(() => {
    const SquareRenderer = forwardRef<HTMLDivElement, CustomSquareProps>(
      ({ children, square, style }, ref) => (
        <div ref={ref} style={{ ...style, position: "relative" }}>
          {children}
          {moveBadge && moveBadge.square === square && (
            <MoveClassificationBadge classification={moveBadge.classification} variant="board" />
          )}
        </div>
      )
    );
    SquareRenderer.displayName = "BoardSquareWithBadge";
    return SquareRenderer as unknown as CustomSquareRenderer;
  }, [moveBadge]);

  const handlePieceDrop = (sourceSquare: Square, targetSquare: Square): boolean => {
    return onMove(sourceSquare, targetSquare);
  };

  const handlePromotionPieceSelect = (
    piece?: PromotionPieceOption,
    promoteFromSquare?: Square,
    promoteToSquare?: Square
  ): boolean => {
    if (!piece || !promoteFromSquare || !promoteToSquare) {
      return false;
    }
    const promotion = piece[1].toLowerCase() as PieceSymbol;
    return onMove(promoteFromSquare, promoteToSquare, promotion);
  };

  return (
    <div className="board-container">
      <Chessboard
        id="blunderly-board"
        position={fen}
        boardOrientation={orientation}
        onPieceDrop={handlePieceDrop}
        onPromotionPieceSelect={handlePromotionPieceSelect}
        customPieces={customPieces}
        customSquare={customSquare}
        customArrows={arrows}
        customLightSquareStyle={{ backgroundColor: "#eeeed2" }}
        customDarkSquareStyle={{ backgroundColor: "#769656" }}
        customBoardStyle={{
          borderRadius: "6px",
          boxShadow: "0 10px 30px rgba(0, 0, 0, 0.4)",
        }}
        animationDuration={150}
      />
    </div>
  );
}
