import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { analyzeGame, analyzePosition } from "../api/analysis";
import { makeAnalysis, makeGame } from "../test/fixtures";
import { AnalysisPage } from "./AnalysisPage";

vi.mock("../api/analysis", () => ({ analyzePosition: vi.fn(), analyzeGame: vi.fn() }));
// The real board relies on layout and drag and drop, which jsdom does not provide.
vi.mock("../components/ChessBoardView", () => ({
  ChessBoardView: ({ fen }: { fen: string }) => <div data-testid="board">{fen}</div>,
}));

beforeEach(() => {
  window.localStorage.clear();
  vi.mocked(analyzeGame).mockReset();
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
