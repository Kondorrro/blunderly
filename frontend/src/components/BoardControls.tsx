import { useState, type FormEvent } from "react";

import { PIECE_SETS, type PieceSetId } from "./pieceSets";

interface BoardControlsProps {
  currentFen: string;
  sanMoves: string[];
  currentIndex: number;
  totalPositions: number;
  fenError: string | null;
  pieceSet: PieceSetId;
  onPieceSetChange: (pieceSet: PieceSetId) => void;
  onUndo: () => void;
  onRedo: () => void;
  onGoToMove: (index: number) => void;
  onReset: () => void;
  onFlip: () => void;
  onLoadFen: (fen: string) => boolean;
}

export function BoardControls({
  currentFen,
  sanMoves,
  currentIndex,
  totalPositions,
  fenError,
  pieceSet,
  onPieceSetChange,
  onUndo,
  onRedo,
  onGoToMove,
  onReset,
  onFlip,
  onLoadFen,
}: BoardControlsProps) {
  const [fenInput, setFenInput] = useState("");

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (onLoadFen(fenInput)) {
      setFenInput("");
    }
  };

  const movePairs: Array<{ number: number; white?: string; black?: string; wIdx: number; bIdx: number }> = [];
  for (let i = 0; i < sanMoves.length; i += 2) {
    movePairs.push({
      number: i / 2 + 1,
      white: sanMoves[i],
      black: sanMoves[i + 1],
      wIdx: i + 1,
      bIdx: i + 2,
    });
  }

  return (
    <div className="controls-stack">
      <div className="card toolbar">
        <button className="btn" onClick={() => onGoToMove(0)} disabled={currentIndex === 0}>
          |&lt;
        </button>
        <button className="btn" onClick={onUndo} disabled={currentIndex === 0}>
          &lt; Back
        </button>
        <button className="btn" onClick={onRedo} disabled={currentIndex >= totalPositions - 1}>
          Next &gt;
        </button>
        <button
          className="btn"
          onClick={() => onGoToMove(totalPositions - 1)}
          disabled={currentIndex >= totalPositions - 1}
        >
          &gt;|
        </button>
        <button className="btn" onClick={onFlip}>
          Flip
        </button>
        <button className="btn btn--danger" onClick={onReset}>
          Reset
        </button>
        <label className="field field--inline piece-set-control">
          <span>Pieces</span>
          <select
            value={pieceSet}
            onChange={(event) => onPieceSetChange(event.target.value as PieceSetId)}
            aria-label="Chess piece set"
          >
            {PIECE_SETS.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <section className="card">
        <h2>Moves</h2>
        {movePairs.length === 0 ? (
          <p className="muted">Drag pieces on the board to start playing.</p>
        ) : (
          <div className="move-list">
            {movePairs.map((pair) => (
              <div key={pair.number} className="move-row">
                <span className="move-num">{pair.number}.</span>
                <button
                  className={`move-btn ${currentIndex === pair.wIdx ? "move-btn--active" : ""}`}
                  onClick={() => onGoToMove(pair.wIdx)}
                >
                  {pair.white}
                </button>
                {pair.black ? (
                  <button
                    className={`move-btn ${currentIndex === pair.bIdx ? "move-btn--active" : ""}`}
                    onClick={() => onGoToMove(pair.bIdx)}
                  >
                    {pair.black}
                  </button>
                ) : (
                  <span />
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="card">
        <h2>Load FEN</h2>
        <form className="fen-form" onSubmit={handleSubmit}>
          <input
            type="text"
            value={fenInput}
            onChange={(event) => setFenInput(event.target.value)}
            placeholder={currentFen}
            aria-label="FEN string"
          />
          <button className="btn" type="submit">
            Load
          </button>
        </form>
        {fenError && <p className="field-error">{fenError}</p>}
      </section>
    </div>
  );
}
