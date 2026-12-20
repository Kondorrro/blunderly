import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Chess, type PieceSymbol } from "chess.js";
import type { Arrow, BoardOrientation, Square } from "react-chessboard/dist/chessboard/types";

import { analyzePosition } from "../api/analysis";
import type { AnalysisLine, AnalyzeResponse, Side } from "../types/analysis";

const DEFAULT_DEPTH = 15;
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

  const abortControllerRef = useRef<AbortController | null>(null);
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

  useEffect(() => {
    if (!autoAnalyze) {
      return;
    }
    void runAnalysis(currentFen, depth, multipv);

    return () => {
      abortControllerRef.current?.abort();
    };
  }, [autoAnalyze, currentFen, depth, multipv, runAnalysis]);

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
    setFens([INITIAL_FEN]);
    setSanMoves([]);
    setCurrentIndex(0);
    setFenError(null);
    setAnalysis(null);
    setAnalyzedFen(null);
    setAnalysisError(null);
  }, []);

  const loadFen = useCallback((rawFen: string): boolean => {
    const trimmed = rawFen.trim();
    if (!trimmed) {
      setFenError("Please enter a FEN string.");
      return false;
    }
    try {
      const game = new Chess(trimmed);
      setFens([game.fen()]);
      setSanMoves([]);
      setCurrentIndex(0);
      setFenError(null);
      setAnalysis(null);
      setAnalyzedFen(null);
      setAnalysisError(null);
      return true;
    } catch {
      setFenError("Invalid FEN position.");
      return false;
    }
  }, []);

  const flipBoard = useCallback(() => {
    setOrientation((prev) => (prev === "white" ? "black" : "white"));
  }, []);

  const currentAnalysis = analyzedFen === currentFen ? analysis : null;
  const topLine: AnalysisLine | null = currentAnalysis?.lines[0] ?? null;

  const bestMoveArrows: Arrow[] = useMemo(() => {
    const move = topLine?.best_move;
    if (!move || move.length < 4) {
      return [];
    }
    const from = move.slice(0, 2) as Square;
    const to = move.slice(2, 4) as Square;
    return [[from, to, "rgba(34, 197, 94, 0.85)"]];
  }, [topLine]);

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
    makeMove,
    undoMove,
    redoMove,
    goToMove,
    resetBoard,
    loadFen,
    flipBoard,
    runAnalysis: () => runAnalysis(currentFen, depth, multipv),
  };
}
