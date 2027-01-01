import type { SavedGame, SavedGameList } from "../types/games";
import { request } from "./client";

export async function listGames(
  query: { player: string; limit: number; offset: number },
  signal?: AbortSignal
): Promise<SavedGameList> {
  const params = new URLSearchParams({
    player: query.player,
    limit: String(query.limit),
    offset: String(query.offset),
  });
  const response = await request(`/games?${params}`, { signal }, "Loading saved games failed");
  return (await response.json()) as SavedGameList;
}

export async function getGame(id: number): Promise<SavedGame> {
  const response = await request(`/games/${id}`, {}, "Opening the game failed");
  return (await response.json()) as SavedGame;
}

export async function deleteGame(id: number): Promise<void> {
  await request(`/games/${id}`, { method: "DELETE" }, "Deleting the game failed");
}
