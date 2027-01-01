import { useEffect, useState } from "react";

import { deleteGame, getGame, listGames } from "../api/games";
import { ConfirmDialog } from "./ConfirmDialog";
import type { Outcome, SavedGame, SavedGameList, SavedGameSummary } from "../types/games";

const PAGE_SIZE = 10;

const OUTCOME_META: Record<Outcome, { label: string; symbol: string }> = {
  win: { label: "Win", symbol: "+" },
  loss: { label: "Loss", symbol: "−" },
  draw: { label: "Draw", symbol: "=" },
};

interface SavedGamesProps {
  /** Id of the game on the board, highlighted in the list. */
  openGameId: number | null;
  /** The list reloads whenever this value changes. */
  refreshKey: unknown;
  disabled: boolean;
  onOpen: (game: SavedGame) => void;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : "Something went wrong.";
}

/** Skip PGN dates with unknown parts, such as "????.??.??". */
function formatDate(date: string): string | null {
  return date && !date.includes("?") ? date.replace(/\./g, "-") : null;
}

function OutcomeIcon({ outcome }: { outcome: Outcome }) {
  const { label, symbol } = OUTCOME_META[outcome];
  return (
    <span
      className={`outcome-icon outcome-icon--${outcome}`}
      role="img"
      aria-label={label}
      title={label}
    >
      {symbol}
    </span>
  );
}

export function SavedGames({ openGameId, refreshKey, disabled, onOpen }: SavedGamesProps) {
  const [offset, setOffset] = useState(0);
  const [reloadCount, setReloadCount] = useState(0);
  const [list, setList] = useState<SavedGameList | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [gameToDelete, setGameToDelete] = useState<SavedGameSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      try {
        const result = await listGames({ limit: PAGE_SIZE, offset }, controller.signal);
        if (controller.signal.aborted) {
          return;
        }
        if (result.games.length === 0 && offset > 0) {
          // The last game on this page was deleted.
          setOffset(Math.max(0, offset - PAGE_SIZE));
          return;
        }
        setList(result);
        setError(null);
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(errorMessage(err));
        }
      }
    };
    void load();

    return () => controller.abort();
  }, [offset, refreshKey, reloadCount]);

  const run = async (action: () => Promise<void>) => {
    setIsBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setIsBusy(false);
    }
  };

  const handleOpen = (id: number) => run(async () => onOpen(await getGame(id)));

  const handleDelete = (game: SavedGameSummary) => {
    setGameToDelete(null);
    void run(async () => {
      await deleteGame(game.id);
      setReloadCount((count) => count + 1);
    });
  };

  const total = list?.total ?? 0;

  return (
    <section className="card">
      <h2>My games</h2>
      {error && <p className="field-error">{error}</p>}
      {list && total === 0 && <p className="muted">Games you load from PGN are saved here.</p>}
      {list && total > 0 && (
        <ul className="saved-games">
          {list.games.map((game) => (
            <li
              key={game.id}
              className={`saved-game ${game.id === openGameId ? "saved-game--open" : ""}`}
            >
              {game.outcome && <OutcomeIcon outcome={game.outcome} />}
              <button
                type="button"
                className="saved-game__open"
                onClick={() => void handleOpen(game.id)}
                disabled={disabled || isBusy}
              >
                <strong>
                  {game.white} vs {game.black}
                </strong>
                <span>
                  {[
                    game.result,
                    formatDate(game.date),
                    `${game.white_accuracy}% / ${game.black_accuracy}%`,
                    `depth ${game.depth}`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </button>
              <button
                type="button"
                className="btn btn--danger saved-game__delete"
                onClick={() => setGameToDelete(game)}
                disabled={isBusy}
                aria-label={`Delete ${game.white} vs ${game.black}`}
                title="Delete"
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      {total > PAGE_SIZE && (
        <div className="saved-games__pages">
          <button
            type="button"
            className="btn"
            onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
            disabled={offset === 0}
          >
            Newer
          </button>
          <span className="muted">
            {offset + 1}–{Math.min(offset + PAGE_SIZE, total)} of {total}
          </span>
          <button
            type="button"
            className="btn"
            onClick={() => setOffset(offset + PAGE_SIZE)}
            disabled={offset + PAGE_SIZE >= total}
          >
            Older
          </button>
        </div>
      )}
      {gameToDelete && (
        <ConfirmDialog
          title="Delete this game?"
          message={`${gameToDelete.white} vs ${gameToDelete.black} and its analysis will be removed from My games.`}
          onYes={() => handleDelete(gameToDelete)}
          onNo={() => setGameToDelete(null)}
        />
      )}
    </section>
  );
}
