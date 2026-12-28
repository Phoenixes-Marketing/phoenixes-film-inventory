import assert from "node:assert/strict";
import test from "node:test";
import worker from "../src/index.ts";
import { syncCosts } from "../sync-cost.mjs";

const origin = "https://dashboard.example";
const api = "https://cost.example/api";
const items = { A: { averageCost: 12.5 }, B: { averageCost: 0 } };

function sample(day, schemaVersion = 2) {
  return {
    schemaVersion, items,
    source: { reportDate: `2026-01-0${day}`, sha256: String(day).repeat(64) },
    summary: { dashboardItemCount: 2, matchedItemCount: 2, missingCostCount: 0 },
  };
}
const now = JSON.stringify(sample(2));
const old = JSON.stringify(sample(1));
const next = JSON.stringify(sample(3));

async function requestCosts(raw, signIn = true, backup = null, query = "") {
  const env = {
    ALLOWED_ORIGIN: origin,
    INVENTORY_SHARED_PASSWORD: crypto.randomUUID(),
    SESSION_SECRET: crypto.randomUUID(),
    SESSION_DAYS: "30",
    DATA_KEY: "average-cost-data",
    COST_DATA: {
      async get(key, type) {
        if (key.startsWith("login-attempt:")) return null;
        assert.ok(signIn, "Cost data must only be read after authentication");
        if (key === env.DATA_KEY + "-previous") return backup;
        if (raw instanceof Error) throw raw;
        return raw;
      },
      async delete() {},
    },
  };
  const headers = new Headers({ Origin: origin });
  if (signIn) {
    const login = await worker.fetch(new Request(`${api}/login`, {
      method: "POST",
      headers,
      body: JSON.stringify({ password: env.INVENTORY_SHARED_PASSWORD }),
    }), env);
    assert.equal(login.status, 200);
    headers.set("Authorization", `Bearer ${(await login.json()).token}`);
  }
  return worker.fetch(new Request(`${api}/internal-data${query}`, { headers }), env);
}

for (const schemaVersion of [1, 2]) {
  test(`authenticated V${schemaVersion} data preserves all costs, including zero`, async () => {
    const data = sample(2, schemaVersion);
    const response = await requestCosts(JSON.stringify(data));
    assert.equal(response.status, 200);
    assert.match(response.headers.get("Cache-Control"), /no-store/);
    const body = await response.json();
    assert.deepEqual(body.items, items);
    assert.equal(body.version, "current");
    assert.deepEqual(body.source, { reportDate: data.source.reportDate });
  });
}

test("unauthenticated requests cannot read costs", async () => {
  const response = await requestCosts(now, false, old, "?version=previous");
  assert.equal(response.status, 401);
  assert.equal((await response.json()).items, undefined);
});

test("manual selection returns the previous report, never a mislabeled current one", async () => {
  const result = await requestCosts(now, true, old, "?version=previous");
  const body = await result.json();
  assert.equal(body.source.reportDate, sample(1).source.reportDate);
  assert.equal(body.fallback, false);
  assert.equal(body.version, "previous");
  assert.equal((await requestCosts(now, true, null, "?version=previous")).status, 503);
  assert.equal((await (await requestCosts(now, true, "{")).json()).version, "current");
});

test("broken, incomplete, unavailable, and unsupported current reports fall back", async () => {
  for (const broken of [null, "{", new Error("KV"), JSON.stringify(sample(2, 3)),
    JSON.stringify({ ...sample(2), items: { A: items.A } })]) {
    const body = await (await requestCosts(broken, true, old)).json();
    assert.equal(body.version, "previous");
    assert.equal(body.fallback, true);
    assert.equal(body.source.reportDate, sample(1).source.reportDate);
  }
});

const service = { configured: true, previousVersion: true, costSchemas: [1, 2] };
const primary = "average-cost-data";
const backup = primary + "-previous";
function store() {
  const data = new Map([[primary, now], [backup, old]]);
  const writes = [];
  return {
    data, writes, read: key => data.get(key), hasPrevious: () => data.has(backup),
    write(key, text) { writes.push(key); data.set(key, text); },
  };
}

test("check, dry run and repeat uploads never rotate data", () => {
  const kv = store();
  syncCosts(kv, service);
  syncCosts(kv, service, now);
  syncCosts(kv, service, next, { dryRun: true });
  assert.deepEqual(kv.writes, []);
  syncCosts(kv, service, next);
  assert.deepEqual(kv.writes, [backup, primary]);
  assert.equal(kv.read(backup), now);
  assert.equal(kv.read(primary), next);
});

test("invalid input, stale source, incompatible service or failed KV read block publication", () => {
  const kv = store();
  for (const text of ["{", old, JSON.stringify(sample(3, 3)), JSON.stringify(sample(3, 1))]) {
    assert.throws(() => syncCosts(kv, service, text));
  }
  assert.throws(() => syncCosts(kv, { ...service, costSchemas: [1] }, next));
  assert.throws(() => syncCosts(kv, { ...service, previousVersion: false }, next));
  kv.read = () => { throw new Error("offline"); };
  assert.throws(() => syncCosts(kv, service, next));
  assert.deepEqual(kv.writes, []);
});

test("backup readback failure protects the current report", () => {
  const kv = store();
  kv.write = key => kv.writes.push(key);
  assert.throws(() => syncCosts(kv, service, next));
  assert.deepEqual(kv.writes, [backup]);
  assert.equal(kv.read(primary), now);
});

test("previous report can only be seeded once", () => {
  const kv = store();
  kv.data.delete(backup);
  assert.throws(() => syncCosts(kv, service, next, { seed: true }));
  syncCosts(kv, service, old, { seed: true });
  assert.throws(() => syncCosts(kv, service, old, { seed: true }));
  assert.deepEqual(kv.writes, [backup]);
  assert.equal(kv.read(primary), now);
});

test("missing, unsupported and malformed data have distinct errors", async () => {
  for (const [raw, expected] of [
    [null, /尚未上傳/],
    [JSON.stringify({ schemaVersion: 3, items }), /不支援/],
    ['{"schemaVersion":2,"items":[]}', /格式有誤/],
    ['{"schemaVersion":2,"items":{"A":{}}}', /格式有誤/],
    ["{", /格式有誤/],
  ]) {
    const response = await requestCosts(raw);
    assert.equal(response.status, 503);
    const body = await response.json();
    assert.match(body.message, expected);
    assert.equal(body.items, undefined);
  }
});
