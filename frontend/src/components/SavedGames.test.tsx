import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { deleteGame, getGame, listGames } from "../api/games";
import { makeSummary } from "../test/fixtures";
import { SavedGames } from "./SavedGames";

vi.mock("../api/games", () => ({ listGames: vi.fn(), getGame: vi.fn(), deleteGame: vi.fn() }));

const listGamesMock = vi.mocked(listGames);

function setup() {
  const onOpen = vi.fn();
  render(<SavedGames openGameId={null} refreshKey={null} disabled={false} onOpen={onOpen} />);
  return onOpen;
}

beforeEach(() => {
  vi.mocked(getGame).mockReset();
  vi.mocked(deleteGame).mockReset().mockResolvedValue();
  listGamesMock.mockReset().mockResolvedValue({ games: [makeSummary()], total: 1 });
});

describe("SavedGames", () => {
  it("shows the game details and hides an unknown date", async () => {
    listGamesMock.mockResolvedValue({
      games: [makeSummary(), makeSummary({ id: 2, white: "Carol", date: "????.??.??" })],
      total: 2,
    });
    setup();
    expect(await screen.findByText("1-0 · 2026-12-31 · 91.5% / 80% · depth 12")).toBeTruthy();
    expect(screen.getByText("1-0 · 91.5% / 80% · depth 12")).toBeTruthy();
  });

  it("explains an empty list", async () => {
    listGamesMock.mockResolvedValue({ games: [], total: 0 });
    setup();
    expect(await screen.findByText("Games you load from PGN are saved here.")).toBeTruthy();
  });

  it("searches once after typing stops", async () => {
    setup();
    await screen.findByText("Alice vs Bob");
    const input = screen.getByLabelText("Search saved games by player");
    fireEvent.change(input, { target: { value: "A" } });
    fireEvent.change(input, { target: { value: "Al" } });

    await waitFor(() => expect(listGamesMock).toHaveBeenCalledTimes(2));
    expect(listGamesMock.mock.calls[1][0]).toMatchObject({ player: "Al", offset: 0 });
  });

  it("moves between pages", async () => {
    listGamesMock.mockResolvedValue({ games: [makeSummary()], total: 11 });
    const user = userEvent.setup();
    setup();
    await user.click(await screen.findByRole("button", { name: "Older" }));

    expect(await screen.findByText("11–11 of 11")).toBeTruthy();
    expect(listGamesMock.mock.lastCall?.[0]).toMatchObject({ offset: 10 });
  });

  it("deletes a game after answering Yes", async () => {
    const user = userEvent.setup();
    setup();
    await user.click(await screen.findByRole("button", { name: "Delete Alice vs Bob" }));
    expect(screen.getByRole("dialog", { name: "Delete this game?" })).toBeTruthy();
    expect(deleteGame).not.toHaveBeenCalled();

    listGamesMock.mockResolvedValue({ games: [], total: 0 });
    await user.click(screen.getByRole("button", { name: "Yes" }));

    expect(deleteGame).toHaveBeenCalledWith(1);
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(screen.queryByText("Alice vs Bob")).toBeNull());
  });

  it.each([
    ["No is clicked", () => fireEvent.click(screen.getByRole("button", { name: "No" }))],
    // Browsers fire "cancel" on the dialog when Escape is pressed.
    ["Escape is pressed", () => fireEvent(screen.getByRole("dialog"), new Event("cancel"))],
    ["the backdrop is clicked", () => fireEvent.click(screen.getByRole("dialog"))],
  ])("keeps the game when %s", async (_name, dismiss) => {
    setup();
    fireEvent.click(await screen.findByRole("button", { name: "Delete Alice vs Bob" }));
    dismiss();

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(deleteGame).not.toHaveBeenCalled();
    expect(screen.getByText("Alice vs Bob")).toBeTruthy();
  });

  it("shows an error when a game cannot be opened", async () => {
    vi.mocked(getGame).mockRejectedValue(new Error("Saved game not found."));
    const user = userEvent.setup();
    const onOpen = setup();
    await user.click(await screen.findByRole("button", { name: /^Alice vs Bob/ }));

    expect(await screen.findByText("Saved game not found.")).toBeTruthy();
    expect(onOpen).not.toHaveBeenCalled();
  });
});
