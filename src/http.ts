/**
 * Optional Streamable HTTP transport, for hosts that connect to MCP servers by
 * URL instead of starting them as a local program.
 *
 *   keel-ai http [--port 8787] [--host 127.0.0.1]
 *
 * Every request must carry "Authorization: Bearer <token>", where the token is
 * the random string Keel writes to KEEL_HOME/http-token on first use. When
 * bound to a loopback address (the default), requests must also name a
 * loopback Host, which blocks DNS-rebinding attacks from web pages.
 *
 * The same server factory serves stdio and HTTP, so the tool, resources,
 * prompt and skill are identical on both transports.
 */
import { randomBytes, timingSafeEqual } from "node:crypto";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { join } from "node:path";
import { toNodeHandler } from "@modelcontextprotocol/node";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { readSecret } from "./core/config.js";
import { Keel } from "./keel.js";
import { createServerFactory } from "./server.js";

export function httpToken(home: string): string {
  const path = join(home, "http-token");
  if (!existsSync(path)) {
    writeFileSync(path, randomBytes(24).toString("hex") + "\n");
    try {
      chmodSync(path, 0o600);
    } catch {
      /* Windows */
    }
  }
  return readFileSync(path, "utf8").trim();
}

const LOOPBACK = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

export async function startHttp(opts: { port: number; host: string; home?: string }): Promise<{ close: () => Promise<void>; url: string; token: string }> {
  const keel = await Keel.open(opts.home);
  const token = httpToken(keel.cfg.home);
  const handler = createMcpHandler(createServerFactory(keel, readSecret(keel.cfg)));
  const node = toNodeHandler(handler, { onerror: (e) => process.stderr.write(`keel http: ${e.message}\n`) });
  const loopback = LOOPBACK.has(opts.host);

  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const deny = (code: number, msg: string) => {
      res.writeHead(code, { "content-type": "text/plain" });
      res.end(msg);
    };
    const url = new URL(req.url ?? "/", "http://localhost");
    if (url.pathname !== "/mcp") return deny(404, "Not found. The MCP endpoint is /mcp.");
    if (loopback) {
      const host = (req.headers.host ?? "").replace(/:\d+$/, "");
      if (!LOOPBACK.has(host)) return deny(403, "Forbidden host.");
    }
    const auth = String(req.headers.authorization ?? "");
    const given = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
    if (given.length !== token.length || !timingSafeEqual(Buffer.from(given), Buffer.from(token))) {
      res.writeHead(401, { "content-type": "text/plain", "www-authenticate": "Bearer" });
      return res.end("Keel needs Authorization: Bearer <token>. The token is in KEEL_HOME/http-token.");
    }
    void node(req, res);
  });
  await new Promise<void>((resolve) => server.listen(opts.port, opts.host, resolve));
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : opts.port;
  return {
    url: `http://${opts.host.includes(":") ? `[${opts.host}]` : opts.host}:${port}/mcp`,
    token,
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await keel.close();
    },
  };
}
