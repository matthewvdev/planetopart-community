import { test } from "node:test";
import assert from "node:assert/strict";
import { mcp, rpc, maxRequest } from "./mcp.mjs";
import { gzipSync } from "node:zlib";
import { draftHash, parseDraft } from "../app/src/agent/transfer.ts";
import { compileRecipe } from "../app/src/agent/recipe.ts";
import { starters } from "../app/src/agent/templates.ts";

const root = "https://build.planetopart.com/";
const url = root + "mcp";
const recent = "2026-07-28";
const header = {
  "Content-Type": "application/json",
  Accept: "application/json, text/event-stream",
};
const request = (method, params = {}, id = 1) => ({
  jsonrpc: "2.0",
  id,
  method,
  params,
});
const send = async (body, headers = {}, target = url, env = {}) =>
  mcp(
    new Request(target, {
      method: "POST",
      headers: { ...header, ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
    env,
  );
const modern = (method, params = {}, override = {}) => {
  const _meta = {
    "io.modelcontextprotocol/protocolVersion": recent,
    "io.modelcontextprotocol/clientInfo": { name: "test", version: "1" },
    "io.modelcontextprotocol/clientCapabilities": {},
  };
  return send(request(method, { _meta, ...params }), {
    "MCP-Protocol-Version": recent,
    "Mcp-Method": method,
    ...(params.name || params.uri
      ? { "Mcp-Name": params.name || params.uri }
      : {}),
    ...override,
  });
};
async function call(name, args = {}) {
  const response = await send(request("tools/call", { name, arguments: args }));
  assert.equal(response.status, 200);
  const { result } = await response.json();
  assert.equal(result.isError, false, result.content[0].text.slice(0, 240));
  assert.deepEqual(
    JSON.parse(result.content[0].text),
    result.structuredContent,
  );
  return result.structuredContent;
}

test("HTTP is stateless, sends no cookies, never accesses the account, asset or email bindings", async () => {
  const env = new Proxy(
    {},
    {
      get(_, key) {
        assert.ok(
          ["MCP_LIMITER", "MCP_EDITOR_ORIGIN"].includes(key),
          "unexpected binding " + key,
        );
      },
    },
  );
  const r = await send(
    request("initialize", { protocolVersion: "2025-11-25" }, 0),
    { Origin: root.slice(0, -1) },
    url,
    env,
  );
  assert.equal(r.status, 200);
  const hello = await r.json();
  assert.equal(hello.id, 0);
  assert.equal(hello.result.protocolVersion, "2025-11-25");
  assert.equal(hello.result.serverInfo.name, "planetopart");
  assert.ok(r.headers.get("Cache-Control").includes("no-store"));
  assert.equal(r.headers.get("Set-Cookie"), null);
  const init = await send({
    jsonrpc: "2.0",
    method: "notifications/initialized",
  });
  assert.equal(init.status, 202);
  assert.equal(await init.text(), "");
  for (const version of ["2025-11-25", "2025-06-18", "2025-03-26"]) {
    const list = await send(request("tools/list"), {
      "MCP-Protocol-Version": version,
    });
    assert.equal((await list.json()).result.tools.length, 5);
  }
  const none = await send(request("prompts/list"));
  assert.equal((await none.json()).error.code, -32601);
  assert.equal((await send(request("ping"), {}, url + "/")).status, 200);
});

test("strict 2026 clients get cache metadata only for the static catalog", async () => {
  const uri = (await (await modern("resources/list")).json()).result
    .resources[0].uri;
  for (const method of [
    "server/discover",
    "tools/list",
    "resources/list",
    "resources/templates/list",
    "resources/read",
  ]) {
    const params = method === "resources/read" ? { uri } : {};
    const r = await modern(method, params);
    assert.equal(r.status, 200, method);
    assert.equal(r.headers.get("Cache-Control"), "no-store");
    const { result } = await r.json();
    assert.equal(result.cacheScope, "private", method);
    assert.equal(result.ttlMs, 60000, method);
    if (method === "server/discover") continue;
    const old = (await (await send(request(method, params))).json()).result;
    assert.equal(old.cacheScope, undefined);
    assert.equal(old.ttlMs, undefined);
  }
  for (const example of ["dial", "invalid"]) {
    const r = await modern("tools/call", {
      name: "create_example",
      arguments: { example },
    });
    const { result } = await r.json();
    assert.equal(result.isError, example === "invalid");
    assert.equal(result.cacheScope, undefined);
    assert.equal(result.ttlMs, undefined);
  }
});

test("stateless discovery, header validation and method errors", async () => {
  const discover = await modern("server/discover");
  assert.equal(discover.status, 200);
  const { result } = await discover.json();
  assert.equal(result.resultType, "complete");
  assert.ok(result.supportedVersions.includes(recent));
  assert.ok(result._meta["io.modelcontextprotocol/serverInfo"]);
  const c = await modern("tools/call", { name: "list_examples" });
  assert.equal((await c.json()).result.structuredContent.examples.length, 5);
  const encoded = await modern(
    "tools/call",
    { name: "list_examples" },
    { "Mcp-Name": "=?base64?" + btoa("list_examples") + "?=" },
  );
  assert.equal(encoded.status, 200);
  for (const overrides of [
    { "Mcp-Method": "ping" },
    { "Mcp-Name": "create_model" },
    { "MCP-Protocol-Version": "2025-11-25" },
  ]) {
    const bad = await modern(
      "tools/call",
      { name: "list_examples" },
      overrides,
    );
    assert.equal(bad.status, 400);
    assert.equal((await bad.json()).error.code, -32020);
  }
  const badVersion = await send(request("ping"), {
    "MCP-Protocol-Version": "2010-01-01",
  });
  assert.equal(badVersion.status, 400);
  const error = (await badVersion.json()).error;
  assert.equal(error.code, -32022);
  assert.ok(error.data.supported.includes(recent));
  const unknown = await modern("prompts/list");
  assert.equal(unknown.status, 404);
  assert.equal((await unknown.json()).error.code, -32601);
  const stdio = await rpc(
    request("server/discover", {
      _meta: {
        "io.modelcontextprotocol/clientInfo": { name: "stdio", version: "1" },
        "io.modelcontextprotocol/protocolVersion": recent,
        "io.modelcontextprotocol/clientCapabilities": {},
      },
    }),
    root,
  );
  assert.equal(stdio.body.result.resultType, "complete");
});

test("HTTP rejects other origins, invalid requests, oversized streams and requests over quota", async () => {
  for (const origin of [
    "null",
    "https://other.example",
    "http://localhost:5280",
    "https://build.planetopart.com.evil.example",
  ]) {
    assert.equal((await send(request("ping"), { Origin: origin })).status, 403);
  }
  assert.equal(
    (await send(request("ping"), {}, "https://other.example/mcp")).status,
    403,
  );
  assert.equal(
    (await send(request("ping"), {}, url + "?model=untrusted")).status,
    400,
  );
  assert.equal(
    (await send(request("ping"), { "Content-type": "text/plain" })).status,
    415,
  );
  assert.equal(
    (await send(request("ping"), { Accept: "text/plain" })).status,
    406,
  );
  assert.equal((await send("[")).status, 400);
  assert.equal((await send([request("ping")])).status, 400);
  assert.equal((await send(request("ping", {}, null))).status, 400);
  assert.equal((await send(" ".repeat(maxRequest + 1))).status, 413);
  assert.equal(
    (await send(request("ping"), { "content-length": String(maxRequest + 1) }))
      .status,
    413,
  );
  assert.equal((await mcp(new Request(url))).status, 405);
  assert.equal(
    (
      await mcp(
        new Request(url, {
          method: "OPTIONS",
          headers: { Origin: root.slice(0, -1) },
        }),
      )
    ).status,
    204,
  );
  const limited = await send(request("ping"), {}, url, {
    MCP_LIMITER: { limit: async () => ({ success: false }) },
  });
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("Retry-After"), "60");
  const local = await send(
    request("ping"),
    { Origin: "http://127.0.0.1:5234" },
    "http://127.0.0.1:5234/mcp",
  );
  assert.equal(local.status, 200);
});

test("every example round trips via a link, copy, and a handwritten JSON recipe", async () => {
  const list = await call("list_examples");
  assert.equal(list.examples.length, starters.length);
  for (const example of list.examples) {
    const first = await call("create_example", { example: example.id });
    assert.ok(first.reviewUrl.startsWith(root + "#draft="));
    const inspect = await call("inspect_model", { draft: first.reviewUrl });
    const copy = await call("create_model", { model: inspect.model });
    assert.equal(copy.bodies, first.bodies);
    const changed = await call("revise_model", {
      draft: JSON.stringify(inspect.model),
      name: "Another " + example.id,
    });
    assert.equal(changed.name, "Another " + example.id);
    const original = await call("inspect_model", { draft: first.reviewUrl });
    assert.equal(original.name, first.name);
  }
});

test("agent revision keeps the first model, preserves user formulas and supports explicit part edits", async () => {
  const initial = await call("create_example", {
    example: "dial",
    variables: [{ name: "Shaft", formula: "32 mm" }],
  });
  const revised = await call("revise_model", {
    draft: initial.reviewUrl,
    variables: [{ name: "Gap", formula: "0.4 mm" }],
    remove: ["index"],
    replace: [
      {
        id: "mark",
        shape: "hole",
        name: "Indicator",
        body: "stem",
        onTopOf: "knob",
        diameter: 3,
        height: 1,
      },
    ],
    append: [
      {
        id: "new",
        shape: "cylinder",
        name: "Pin",
        diameter: 2,
        height: 8,
        x: 100,
      },
    ],
  });
  const inspect = await call("inspect_model", { draft: revised.reviewUrl });
  assert.equal(inspect.variables.find((x) => x.name === "Bore").value, 32.8);
  assert.equal(initial.variables.find((x) => x.name === "Bore").value, 32.5);
  assert.equal(inspect.model.features.at(-1).id, "new");
  assert.equal(
    inspect.parts.find((f) => f.id === "stem").operations.at(-1).name,
    "Indicator",
  );
});

test("invalid tool input is actionable and arbitrary URLs or executable data are never loaded", async () => {
  for (const [name, args] of [
    ["inspect_model", { draft: "https://not-a-project.example/test" }],
    ["inspect_model", { draft: "file:///private/example.planetopart" }],
    ["inspect_model", { draft: "javascript:void(0)#draft=1j.e30" }],
    [
      "inspect_model",
      {
        draft:
          "#draft=1z." + gzipSync(" ".repeat(999999)).toString("base64url"),
      },
    ],
    [
      "create_example",
      { example: "flange", variables: [{ name: "Bolts", formula: "70" }] },
    ],
    [
      "create_example",
      {
        example: "dial",
        variables: [{ name: "shaft", formula: "process.env" }],
      },
    ],
    [
      "create_model",
      {
        model: {
          name: "bad",
          features: [
            {
              id: "body",
              shape: "box",
              name: "Box",
              url: "https://example.org",
            },
          ],
        },
      },
    ],
    ["create_model", { model: { name: "<script>", features: [] } }],
    ["create_model", JSON.parse('{"__proto__":{"modified":true}}')],
  ]) {
    const r = await send(request("tools/call", { name, arguments: args }));
    assert.equal(r.status, 200);
    const { result } = await r.json();
    assert.ok(result.isError, name);
    assert.ok(!result.structuredContent);
    assert.ok(result.content[0].text.length < 400);
  }
  assert.equal({}.modified, undefined);
  const plan = compileRecipe({
    name: "Café · Δ",
    features: [
      { id: "one", name: "手柄", shape: "cylinder", diameter: 13, height: 32 },
    ],
  });
  const fragment = await draftHash(plan);
  assert.deepEqual((await parseDraft(fragment)).recipe, plan.recipe);
  await assert.rejects(parseDraft(fragment.slice(0, -8)));
});

test("MCP Apps offers one static offline card, preserves plain structured replies and refuses other resources", async () => {
  const prompt = await modern("server/discover");
  assert.deepEqual((await prompt.json()).result.capabilities.resources, {});
  const { resources } = (await (await modern("resources/list")).json()).result;
  assert.equal(resources.length, 1);
  const [{ uri, mimeType }] = resources;
  assert.ok(uri.startsWith("ui://planetopart/"));
  assert.equal(mimeType, "text/html;profile=mcp-app");
  const { tools } = (await (await modern("tools/list")).json()).result;
  assert.deepEqual(
    tools.filter((t) => t._meta?.ui?.resourceUri === uri).map((t) => t.name),
    ["create_example", "create_model", "revise_model"],
  );
  const { contents } = (await (await modern("resources/read", { uri })).json())
    .result;
  const [card] = contents;
  assert.equal(card.mimeType, mimeType);
  assert.equal(card.uri, uri);
  assert.deepEqual(card._meta.ui.csp.connectDomains, []);
  assert.match(card.text, /ui\/notifications\/tool-result/);
  assert.doesNotMatch(
    card.text,
    /fetch\(|document\.cookie|localStorage|innerHTML|eval\(/,
  );
  const unknown = await modern("resources/read", { uri: "file:///test" });
  assert.equal(unknown.status, 404);
  const dial = await call("create_example", { example: "dial" });
  assert.equal(dial.reviewUrl, root + "#draft=1e.dial.W10");
  assert.equal(dial.parts[0].dimensions, "100 × 78 × 8 mm");
  assert.equal(dial.parts[0].operations[1].dimensions, "Ø30.5 mm through");
});

test("a revision can add a named input, track driven edits and retire an unused variable", async () => {
  const initial = await call("create_example", { example: "dial" });
  const next = await call("revise_model", {
    draft: initial.reviewUrl,
    addVariables: [{ name: "Stock", formula: "36 mm" }],
    variables: [{ name: "Shaft", formula: "Stock" }],
  });
  assert.deepEqual(next.revision.variables, [
    { name: "Shaft", from: 30, to: 36 },
    { name: "Bore", from: 30.5, to: 36.5 },
    { name: "Stock", from: null, to: 36 },
  ]);
  assert.deepEqual(next.revision.affectedBodyIds.sort(), [
    "base",
    "ring",
    "stem",
  ]);
  assert.ok(
    ["socket", "fit", "stem"].every((id) =>
      next.revision.features.changed.includes(id),
    ),
  );
  assert.equal(next.revision.features.changed.includes("index"), false);
  const restored = await call("revise_model", {
    draft: next.reviewUrl,
    variables: [{ name: "SHAFT", formula: "30 mm" }],
    removeVariables: ["stock"],
  });
  assert.equal(restored.reviewUrl, initial.reviewUrl);
  assert.deepEqual(restored.revision.variables.at(-1), {
    name: "Stock",
    from: 36,
    to: null,
  });
  const renamed = await call("revise_model", {
    draft: initial.reviewUrl,
    name: "Draft B",
  });
  assert.deepEqual(renamed.revision.affectedBodyIds, []);
  for (const args of [
    { removeVariables: ["Stock"] },
    { removeVariables: ["Gap"] },
    { removeVariables: ["Gap"], variables: [{ name: "gap", formula: "1" }] },
    { addVariables: [{ name: "SHAFT", formula: "12" }] },
    {
      addVariables: [
        { name: "Test", formula: "2" },
        { name: "test", formula: "3" },
      ],
    },
    {
      addVariables: [
        { name: "Xx", formula: "Yy" },
        { name: "Yy", formula: "Xx" },
      ],
    },
    { removeVariables: [] },
    { addVariables: [] },
  ]) {
    const response = await send(
      request("tools/call", {
        name: "revise_model",
        arguments: { draft: next.reviewUrl, ...args },
      }),
    );
    const { result } = await response.json();
    assert.ok(result.isError, JSON.stringify(args));
    assert.equal(result.structuredContent, undefined);
  }
});

test("named form strokes survive the link and can share a hand-editable layer", async () => {
  const model = structuredClone(starters.find((s) => s.id === "pebble").model);
  const shell = model.features[0];
  shell.strokes[0].layer = "Thumb rest";
  shell.strokes[1].layer = "Thumb rest";
  shell.strokes.push({ ...shell.strokes[1], layer: "Soft rim" });
  const result = await call("create_model", { model });
  assert.deepEqual(result.parts[0].sculptLayers, ["Thumb rest", "Soft rim"]);
  const copy = await call("inspect_model", { draft: result.reviewUrl });
  assert.deepEqual(copy.parts[0].sculptLayers, ["Thumb rest", "Soft rim"]);
  assert.deepEqual(copy.model, model);
  shell.strokes[0].layer = "<html>";
  assert.throws(() => compileRecipe(model), /plain name/);
  shell.strokes = Array.from({ length: 8 }, (_, i) => ({
    ...shell.strokes[1],
    layer: "Name " + i,
    repeat: 1,
  }));
  assert.throws(() => compileRecipe(model), /seven sculpt layers/);
});
