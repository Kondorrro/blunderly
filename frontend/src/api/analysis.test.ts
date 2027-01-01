import { afterEach, describe, expect, it, vi } from "vitest";

import { analyzeGame, analyzePosition } from "./analysis";

function stubFetch(response: Response) {
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(response);
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("analysis API", () => {
  it("posts the payload with the abort signal", async () => {
    const fetchMock = stubFetch(Response.json({ lines: [] }));
    const { signal } = new AbortController();

    await expect(analyzePosition({ fen: "x", depth: 9 }, signal)).resolves.toEqual({ lines: [] });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/analyze");
    expect(init).toMatchObject({ method: "POST", signal });
    expect(JSON.parse(init?.body as string)).toEqual({ fen: "x", depth: 9 });
  });

  it("uses the error detail sent by the backend", async () => {
    stubFetch(Response.json({ detail: "PGN input is empty." }, { status: 422 }));
    await expect(analyzeGame({ pgn: "", depth: 8 })).rejects.toThrow("PGN input is empty.");
  });

  it.each([
    ["a validation error list", Response.json({ detail: [{ msg: "bad" }] }, { status: 422 }), 422],
    ["a non-JSON body", new Response("oops", { status: 500 }), 500],
  ])("falls back to the HTTP status for %s", async (_name, response, status) => {
    stubFetch(response);
    await expect(analyzeGame({ pgn: "x", depth: 8 })).rejects.toThrow(
      `Game analysis failed (HTTP ${status}).`
    );
  });
});
