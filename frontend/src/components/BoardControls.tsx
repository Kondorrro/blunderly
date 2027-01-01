import { useState, type ChangeEvent, type FormEvent } from "react";

import { MoveClassificationBadge } from "./MoveClassificationBadge";
import { PIECE_SETS, type PieceSetId } from "./pieceSets";
import type { GameAnalyzeResponse, MoveClassification } from "../types/analysis";

interface BoardControlsProps {
  currentFen: string;
  sanMoves: string[];
  currentIndex: number;
  totalPositions: number;
  fenError: string | null;
  gameDepth: number;
  gameAnalysis: GameAnalyzeResponse | null;
  moveClassifications?: Array<MoveClassification | undefined>;
  isAnalyzingGame: boolean;
  gameError: string | null;
  canReturnToGame: boolean;
  pgnBranchIndex: number | null;
  pieceSet: PieceSetId;
  onPieceSetChange: (pieceSet: PieceSetId) => void;
  onUndo: () => void;
  onRedo: () => void;
  onGoToMove: (index: number) => void;
  onReset: () => void;
  onReturnToGame: () => void;
  onFlip: () => void;
  onLoadFen: (fen: string) => boolean;
  onGameDepthChange: (depth: number) => void;
  onAnalyzePgn: (pgn: string) => Promise<boolean>;
  onReanalyzeGame: () => void;
}

export function BoardControls({
  currentFen,
  sanMoves,
  currentIndex,
  totalPositions,
  fenError,
  gameDepth,
  gameAnalysis,
  moveClassifications,
  isAnalyzingGame,
  gameError,
  canReturnToGame,
  pgnBranchIndex,
  pieceSet,
  onPieceSetChange,
  onUndo,
  onRedo,
  onGoToMove,
  onReset,
  onReturnToGame,
  onFlip,
  onLoadFen,
  onGameDepthChange,
  onAnalyzePgn,
  onReanalyzeGame,
}: BoardControlsProps) {
  const [fenInput, setFenInput] = useState("");
  const [pgnInput, setPgnInput] = useState("");
  const [fileError, setFileError] = useState<string | null>(null);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (onLoadFen(fenInput)) {
      setFenInput("");
    }
  };

  const handlePgnSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (await onAnalyzePgn(pgnInput)) {
      setPgnInput("");
    }
  };

  const handlePgnFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      try {
        setPgnInput(await file.text());
        setFileError(null);
      } catch {
        setFileError("Could not read the selected PGN file.");
      }
    }
    event.target.value = "";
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
        <div className="panel-header">
          <h2>Moves</h2>
          {canReturnToGame && (
            <button
              type="button"
              className="btn btn--variation"
              onClick={onReturnToGame}
              title="Discard custom moves and return to the PGN game position"
            >
              Back to game
            </button>
          )}
        </div>
        {movePairs.length === 0 ? (
          <p className="muted">Drag pieces on the board to start playing.</p>
        ) : (
          <div className="move-list">
            {movePairs.map((pair) => {
              const whiteClass = moveClassifications?.[pair.wIdx - 1];
              const blackClass = moveClassifications?.[pair.bIdx - 1];
              const isWhiteCustom = pgnBranchIndex !== null && pair.wIdx - 1 >= pgnBranchIndex;
              const isBlackCustom = pgnBranchIndex !== null && pair.bIdx - 1 >= pgnBranchIndex;
              return (
                <div key={pair.number} className="move-row">
                  <span className="move-num">{pair.number}.</span>
                  <button
                    className={`move-btn ${isWhiteCustom ? "move-btn--custom" : ""} ${currentIndex === pair.wIdx ? "move-btn--active" : ""}`}
                    onClick={() => onGoToMove(pair.wIdx)}
                  >
                    <span>{pair.white}</span>
                    {whiteClass && (
                      <MoveClassificationBadge classification={whiteClass} variant="inline" />
                    )}
                  </button>
                  {pair.black ? (
                    <button
                      className={`move-btn ${isBlackCustom ? "move-btn--custom" : ""} ${currentIndex === pair.bIdx ? "move-btn--active" : ""}`}
                      onClick={() => onGoToMove(pair.bIdx)}
                    >
                      <span>{pair.black}</span>
                      {blackClass && (
                        <MoveClassificationBadge classification={blackClass} variant="inline" />
                      )}
                    </button>
                  ) : (
                    <span />
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="card">
        <h2>Load PGN game</h2>
        <form className="pgn-form" onSubmit={handlePgnSubmit}>
          <label className="field">
            <span>Paste a game or choose a .pgn file</span>
            <textarea
              value={pgnInput}
              onChange={(event) => {
                setPgnInput(event.target.value);
                setFileError(null);
              }}
              placeholder={'[White "Player 1"]\n[Black "Player 2"]\n\n1. e4 e5 2. Nf3 Nc6 *'}
              aria-label="PGN game"
              rows={7}
              disabled={isAnalyzingGame}
            />
          </label>
          <div className="pgn-actions">
            <label className="btn file-button">
              Choose PGN file
              <input type="file" accept=".pgn,text/plain" onChange={handlePgnFile} disabled={isAnalyzingGame} />
            </label>
            <label className="field field--inline pgn-depth">
              <span>Depth</span>
              <select
                value={gameDepth}
                onChange={(event) => onGameDepthChange(Number(event.target.value))}
                disabled={isAnalyzingGame}
                aria-label="PGN analysis depth"
              >
                {[8, 10, 12, 14, 16, 18, 20].map((value) => (
                  <option key={value} value={value}>{value}</option>
                ))}
              </select>
            </label>
            <button className="btn btn--primary" type="submit" disabled={isAnalyzingGame || !pgnInput.trim()}>
              {isAnalyzingGame ? "Analyzing game..." : "Load and analyze"}
            </button>
          </div>
        </form>
        {fileError && <p className="field-error">{fileError}</p>}
        {isAnalyzingGame && <p className="muted pgn-progress">Stockfish is analyzing each position. This can take a while.</p>}
        {gameError && <p className="field-error">{gameError}</p>}
        {gameAnalysis && (
          <div className="pgn-summary">
            <strong>{gameAnalysis.metadata.white} vs {gameAnalysis.metadata.black}</strong>
            <span>{gameAnalysis.moves.length} half-moves · {gameAnalysis.metadata.result} · depth {gameAnalysis.depth}</span>
            <span>Accuracy: White {gameAnalysis.white.accuracy}% · Black {gameAnalysis.black.accuracy}%</span>
            {gameAnalysis.game_id === null && (
              <span className="field-error">The game was analyzed but could not be saved.</span>
            )}
            <button
              type="button"
              className="btn pgn-summary__again"
              onClick={onReanalyzeGame}
              disabled={isAnalyzingGame}
            >
              Analyze again at depth {gameDepth}
            </button>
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
