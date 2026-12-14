import assert from "node:assert/strict";
import test from "node:test";
import { unstable_startWorker } from "wrangler";
import { validateAgentCard } from "../../src/lib/a2a-validator.js";

// Runs the deployed Worker configuration (wrangler.jsonc) against the built
// dist/, so the A2A endpoint is tested with the real static assets.
test("the built site serves a callable A2A v1.0 agent", { timeout: 120_000 }, async (t) => {
  const worker = await unstable_startWorker({
    config: "wrangler.jsonc",
    dev: { server: { port: 0 }, persist: false },
  });
  t.after(() => worker.dispose());
  const origin = await worker.url;

  const cardResponse = await fetch(new URL("/.well-known/agent-card.json", origin));
  assert.equal(cardResponse.status, 200);
  const card = await cardResponse.json();
  assert.equal(validateAgentCard(card).valid, true, "the site's own Agent Card passes A2A v1.0 validation");
  const byBinding = Object.fromEntries(card.supportedInterfaces.map((iface) => [iface.protocolBinding, iface]));
  assert.equal(byBinding.JSONRPC.url, "https://a2acards.com/a2a/v1");
  assert.equal(byBinding["HTTP+JSON"].url, "https://a2acards.com/a2a/v1");

  // Call the interfaces the card declares, on the local server.
  const local = (url) => new URL(new URL(url).pathname, origin);
  const message = (parts) => ({ message: { messageId: crypto.randomUUID(), role: "ROLE_USER", parts } });

  const rpc = await fetch(local(byBinding.JSONRPC.url), {
    method: "POST",
    headers: { "Content-Type": "application/json", "A2A-Version": "1.0" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "SendMessage", params: message([{ text: "registry v1" }]) }),
  });
  assert.equal(rpc.status, 200);
  const rpcBody = await rpc.json();
  const search = rpcBody.result.message.parts.find((part) => part.data).data;
  assert.equal(search.skill, "discover-agent-cards");
  assert.ok(search.results.some((item) => item.slug === "a2acards-registry"), "finds its own listing");

  const rest = await fetch(`${local(byBinding["HTTP+JSON"].url)}/message:send`, {
    method: "POST",
    headers: { "Content-Type": "application/a2a+json", "A2A-Version": "1.0" },
    body: JSON.stringify(message([{ data: { skill: "get-agent-card", slug: "a2acards-registry" } }])),
  });
  assert.equal(rest.status, 200);
  const got = (await rest.json()).message.parts.find((part) => part.data).data;
  assert.equal(got.card.name, card.name);

  const stats = await fetch(local(byBinding.JSONRPC.url), {
    method: "POST",
    headers: { "Content-Type": "application/json", "A2A-Version": "1.0" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "SendMessage", params: message([{ text: "stats" }]) }),
  });
  const totals = (await stats.json()).result.message.parts.find((part) => part.data).data;
  const summary = await (await fetch(new URL("/registry/summary.json", origin))).json();
  assert.equal(totals.total, summary.total);
  assert.equal(totals.reachable, summary.stats.discovery.reachable);

  const missingTask = await fetch(`${local(byBinding["HTTP+JSON"].url)}/tasks/unknown`, { headers: { "A2A-Version": "1.0" } });
  assert.equal(missingTask.status, 404);
  const { error } = await missingTask.json();
  assert.equal(error.code, 404);
  assert.equal(error.status, "NOT_FOUND");
  const info = error.details.find((detail) => detail["@type"] === "type.googleapis.com/google.rpc.ErrorInfo");
  assert.equal(info.reason, "TASK_NOT_FOUND");
  assert.equal(info.domain, "a2a-protocol.org");
  assert.equal(info.metadata.taskId, "unknown");

  // Static pages are still served by the assets, not the Worker script.
  const guide = await fetch(new URL("/guides/call-the-a2acards-agent/", origin));
  assert.equal(guide.status, 200);
  assert.match(await guide.text(), /a2acards\.com\/a2a\/v1/);
  const missingPage = await fetch(new URL("/no-such-page/", origin));
  assert.equal(missingPage.status, 404);
});
