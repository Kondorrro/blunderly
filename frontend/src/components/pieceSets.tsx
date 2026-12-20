import type { CustomPieces, Piece } from "react-chessboard/dist/chessboard/types";

export type PieceSetId = "cburnett" | "merida" | "staunty" | "alpha" | "classic";

export interface PieceSetOption {
  id: PieceSetId;
  label: string;
}

export const PIECE_SETS: readonly PieceSetOption[] = [
  { id: "cburnett", label: "CBurnett" },
  { id: "merida", label: "Merida" },
  { id: "staunty", label: "Staunty" },
  { id: "alpha", label: "Alpha" },
  { id: "classic", label: "Classic" },
] as const;

export const DEFAULT_PIECE_SET: PieceSetId = "cburnett";

const ALL_PIECES: readonly Piece[] = [
  "wP",
  "wN",
  "wB",
  "wR",
  "wQ",
  "wK",
  "bP",
  "bN",
  "bB",
  "bR",
  "bQ",
  "bK",
];

export function isPieceSetId(value: string | null): value is PieceSetId {
  return value !== null && PIECE_SETS.some((option) => option.id === value);
}

export function buildCustomPieces(pieceSet: PieceSetId): CustomPieces | undefined {
  if (pieceSet === "classic") {
    return undefined;
  }

  const pieces: CustomPieces = {};
  for (const piece of ALL_PIECES) {
    pieces[piece] = ({ squareWidth }) => (
      <img
        src={`/pieces/${pieceSet}/${piece}.svg`}
        alt={piece}
        draggable={false}
        style={{
          width: squareWidth,
          height: squareWidth,
          display: "block",
          pointerEvents: "none",
          userSelect: "none",
        }}
      />
    );
  }
  return pieces;
}
