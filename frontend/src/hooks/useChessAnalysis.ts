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

const DEFAULT_DEPTH = 15;
const DEFAULT_GAME_DEPTH = 12;
const DEFAULT_MULTIPV = 2;
const INITIAL_FEN = new Chess().fen();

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
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [orientation, setOrientation] = useState<BoardOrientation>("white");

  const [depth, setDepth] = useState<number>(DEFAULT_DEPTH);
  const [multipv, setMultipv] = useState<number>(DEFAULT_MULTIPV);
  const [autoAnalyze, setAutoAnalyze] = useState<boolean>(true);

  const [analysis, setAnalysis] = useState<AnalyzeResponse | null>(null);
  const [analyzedFen, setAnalyzedFen] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [fenError, setFenError] = useState<string | null>(null);

  const [gameDepth, setGameDepth] = useState<number>(DEFAULT_GAME_DEPTH);
  const [gameAnalysis, setGameAnalysis] = useState<GameAnalyzeResponse | null>(null);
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
        }
      } catch (err) {
        if (controller.signal.aborted) {
          return;
        }
        setAnalysisError(err instanceof Error ? err.message : "Failed to analyze position.");
      } finally {
        if (abortControllerRef.current === controller) {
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
    void runAnalysis(currentFen, depth, multipv);

    return () => {
      abortControllerRef.current?.abort();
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
        const nextFens = [...fens.slice(0, currentIndex + 1), game.fen()];
        const nextMoves = [...sanMoves.slice(0, currentIndex), move.san];
        setFens(nextFens);
        setSanMoves(nextMoves);
        setCurrentIndex(nextFens.length - 1);
        setFenError(null);
        setGameAnalysis(null);
        setGameError(null);
        return true;
      } catch {
        return false;
      }
    },
    [currentFen, fens, sanMoves, currentIndex]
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
    setCurrentIndex(0);
    setFenError(null);
    setAnalysis(null);
    setAnalyzedFen(null);
    setAnalysisError(null);
    setGameAnalysis(null);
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
      setCurrentIndex(0);
      setFenError(null);
      setAnalysis(null);
      setAnalyzedFen(null);
      setAnalysisError(null);
      setGameAnalysis(null);
      setGameError(null);
      setIsAnalyzingGame(false);
      return true;
    } catch {
      setFenError("Invalid FEN position.");
      return false;
    }
  }, []);

  const analyzePgn = useCallback(
    async (rawPgn: string, searchDepth = gameDepth): Promise<boolean> => {
      const trimmed = rawPgn.trim();
      if (!trimmed) {
        setGameError("Please paste a PGN game first.");
        return false;
      }

      abortControllerRef.current?.abort();
      gameAbortRef.current?.abort();
      const controller = new AbortController();
      gameAbortRef.current = controller;

      setGameAnalysis(null);
      setIsAnalyzingGame(true);
      setGameError(null);

      try {
        const result = await analyzeGame({ pgn: trimmed, depth: searchDepth }, controller.signal);
        if (controller.signal.aborted) {
          return false;
        }
        const nextFens = [result.initial_fen, ...result.moves.map((move) => move.fen_after)];
        const nextMoves = result.moves.map((move) => move.san);
        setGameAnalysis(result);
        setFens(nextFens);
        setSanMoves(nextMoves);
        setCurrentIndex(0);
        setFenError(null);
        setAnalysis(null);
        setAnalyzedFen(null);
        setAnalysisError(null);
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
    [gameDepth]
  );

  const clearGameAnalysis = useCallback(() => {
    setGameAnalysis(null);
    setGameError(null);
  }, []);

  const flipBoard = useCallback(() => {
    setOrientation((prev) => (prev === "white" ? "black" : "white"));
  }, []);

  const currentAnalysis = analyzedFen === currentFen ? analysis : null;

  const selectedGameMove: AnalyzedMove | null =
    gameAnalysis && currentIndex > 0 ? gameAnalysis.moves[currentIndex - 1] ?? null : null;

  const nextGameMove: AnalyzedMove | null =
    gameAnalysis && currentIndex < gameAnalysis.moves.length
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
    const move = topLine?.best_move;
    if (!move || move.length < 4) {
      return [];
    }
    const from = move.slice(0, 2) as Square;
    const to = move.slice(2, 4) as Square;
    return [[from, to, "rgba(34, 197, 94, 0.85)"]];
  }, [topLine]);

  const moveClassifications: Array<MoveClassification | undefined> | undefined = useMemo(() => {
    if (!gameAnalysis) {
      return undefined;
    }
    return gameAnalysis.moves.map((move) => move.classification);
  }, [gameAnalysis]);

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
    isAnalyzing,
    analysisError,
    fenError,
    bestMoveArrows,
    gameDepth,
    setGameDepth,
    gameAnalysis,
    selectedGameMove,
    moveClassifications,
    isAnalyzingGame,
    gameError,
    makeMove,
    undoMove,
    redoMove,
    goToMove,
    resetBoard,
    loadFen,
    flipBoard,
    analyzePgn,
    clearGameAnalysis,
    runAnalysis: () => runAnalysis(currentFen, depth, multipv),
  };
}
