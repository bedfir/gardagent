import { describe, expect, it } from "vitest";
import { createAgent, jsonResponse, setupWith } from "./helpers.js";

const servers = { gh: { url: "https://mcp.test/gh", headers: {}, readTools: ["search"] } };
const ok = { jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text: "ok" }] } };
const body = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "search", arguments: {} } };

const make = (mcpAllowedOrigins?: string[]) =>
  setupWith({ mcpServers: servers, ...(mcpAllowedOrigins ? { mcpAllowedOrigins } : {}) }, () => jsonResponse(ok));

describe("mcp: Origin validation", () => {
  it.each(["POST", "GET", "DELETE"] as const)("%s with a foreign Origin -> 403, nothing forwarded", async (method) => {
    const { app, calls } = make();
    const { key } = await createAgent(app, { name: "bot", allowedModels: ["*"], allowedTools: ["*"], dailyBudgetUsd: 0, unlimited: true });
    const res = await app.inject({
      method, url: "/mcp/gh",
      headers: { authorization: `Bearer ${key}`, origin: "http://evil.test" },
      ...(method === "POST" ? { payload: body } : {}),
    });
    expect(res.statusCode).toBe(403);
    expect(calls).toHaveLength(0);
  });

  it.each(["null", "http://localhost:9999", "http://evil.test, http://good.test", ""])("Origin %j is refused when none is allowed", async (origin) => {
    const { app, calls } = make();
    const { key } = await createAgent(app, { name: "bot", allowedModels: ["*"], allowedTools: ["*"], dailyBudgetUsd: 0, unlimited: true });
    const res = await app.inject({ method: "POST", url: "/mcp/gh", headers: { authorization: `Bearer ${key}`, origin }, payload: body });
    expect(res.statusCode).toBe(403);
    expect(calls).toHaveLength(0);
  });

  it("no Origin header: unchanged", async () => {
    const { app, calls } = make();
    const { key } = await createAgent(app, { name: "bot", allowedModels: ["*"], allowedTools: ["*"], dailyBudgetUsd: 0, unlimited: true });
    const res = await app.inject({ method: "POST", url: "/mcp/gh", headers: { authorization: `Bearer ${key}` }, payload: body });
    expect(res.statusCode).toBe(200);
    expect(calls).toHaveLength(1);
  });

  it("an allowed Origin passes (exact match, port included)", async () => {
    const { app } = make(["http://localhost:3000"]);
    const { key } = await createAgent(app, { name: "bot", allowedModels: ["*"], allowedTools: ["*"], dailyBudgetUsd: 0, unlimited: true });
    const headers = (origin: string) => ({ authorization: `Bearer ${key}`, origin });
    expect((await app.inject({ method: "POST", url: "/mcp/gh", headers: headers("http://localhost:3000"), payload: body })).statusCode).toBe(200);
    expect((await app.inject({ method: "POST", url: "/mcp/gh", headers: headers("http://localhost:3001"), payload: body })).statusCode).toBe(403);
  });

  it("other routes are not affected by an Origin header", async () => {
    const { app } = make();
    const res = await app.inject({ method: "GET", url: "/healthz", headers: { origin: "http://evil.test" } });
    expect(res.statusCode).not.toBe(403);
  });
});
