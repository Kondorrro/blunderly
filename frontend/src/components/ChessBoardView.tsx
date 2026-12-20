import { Chessboard } from "react-chessboard";
import type {
  Arrow,
  BoardOrientation,
  PromotionPieceOption,
  Square,
} from "react-chessboard/dist/chessboard/types";
import type { PieceSymbol } from "chess.js";

interface ChessBoardViewProps {
  fen: string;
  orientation: BoardOrientation;
  arrows: Arrow[];
  onMove: (sourceSquare: Square, targetSquare: Square, promotion?: PieceSymbol) => boolean;
}

export function ChessBoardView({ fen, orientation, arrows, onMove }: ChessBoardViewProps) {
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
