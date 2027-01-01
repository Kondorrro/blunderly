import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Chess, type PieceSymbol } from "chess.js";
import type { Arrow, BoardOrientation, Square } from "react-chessboard/dist/chessboard/types";

import { analyzeGame, analyzePosition } from "../api/analysis";
import type {
  AnalysisLine,
  AnalyzeResponse,
  AnalyzedMove,
  GameAnalyzeResponse,
  MoveClassification,
  Side,
} from "../types/analysis";
import type { SavedGame } from "../types/games";

const DEFAULT_DEPTH = 15;
const DEFAULT_GAME_DEPTH = 12;
const DEFAULT_MULTIPV = 2;
const AUTO_ANALYZE_DELAY_MS = 150;
const INITIAL_FEN = new Chess().fen();
const MATE_SCORE_CP = 1000;

function scoreToWhiteCp(
  scoreCp: number | null,
  scoreMate: number | null,
  turn: Side
): number {
  if (scoreMate !== null) {
    if (scoreMate === 0) {
      return turn === "white" ? -MATE_SCORE_CP : MATE_SCORE_CP;
    }
    return scoreMate > 0 ? MATE_SCORE_CP : -MATE_SCORE_CP;
  }
  if (scoreCp === null) {
    return 0;
  }
  return Math.max(-MATE_SCORE_CP, Math.min(MATE_SCORE_CP, scoreCp));
}

function cpToWinPercent(cpWhite: number): number {
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cpWhite)) - 1);
}

function classifyManualMove(
  before: AnalyzeResponse,
  after: AnalyzeResponse,
  uci: string
): MoveClassification | undefined {
  const lineBefore = before.lines[0];
  const lineAfter = after.lines[0];
  if (!lineBefore || !lineAfter) {
    return undefined;
  }

  const cpBeforeW = scoreToWhiteCp(lineBefore.score_cp, lineBefore.score_mate, before.turn);
  const cpAfterW = scoreToWhiteCp(lineAfter.score_cp, lineAfter.score_mate, after.turn);
  const winBeforeW = cpToWinPercent(cpBeforeW);
  const winAfterW = cpToWinPercent(cpAfterW);

  const winLoss =
    before.turn === "white"
      ? Math.max(0, winBeforeW - winAfterW)
      : Math.max(0, winAfterW - winBeforeW);

  const isBestMove = lineBefore.best_move !== null && lineBefore.best_move === uci;
  if (isBestMove || winLoss <= 0.5) {
    return "best";
  }
  if (winLoss <= 2.0) {
    return "excellent";
  }
  if (winLoss <= 5.0) {
    return "good";
  }
  if (winLoss <= 10.0) {
    return "inaccuracy";
  }
  if (winLoss <= 20.0) {
    return "mistake";
  }
  return "blunder";
}

export interface MoveBadge {
  square: Square;
  classification: MoveClassification;
}

interface SavedPgnGame {
  pgn: string;
  fens: string[];
  sanMoves: string[];
  uciMoves: string[];
  gameAnalysis: GameAnalyzeResponse;
}

export interface GameStatus {
  turn: Side;
  isCheck: boolean;
  isCheckmate: boolean;
  isDraw: boolean;
  isStalemate: boolean;
  isGameOver: boolean;
}

export function useChessAnalysis() {
  const [fens, setFens] = useState<string[]>([INITIAL_FEN]);
  const [sanMoves, setSanMoves] = useState<string[]>([]);
  const [uciMoves, setUciMoves] = useState<string[]>([]);
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [orientation, setOrientation] = useState<BoardOrientation>("white");

  const [depth, setDepth] = useState<number>(DEFAULT_DEPTH);
  const [multipv, setMultipv] = useState<number>(DEFAULT_MULTIPV);
  const [autoAnalyze, setAutoAnalyze] = useState<boolean>(true);

  const [analysis, setAnalysis] = useState<AnalyzeResponse | null>(null);
  const [analyzedFen, setAnalyzedFen] = useState<string | null>(null);
  const [analysesByFen, setAnalysesByFen] = useState<Record<string, AnalyzeResponse>>({});
  const [hoveredMultipv, setHoveredMultipv] = useState<number | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [fenError, setFenError] = useState<string | null>(null);

  const [gameDepth, setGameDepth] = useState<number>(DEFAULT_GAME_DEPTH);
  const [gameAnalysis, setGameAnalysis] = useState<GameAnalyzeResponse | null>(null);
  const [savedPgnGame, setSavedPgnGame] = useState<SavedPgnGame | null>(null);
  const [pgnBranchIndex, setPgnBranchIndex] = useState<number | null>(null);
  const [isAnalyzingGame, setIsAnalyzingGame] = useState<boolean>(false);
  const [gameError, setGameError] = useState<string | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const gameAbortRef = useRef<AbortController | null>(null);
  const currentFen = fens[currentIndex];

  const status: GameStatus = useMemo(() => {
    const game = new Chess(currentFen);
    return {
      turn: game.turn() === "w" ? "white" : "black",
      isCheck: game.isCheck(),
      isCheckmate: game.isCheckmate(),
      isDraw: game.isDraw(),
      isStalemate: game.isStalemate(),
      isGameOver: game.isGameOver(),
    };
  }, [currentFen]);

  const runAnalysis = useCallback(
    async (fenToAnalyze = currentFen, searchDepth = depth, linesCount = multipv) => {
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      setIsAnalyzing(true);
      setAnalysisError(null);

      try {
        const result = await analyzePosition(
          { fen: fenToAnalyze, depth: searchDepth, multipv: linesCount },
          controller.signal
        );
        if (!controller.signal.aborted) {
          setAnalysis(result);
          setAnalyzedFen(fenToAnalyze);
          setAnalysesByFen((prev) => ({ ...prev, [fenToAnalyze]: result }));
        }
      } catch (err) {
        if (controller.signal.aborted) {
          return;
        }
        setAnalysisError(err instanceof Error ? err.message : "Failed to analyze position.");
      } finally {
        // Whoever aborts the request owns the loading state from then on.
        if (!controller.signal.aborted) {
          setIsAnalyzing(false);
        }
      }
    },
    [currentFen, depth, multipv]
  );

  // Keep the position analysis responsive while reviewing a pre-analyzed PGN game.
  useEffect(() => {
    if (!autoAnalyze || isAnalyzingGame) {
      return;
    }
    // Wait briefly so stepping quickly through moves only analyzes the final position.
    setIsAnalyzing(true);
    const timer = window.setTimeout(() => {
      void runAnalysis(currentFen, depth, multipv);
    }, AUTO_ANALYZE_DELAY_MS);

    return () => {
      window.clearTimeout(timer);
      abortControllerRef.current?.abort();
      setIsAnalyzing(false);
    };
  }, [autoAnalyze, isAnalyzingGame, currentFen, depth, multipv, runAnalysis]);

  useEffect(() => {
    return () => {
      gameAbortRef.current?.abort();
    };
  }, []);

  const makeMove = useCallback(
    (sourceSquare: Square, targetSquare: Square, promotion: PieceSymbol = "q"): boolean => {
      const game = new Chess(currentFen);
      try {
        const move = game.move({
          from: sourceSquare,
          to: targetSquare,
          promotion,
        });
        if (!move) {
          return false;
        }
        const madeUci = `${move.from}${move.to}${move.promotion ?? ""}`;

        if (
          savedPgnGame !== null &&
          pgnBranchIndex === null &&
          currentIndex < uciMoves.length &&
          uciMoves[currentIndex] === madeUci
        ) {
          setCurrentIndex(currentIndex + 1);
          setFenError(null);
          return true;
        }

        const nextFens = [...fens.slice(0, currentIndex + 1), game.fen()];
        const nextMoves = [...sanMoves.slice(0, currentIndex), move.san];
        const nextUciMoves = [...uciMoves.slice(0, currentIndex), madeUci];
        setFens(nextFens);
        setSanMoves(nextMoves);
        setUciMoves(nextUciMoves);
        setCurrentIndex(nextFens.length - 1);
        setFenError(null);
        setGameError(null);

        if (savedPgnGame !== null) {
          setPgnBranchIndex((prev) => (prev === null ? currentIndex : Math.min(prev, currentIndex)));
        } else {
          setGameAnalysis(null);
        }
        return true;
      } catch {
        return false;
      }
    },
    [currentFen, fens, sanMoves, uciMoves, currentIndex, savedPgnGame, pgnBranchIndex]
  );

  const undoMove = useCallback(() => {
    setCurrentIndex((prev) => Math.max(0, prev - 1));
  }, []);

  const redoMove = useCallback(() => {
    setCurrentIndex((prev) => Math.min(fens.length - 1, prev + 1));
  }, [fens.length]);

  const goToMove = useCallback(
    (index: number) => {
      const clamped = Math.max(0, Math.min(fens.length - 1, index));
      setCurrentIndex(clamped);
    },
    [fens.length]
  );

  const resetBoard = useCallback(() => {
    gameAbortRef.current?.abort();
    setFens([INITIAL_FEN]);
    setSanMoves([]);
    setUciMoves([]);
    setCurrentIndex(0);
    setFenError(null);
    setAnalysis(null);
    setAnalyzedFen(null);
    setAnalysesByFen({});
    setAnalysisError(null);
    setGameAnalysis(null);
    setSavedPgnGame(null);
    setPgnBranchIndex(null);
    setGameError(null);
    setIsAnalyzingGame(false);
  }, []);

  const loadFen = useCallback((rawFen: string): boolean => {
    const trimmed = rawFen.trim();
    if (!trimmed) {
      setFenError("Please enter a FEN string.");
      return false;
    }
    try {
      const game = new Chess(trimmed);
      gameAbortRef.current?.abort();
      setFens([game.fen()]);
      setSanMoves([]);
      setUciMoves([]);
      setCurrentIndex(0);
      setFenError(null);
      setAnalysis(null);
      setAnalyzedFen(null);
      setAnalysesByFen({});
      setAnalysisError(null);
      setGameAnalysis(null);
      setSavedPgnGame(null);
      setPgnBranchIndex(null);
      setGameError(null);
      setIsAnalyzingGame(false);
      return true;
    } catch {
      setFenError("Invalid FEN position.");
      return false;
    }
  }, []);

  const showGame = useCallback((pgn: string, result: GameAnalyzeResponse) => {
    const nextFens = [result.initial_fen, ...result.moves.map((move) => move.fen_after)];
    const nextMoves = result.moves.map((move) => move.san);
    const nextUcis = result.moves.map((move) => move.uci);
    setGameAnalysis(result);
    setSavedPgnGame({
      pgn,
      fens: nextFens,
      sanMoves: nextMoves,
      uciMoves: nextUcis,
      gameAnalysis: result,
    });
    setPgnBranchIndex(null);
    setFens(nextFens);
    setSanMoves(nextMoves);
    setUciMoves(nextUcis);
    setCurrentIndex(0);
    setFenError(null);
    setAnalysis(null);
    setAnalyzedFen(null);
    setAnalysisError(null);
  }, []);

  const openGame = useCallback(
    (game: SavedGame) => {
      gameAbortRef.current?.abort();
      setIsAnalyzingGame(false);
      setGameError(null);
      showGame(game.pgn, game.analysis);
    },
    [showGame]
  );

  const analyzePgn = useCallback(
    async (rawPgn: string, searchDepth = gameDepth): Promise<boolean> => {
      const trimmed = rawPgn.trim();
      if (!trimmed) {
        setGameError("Please paste a PGN game first.");
        return false;
      }

      abortControllerRef.current?.abort();
      setIsAnalyzing(false);
      gameAbortRef.current?.abort();
      const controller = new AbortController();
      gameAbortRef.current = controller;

      // Keep the current review until the new one succeeds, so a failure does not lose it.
      setIsAnalyzingGame(true);
      setGameError(null);

      try {
        const result = await analyzeGame({ pgn: trimmed, depth: searchDepth }, controller.signal);
        if (controller.signal.aborted) {
          return false;
        }
        showGame(trimmed, result);
        return true;
      } catch (err) {
        if (controller.signal.aborted) {
          return false;
        }
        setGameError(err instanceof Error ? err.message : "Failed to analyze PGN game.");
        return false;
      } finally {
        if (gameAbortRef.current === controller) {
          setIsAnalyzingGame(false);
        }
      }
    },
    [gameDepth, showGame]
  );

  const reanalyzeGame = useCallback(() => {
    if (savedPgnGame) {
      void analyzePgn(savedPgnGame.pgn);
    }
  }, [savedPgnGame, analyzePgn]);

  const clearGameAnalysis = useCallback(() => {
    setGameAnalysis(null);
    setSavedPgnGame(null);
    setPgnBranchIndex(null);
    setGameError(null);
  }, []);

  const returnToGame = useCallback(() => {
    if (!savedPgnGame || pgnBranchIndex === null) {
      return;
    }
    setFens(savedPgnGame.fens);
    setSanMoves(savedPgnGame.sanMoves);
    setUciMoves(savedPgnGame.uciMoves);
    setGameAnalysis(savedPgnGame.gameAnalysis);
    setCurrentIndex(pgnBranchIndex);
    setPgnBranchIndex(null);
    setFenError(null);
    setGameError(null);
  }, [savedPgnGame, pgnBranchIndex]);

  const flipBoard = useCallback(() => {
    setOrientation((prev) => (prev === "white" ? "black" : "white"));
  }, []);

  const currentAnalysis = analyzedFen === currentFen ? analysis : null;

  const isInVariation = savedPgnGame !== null && pgnBranchIndex !== null;

  const selectedGameMove: AnalyzedMove | null =
    gameAnalysis && currentIndex > 0 && (!isInVariation || currentIndex <= pgnBranchIndex)
      ? gameAnalysis.moves[currentIndex - 1] ?? null
      : null;

  const nextGameMove: AnalyzedMove | null =
    gameAnalysis &&
    currentIndex < gameAnalysis.moves.length &&
    (!isInVariation || currentIndex <= pgnBranchIndex)
      ? gameAnalysis.moves[currentIndex] ?? null
      : null;

  const reviewTopLine: AnalysisLine | null = useMemo(() => {
    if (!gameAnalysis) {
      return null;
    }
    if (currentIndex === 0) {
      return {
        multipv: 1,
        depth: gameAnalysis.depth,
        score_cp: gameAnalysis.initial_eval_cp,
        score_mate: gameAnalysis.initial_eval_mate,
        best_move: nextGameMove?.best_move_uci ?? null,
        pv_uci: nextGameMove?.best_move_uci ? [nextGameMove.best_move_uci] : [],
        pv_san: nextGameMove?.best_move_san ? [nextGameMove.best_move_san] : [],
      };
    }
    if (!selectedGameMove) {
      return null;
    }
    return {
      multipv: 1,
      depth: gameAnalysis.depth,
      score_cp: selectedGameMove.eval_after_cp,
      score_mate: selectedGameMove.eval_after_mate,
      best_move: nextGameMove?.best_move_uci ?? null,
      pv_uci: nextGameMove?.best_move_uci ? [nextGameMove.best_move_uci] : [],
      pv_san: nextGameMove?.best_move_san ? [nextGameMove.best_move_san] : [],
    };
  }, [gameAnalysis, currentIndex, selectedGameMove, nextGameMove]);

  const topLine: AnalysisLine | null = currentAnalysis?.lines[0] ?? reviewTopLine;

  const bestMoveArrows: Arrow[] = useMemo(() => {
    const hoveredLine =
      hoveredMultipv !== null
        ? currentAnalysis?.lines.find((line) => line.multipv === hoveredMultipv)
        : undefined;
    const activeLine = hoveredLine ?? topLine;
    const move = activeLine?.best_move;
    if (!move || move.length < 4) {
      return [];
    }
    const from = move.slice(0, 2) as Square;
    const to = move.slice(2, 4) as Square;
    const color =
      hoveredLine && hoveredLine.multipv > 1
        ? "rgba(56, 189, 248, 0.85)"
        : "rgba(34, 197, 94, 0.85)";
    return [[from, to, color]];
  }, [topLine, currentAnalysis, hoveredMultipv]);

  const moveClassifications: Array<MoveClassification | undefined> | undefined = useMemo(() => {
    if (gameAnalysis && pgnBranchIndex === null) {
      return gameAnalysis.moves.map((move) => move.classification);
    }
    if (uciMoves.length === 0) {
      return undefined;
    }
    return uciMoves.map((uci, idx) => {
      if (gameAnalysis && pgnBranchIndex !== null && idx < pgnBranchIndex) {
        return gameAnalysis.moves[idx]?.classification;
      }
      const before = analysesByFen[fens[idx]];
      const after = analysesByFen[fens[idx + 1]];
      if (!before || !after) {
        return undefined;
      }
      return classifyManualMove(before, after, uci);
    });
  }, [gameAnalysis, pgnBranchIndex, uciMoves, analysesByFen, fens]);

  const currentMoveBadge: MoveBadge | null = useMemo(() => {
    if (currentIndex <= 0) {
      return null;
    }
    const uci = selectedGameMove?.uci ?? uciMoves[currentIndex - 1];
    const classification = moveClassifications?.[currentIndex - 1];
    if (!uci || uci.length < 4 || !classification) {
      return null;
    }
    return {
      square: uci.slice(2, 4) as Square,
      classification,
    };
  }, [currentIndex, selectedGameMove, uciMoves, moveClassifications]);

  return {
    currentFen,
    sanMoves,
    currentIndex,
    totalPositions: fens.length,
    orientation,
    status,
    depth,
    setDepth,
    multipv,
    setMultipv,
    autoAnalyze,
    setAutoAnalyze,
    analysis: currentAnalysis,
    topLine,
    hoveredMultipv,
    setHoveredMultipv,
    isAnalyzing,
    analysisError,
    fenError,
    bestMoveArrows,
    gameDepth,
    setGameDepth,
    gameAnalysis,
    selectedGameMove,
    moveClassifications,
    currentMoveBadge,
    isAnalyzingGame,
    gameError,
    canReturnToGame: isInVariation,
    pgnBranchIndex,
    makeMove,
    undoMove,
    redoMove,
    goToMove,
    resetBoard,
    returnToGame,
    loadFen,
    flipBoard,
    analyzePgn,
    openGame,
    reanalyzeGame,
    clearGameAnalysis,
    runAnalysis: () => runAnalysis(currentFen, depth, multipv),
  };
}
