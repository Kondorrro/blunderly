// @vitest-environment node
import { createServer as createHttpServer, request } from "node:http";
import type { AddressInfo } from "node:net";

import { createServer } from "vite";
import { expect, it } from "vitest";

it("closes the backend request when the client aborts it through the dev proxy", async () => {
  let markReceived = () => {};
  let markClosed = () => {};
  const received = new Promise<void>((resolve) => (markReceived = resolve));
  const closed = new Promise<string>((resolve) => (markClosed = () => resolve("closed")));

  // Backend that accepts the request but never answers.
  const backend = createHttpServer((req, res) => {
    req.resume();
    req.on("end", markReceived);
    res.on("close", markClosed);
  });
  await new Promise<void>((resolve) => backend.listen(0, "127.0.0.1", resolve));
  const backendPort = (backend.address() as AddressInfo).port;

  const vite = await createServer({
    configFile: "vite.config.ts",
    logLevel: "silent",
    optimizeDeps: { noDiscovery: true },
    server: {
      middlewareMode: true,
      ws: false,
      watch: null,
      proxy: { "/api": { target: `http://127.0.0.1:${backendPort}` } },
    },
  });

  // Serve Vite from our own server to get a free port; Vite ignores port 0.
  const frontend = createHttpServer(vite.middlewares);

  try {
    await new Promise<void>((resolve) => frontend.listen(0, "127.0.0.1", resolve));
    const { port } = frontend.address() as AddressInfo;
    const client = request({ host: "127.0.0.1", port, path: "/api/analyze", method: "POST" });
    client.on("error", () => {}); // Aborting raises ECONNRESET.
    client.end("{}");
    await received;
    client.destroy();

    const timeout = new Promise<string>((resolve) => setTimeout(resolve, 2000, "still open"));
    expect(await Promise.race([closed, timeout])).toBe("closed");
  } finally {
    frontend.closeAllConnections();
    frontend.close();
    backend.closeAllConnections();
    backend.close();
    await vite.close();
  }
});
