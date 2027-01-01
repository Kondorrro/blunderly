import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { analyzeGame, analyzePosition } from "../api/analysis";
import { getGame, listGames } from "../api/games";
import { makeAnalysis, makeGame, makeSummary } from "../test/fixtures";
import { AnalysisPage } from "./AnalysisPage";

vi.mock("../api/analysis", () => ({ analyzePosition: vi.fn(), analyzeGame: vi.fn() }));
vi.mock("../api/games", () => ({ listGames: vi.fn(), getGame: vi.fn(), deleteGame: vi.fn() }));
// The real board relies on layout and drag and drop, which jsdom does not provide.
vi.mock("../components/ChessBoardView", () => ({
  ChessBoardView: ({ fen }: { fen: string }) => <div data-testid="board">{fen}</div>,
}));

beforeEach(() => {
  window.localStorage.clear();
  vi.mocked(analyzeGame).mockReset();
  vi.mocked(listGames).mockReset().mockResolvedValue({ games: [], total: 0 });
  vi.mocked(analyzePosition).mockImplementation(async ({ fen }) =>
    makeAnalysis(fen, { best_move: "e2e4", pv_uci: ["e2e4"], pv_san: ["e4"] })
  );
});

function boardFen() {
  return screen.getByTestId("board").textContent;
}

describe("AnalysisPage", () => {
  it("loads a pasted PGN and steps through it", async () => {
    const game = makeGame([
      ["d4", "best"],
      ["f5", "mistake"],
    ]);
    vi.mocked(analyzeGame).mockResolvedValue(game);
    const user = userEvent.setup();
    render(<AnalysisPage />);

    await user.type(screen.getByLabelText("PGN game"), "1. d4 f5 *");
    await user.click(screen.getByRole("button", { name: "Load and analyze" }));

    expect(await screen.findByText("Alice vs Bob")).toBeTruthy();
    expect(vi.mocked(analyzeGame).mock.calls[0][0]).toEqual({ pgn: "1. d4 f5 *", depth: 12 });
    await user.click(screen.getByRole("button", { name: "Next >" }));
    expect(boardFen()).toBe(game.moves[0].fen_after);
    await user.click(screen.getByRole("button", { name: /^f5/ }));
    expect(boardFen()).toBe(game.moves[1].fen_after);
  });

  it("keeps the pasted PGN and shows the error when loading fails", async () => {
    vi.mocked(analyzeGame).mockRejectedValue(new Error("Invalid PGN"));
    const user = userEvent.setup();
    render(<AnalysisPage />);

    const input = screen.getByLabelText<HTMLTextAreaElement>("PGN game");
    await user.type(input, "broken");
    await user.click(screen.getByRole("button", { name: "Load and analyze" }));

    expect(await screen.findByText("Invalid PGN")).toBeTruthy();
    expect(input.value).toBe("broken");
  });

  it("opens a saved game without analyzing it, then analyzes it again on request", async () => {
    const game = makeGame([["d4", "best"]]);
    vi.mocked(listGames).mockResolvedValue({ games: [makeSummary({ id: 7 })], total: 1 });
    vi.mocked(getGame).mockResolvedValue({ id: 7, pgn: "1. d4 *", analysis: game });
    vi.mocked(analyzeGame).mockResolvedValue(game);
    const user = userEvent.setup();
    render(<AnalysisPage />);

    await user.click(await screen.findByRole("button", { name: /^Alice vs Bob/ }));
    await user.click(await screen.findByRole("button", { name: /^d4/ }));
    expect(boardFen()).toBe(game.moves[0].fen_after);
    expect(getGame).toHaveBeenCalledWith(7);
    expect(analyzeGame).not.toHaveBeenCalled();

    await user.selectOptions(screen.getByLabelText("PGN analysis depth"), "16");
    await user.click(screen.getByRole("button", { name: "Analyze again at depth 16" }));
    expect(vi.mocked(analyzeGame).mock.calls[0][0]).toEqual({ pgn: "1. d4 *", depth: 16 });
  });

  it("refreshes the saved games after an analysis and warns if saving failed", async () => {
    vi.mocked(analyzeGame).mockResolvedValue({ ...makeGame([["d4", "best"]]), game_id: null });
    const user = userEvent.setup();
    render(<AnalysisPage />);
    await waitFor(() => expect(listGames).toHaveBeenCalledTimes(1));

    await user.type(screen.getByLabelText("PGN game"), "1. d4 *");
    await user.click(screen.getByRole("button", { name: "Load and analyze" }));

    expect(await screen.findByText(/could not be saved/)).toBeTruthy();
    await waitFor(() => expect(listGames).toHaveBeenCalledTimes(2));
  });

  it("plays an engine line when it is clicked", async () => {
    const user = userEvent.setup();
    render(<AnalysisPage />);
    await user.click(await screen.findByText("e4"));
    await waitFor(() => expect(boardFen()).toContain("4P3"));
  });

  it("remembers the chosen piece set", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<AnalysisPage />);
    await user.selectOptions(screen.getByLabelText("Chess piece set"), "merida");
    unmount();
    render(<AnalysisPage />);
    expect(screen.getByLabelText<HTMLSelectElement>("Chess piece set").value).toBe("merida");
  });
});
