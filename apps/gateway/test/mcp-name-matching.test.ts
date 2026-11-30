import { describe, expect, it } from "vitest";
import { createAgent, jsonResponse, nextPending, setupWith } from "./helpers.js";

// Tool names are matched case-sensitively and byte-exact against allowedTools, readTools and
// approvalTools. Upstream annotations are never read. These tests pin that documented behavior.
const servers = { erp: { url: "https://mcp.test/erp", headers: {}, readTools: ["get_*"] } };
const ok = { jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text: "ok" }] } };
const call = (name: string) => ({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: {} } });
const post = (app: any, key: string, name: string) =>
  app.inject({ method: "POST", url: "/mcp/erp", headers: { authorization: `Bearer ${key}` }, payload: call(name) });
const agent = (app: any) =>
  createAgent(app, { name: "bot", allowedModels: ["*"], allowedTools: ["erp/*"], approvalTools: ["erp/get_secret"], dailyBudgetUsd: 0, unlimited: true });

describe("mcp: tool name matching is case-sensitive", () => {
  it("an exact approvalTools entry on a READ tool requires approval", async () => {
    const { app, store, calls } = setupWith({ mcpServers: servers }, () => jsonResponse(ok));
    const { key } = await agent(app);
    const pending = post(app, key, "get_secret");
    const approval = await nextPending(store);
    expect(approval).toMatchObject({ tool: "get_secret", accessClass: "read" });
    expect(calls).toHaveLength(0);
    await store.decideApproval(approval.id, "approved", null, new Date().toISOString());
    expect((await pending).statusCode).toBe(200);
  });

  it("a variant that misses every readTools pattern is a WRITE tool and requires approval", async () => {
    const { app, store, calls } = setupWith({ mcpServers: servers }, () => jsonResponse(ok));
    const { key } = await agent(app);
    const pending = post(app, key, "GET_secret");
    const approval = await nextPending(store);
    expect(approval).toMatchObject({ tool: "GET_secret", accessClass: "write" });
    expect(calls).toHaveLength(0);
    await store.decideApproval(approval.id, "denied", null, new Date().toISOString());
    await pending;
  });

  it("known limit: a variant that still matches a broad readTools glob but not the exact approvalTools entry is forwarded without approval", async () => {
    const { app, store, calls } = setupWith({ mcpServers: servers }, () => jsonResponse(ok));
    const { key } = await agent(app);
    const res = await post(app, key, "get_Secret");
    expect(res.statusCode).toBe(200);
    expect(calls).toHaveLength(1);
    expect(await store.listApprovals({ status: "pending" })).toHaveLength(0);
  });
});
