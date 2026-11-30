import { describe, expect, it } from "vitest";
import { createAgent, proxyLedger, setup, setupWith, waitForLedger } from "./helpers.js";

const redirect = (status = 302) =>
  new Response(null, { status, headers: { location: "http://attacker.test/steal" } });

describe("upstream redirects are never followed", () => {
  it("chat completions: manual redirect mode, 3xx refused as unreachable", async () => {
    const { app, store, calls } = setup(() => redirect());
    const { key } = await createAgent(app);
    const res = await app.inject({
      method: "POST",
      url: "/v1/chat/completions",
      headers: { authorization: `Bearer ${key}` },
      payload: { model: "gpt-4o-mini", messages: [{ role: "user", content: "hello" }] },
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.redirect).toBe("manual");
    expect(res.statusCode).toBe(502);
    expect(res.headers.location).toBeUndefined();
    expect((await proxyLedger(store))[0]).toMatchObject({ reason: "upstream_unreachable", upstreamStatus: null });
  });

  it("anthropic messages: manual redirect mode, 3xx refused", async () => {
    const { app, calls } = setup(() => redirect(307));
    const { key } = await createAgent(app);
    const res = await app.inject({
      method: "POST",
      url: "/v1/messages",
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01" },
      payload: { model: "gpt-4o-mini", max_tokens: 16, messages: [{ role: "user", content: "hello" }] },
    });
    expect(calls[0]!.redirect).toBe("manual");
    expect(res.statusCode).toBe(502);
    expect(res.headers.location).toBeUndefined();
  });

  it("mcp: manual redirect mode, 3xx refused", async () => {
    const servers = { gh: { url: "https://mcp.test/gh", headers: { authorization: "Bearer SECRET-MCP" }, readTools: ["search"] } };
    const { app, store, calls } = setupWith({ mcpServers: servers }, () => redirect(301));
    const { key } = await createAgent(app, { name: "bot", allowedModels: ["*"], allowedTools: ["*"], dailyBudgetUsd: 0, unlimited: true });
    const res = await app.inject({
      method: "POST",
      url: "/mcp/gh",
      headers: { authorization: `Bearer ${key}` },
      payload: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "search", arguments: { q: "x" } } },
    });
    expect(calls[0]!.redirect).toBe("manual");
    expect(res.statusCode).toBe(502);
    expect(res.headers.location).toBeUndefined();
    const [row] = await waitForLedger(store, 1);
    expect(row).toMatchObject({ reason: "upstream_unreachable" });
  });
});
