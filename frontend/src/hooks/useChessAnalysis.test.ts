import { act, renderHook } from "@testing-library/react";
import { Chess } from "chess.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { analyzeGame, analyzePosition } from "../api/analysis";
import { makeAnalysis, makeGame } from "../test/fixtures";
import type { AnalysisLine, AnalyzeResponse, GameAnalyzeResponse } from "../types/analysis";
import { useChessAnalysis } from "./useChessAnalysis";

vi.mock("../api/analysis", () => ({ analyzePosition: vi.fn(), analyzeGame: vi.fn() }));

const DEBOUNCE_MS = 150;
const INITIAL_FEN = new Chess().fen();
const analyzePositionMock = vi.mocked(analyzePosition);
const analyzeGameMock = vi.mocked(analyzeGame);

function setup() {
  return renderHook(() => useChessAnalysis()).result;
}

type Hook = ReturnType<typeof setup>;

async function settle(ms = DEBOUNCE_MS) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

function play(hook: Hook, from: string, to: string, promotion?: "q" | "n"): boolean {
  let accepted = false;
  act(() => {
    accepted = hook.current.makeMove(from as "e2", to as "e4", promotion);
  });
  return accepted;
}

async function loadGame(hook: Hook, game: GameAnalyzeResponse) {
  analyzeGameMock.mockResolvedValueOnce(game);
  await act(async () => {
    await hook.current.analyzePgn("pgn");
  });
}

function requestedFens(): string[] {
  return analyzePositionMock.mock.calls.map(([payload]) => payload.fen);
}

/** Leave requests pending until resolved by hand, rejecting them on abort like fetch does. */
function holdRequests() {
  const pending: Array<{ signal: AbortSignal; resolve: (result: AnalyzeResponse) => void }> = [];
  analyzePositionMock.mockImplementation(
    (_payload, signal) =>
      new Promise((resolve, reject) => {
        signal!.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
        pending.push({ signal: signal!, resolve });
      })
  );
  return pending;
}

beforeEach(() => {
  vi.useFakeTimers();
  analyzeGameMock.mockReset();
  analyzePositionMock.mockReset();
  analyzePositionMock.mockImplementation(async ({ fen }) => makeAnalysis(fen));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("automatic analysis", () => {
  it("analyzes only the final position when stepping quickly", async () => {
    const hook = setup();
    play(hook, "e2", "e4");
    await settle(DEBOUNCE_MS - 1);
    play(hook, "e7", "e5");
    await settle(DEBOUNCE_MS - 1);
    expect(analyzePositionMock).not.toHaveBeenCalled();
    expect(hook.current.isAnalyzing).toBe(true);

    await settle(1);

    expect(requestedFens()).toEqual([hook.current.currentFen]);
    expect(hook.current.isAnalyzing).toBe(false);
    expect(hook.current.analysis?.fen).toBe(hook.current.currentFen);
  });

  it("aborts the running request and stays busy when the position changes", async () => {
    const pending = holdRequests();
    const hook = setup();
    await settle();

    play(hook, "e2", "e4");
    await settle(0);
    expect(pending[0].signal.aborted).toBe(true);
    expect(hook.current.isAnalyzing).toBe(true);
    expect(hook.current.analysisError).toBeNull();

    await settle();
    await act(async () => pending[1].resolve(makeAnalysis(hook.current.currentFen)));
    expect(hook.current.isAnalyzing).toBe(false);
  });

  it("stops and clears the busy state when switched off", async () => {
    const pending = holdRequests();
    const hook = setup();
    await settle();

    act(() => hook.current.setAutoAnalyze(false));
    await settle();

    expect(pending[0].signal.aborted).toBe(true);
    expect(hook.current.isAnalyzing).toBe(false);
    play(hook, "e2", "e4");
    await settle();
    expect(pending).toHaveLength(1);
  });

  it("reports a failed analysis", async () => {
    analyzePositionMock.mockRejectedValue(new Error("Engine down"));
    const hook = setup();
    await settle();

    expect(hook.current.analysisError).toBe("Engine down");
    expect(hook.current.isAnalyzing).toBe(false);
  });
});

describe("moves and positions", () => {
  it("rejects illegal moves", () => {
    const hook = setup();
    expect(play(hook, "e2", "e5")).toBe(false);
    expect(hook.current.currentFen).toBe(INITIAL_FEN);
  });

  it("drops later moves when playing from an earlier position", () => {
    const hook = setup();
    play(hook, "e2", "e4");
    play(hook, "e7", "e5");
    act(() => hook.current.undoMove());
    play(hook, "c7", "c5");

    expect(hook.current.sanMoves).toEqual(["e4", "c5"]);
    expect(hook.current.currentIndex).toBe(2);
  });

  it("keeps navigation within bounds", () => {
    const hook = setup();
    play(hook, "e2", "e4");
    act(() => hook.current.redoMove());
    expect(hook.current.currentIndex).toBe(1);
    act(() => hook.current.goToMove(99));
    expect(hook.current.currentIndex).toBe(1);
    act(() => hook.current.goToMove(-5));
    act(() => hook.current.undoMove());
    expect(hook.current.currentIndex).toBe(0);
  });

  it("promotes to the chosen piece", () => {
    const hook = setup();
    act(() => void hook.current.loadFen("7k/P7/8/8/8/8/8/K7 w - - 0 1"));
    expect(play(hook, "a7", "a8", "n")).toBe(true);
    expect(hook.current.sanMoves).toEqual(["a8=N"]);
  });

  it("keeps the position when the FEN is invalid", () => {
    const hook = setup();
    play(hook, "e2", "e4");
    const fen = hook.current.currentFen;
    act(() => void hook.current.loadFen("nonsense"));

    expect(hook.current.fenError).toBe("Invalid FEN position.");
    expect(hook.current.currentFen).toBe(fen);
  });

  it("detects checkmate", () => {
    const hook = setup();
    play(hook, "f2", "f3");
    play(hook, "e7", "e5");
    play(hook, "g2", "g4");
    play(hook, "d8", "h4");
    expect(hook.current.status).toMatchObject({ isCheckmate: true, isGameOver: true, turn: "white" });
  });
});

describe("manual move classification", () => {
  async function classify(before: Partial<AnalysisLine>, after: Partial<AnalysisLine>) {
    analyzePositionMock.mockImplementation(async ({ fen }) =>
      makeAnalysis(fen, fen === INITIAL_FEN ? before : after)
    );
    const hook = setup();
    await settle();
    play(hook, "e2", "e4");
    await settle();
    return hook.current.currentMoveBadge;
  }

  it.each([
    [0, "best"],
    [-10, "excellent"],
    [-40, "good"],
    [-80, "inaccuracy"],
    [-150, "mistake"],
    [-400, "blunder"],
  ])("rates a move that changes the evaluation to %i cp as %s", async (scoreCp, expected) => {
    const badge = await classify({ score_cp: 0, best_move: "d2d4" }, { score_cp: scoreCp });
    expect(badge).toEqual({ square: "e4", classification: expected });
  });

  it("rates the engine's choice as best even if the evaluation drops", async () => {
    const badge = await classify({ score_cp: 0, best_move: "e2e4" }, { score_cp: -80 });
    expect(badge?.classification).toBe("best");
  });

  it("rates allowing a forced mate as a blunder", async () => {
    const badge = await classify(
      { score_cp: 0, best_move: "d2d4" },
      { score_cp: null, score_mate: -3 }
    );
    expect(badge?.classification).toBe("blunder");
  });
});

describe("PGN review", () => {
  const game = makeGame([
    ["e4", "best"],
    ["e5", "good"],
    ["Nf3", "blunder"],
  ]);

  it("loads the game at its first position", async () => {
    const hook = setup();
    await loadGame(hook, game);

    expect(hook.current.sanMoves).toEqual(["e4", "e5", "Nf3"]);
    expect(hook.current.currentIndex).toBe(0);
    expect(hook.current.moveClassifications).toEqual(["best", "good", "blunder"]);
    act(() => hook.current.goToMove(3));
    expect(hook.current.currentMoveBadge).toEqual({ square: "f3", classification: "blunder" });
    expect(hook.current.topLine?.score_cp).toBe(30);
  });

  it("keeps the current review when loading another game fails", async () => {
    const hook = setup();
    await loadGame(hook, game);
    analyzeGameMock.mockRejectedValueOnce(new Error("Invalid PGN"));
    await act(async () => {
      expect(await hook.current.analyzePgn("broken")).toBe(false);
    });

    expect(hook.current.gameError).toBe("Invalid PGN");
    expect(hook.current.gameAnalysis).toBe(game);
    expect(hook.current.isAnalyzingGame).toBe(false);
  });

  it("does not send an empty PGN", async () => {
    const hook = setup();
    await act(async () => {
      await hook.current.analyzePgn("  ");
    });
    expect(analyzeGameMock).not.toHaveBeenCalled();
    expect(hook.current.gameError).toBe("Please paste a PGN game first.");
  });

  it("follows the game when its next move is played on the board", async () => {
    const hook = setup();
    await loadGame(hook, game);
    play(hook, "e2", "e4");

    expect(hook.current.currentIndex).toBe(1);
    expect(hook.current.canReturnToGame).toBe(false);
    expect(hook.current.sanMoves).toHaveLength(3);
  });

  it("branches into a variation and returns to the game", async () => {
    const hook = setup();
    await loadGame(hook, game);
    act(() => hook.current.goToMove(1));
    play(hook, "c7", "c5");
    play(hook, "g1", "f3");

    expect(hook.current.canReturnToGame).toBe(true);
    expect(hook.current.pgnBranchIndex).toBe(1);
    expect(hook.current.sanMoves).toEqual(["e4", "c5", "Nf3"]);
    expect(hook.current.selectedGameMove).toBeNull();

    act(() => hook.current.returnToGame());

    expect(hook.current.canReturnToGame).toBe(false);
    expect(hook.current.sanMoves).toEqual(["e4", "e5", "Nf3"]);
    expect(hook.current.currentIndex).toBe(1);
  });

  it("aborts the game analysis on reset", async () => {
    let signal: AbortSignal | undefined;
    analyzeGameMock.mockImplementation((_payload, requestSignal) => {
      signal = requestSignal;
      return new Promise(() => {});
    });
    const hook = setup();
    act(() => void hook.current.analyzePgn("pgn"));
    expect(hook.current.isAnalyzingGame).toBe(true);

    act(() => hook.current.resetBoard());

    expect(signal?.aborted).toBe(true);
    expect(hook.current.isAnalyzingGame).toBe(false);
  });
});
