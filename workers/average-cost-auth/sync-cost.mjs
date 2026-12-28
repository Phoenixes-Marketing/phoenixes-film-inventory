// Local only. Both the publisher and the Worker validate the same data contract.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { pathToFileURL } from "node:url";
import { parseCosts, previousKey, supportedSchemas } from "./src/cost-data.ts";

const config = JSON.parse(readFileSync(new URL("./wrangler.jsonc", import.meta.url), "utf8"));
const currentKey = config.vars.DATA_KEY;
const backupKey = previousKey(currentKey);

class UpdateError extends Error {}
function requireThat(ok, message) {
  if (!ok) throw new UpdateError(message);
}

function validated(raw, label) {
  const result = parseCosts(raw);
  if ("error" in result) throw new UpdateError(label + " " + result.error);
  return result.data;
}

function runWrangler(...args) {
  // Don't pass cost contents as command-line arguments or echo Wrangler output to logs.
  return execFileSync(process.execPath, [
    "node_modules/wrangler/bin/wrangler.js", ...args, "--config", "wrangler.jsonc",
  ], {
    cwd: import.meta.dirname, encoding: "utf8", timeout: 60000, windowsHide: true,
    env: { ...process.env, CI: "true", WRANGLER_SEND_METRICS: "false" },
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function wrangler(...args) {
  return runWrangler("kv", "key", ...args, "--remote", "--binding", "COST_DATA");
}

const remote = {
  read: key => wrangler("get", key),
  hasPrevious: () => JSON.parse(wrangler("list", "--prefix", backupKey)).some(x => x.name === backupKey),
  write(key, raw) {
    const dir = mkdtempSync(join(tmpdir(), "phoenixes-kv-"));
    try {
      const path = join(dir, "cost.json");
      writeFileSync(path, raw, { mode: 0o600 });
      wrangler("put", key, "--path", path);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
};

async function serviceInfo() {
  const url = `https://${config.name}.phoenixes-marketing.workers.dev/`;
  const response = await fetch(url, {
    headers: { Origin: config.vars.ALLOWED_ORIGIN },
    redirect: "error", signal: AbortSignal.timeout(15000),
  });
  requireThat(response.ok, "成本服務連線失敗。");
  const info = await response.json();
  // Migration only: the verified V1/V2 release predates the capabilities response.
  // Never infer support from an arbitrary old or unrecognized deployment.
  if (info.configured && !info.costSchemas) {
    const { versions } = JSON.parse(runWrangler("deployments", "status", "--json"));
    if (versions?.length === 1 && versions[0].percentage === 100 &&
        versions[0].version_id === "92251c89-c54c-4c10-86cc-c33647bbc4c8") {
      console.warn("現有服務已確認支援 V1/V2。上一版查詢功能仍待部署。");
      return { ...info, costSchemas: [1, 2], legacy: true };
    }
  }
  return info;
}

export function syncCosts(store, service, raw, { dryRun = false, seed = false } = {}) {
  requireThat(service.configured && (service.previousVersion || service.legacy) &&
    Array.isArray(service.costSchemas) && supportedSchemas.every(v => service.costSchemas.includes(v)),
    "線上成本服務版本或設定不相容，停止寫入。");
  const currentRaw = store.read(currentKey);
  const current = validated(currentRaw, "現版");
  const currentDate = current.source.reportDate;
  const hasBackup = store.hasPrevious();
  if (raw === undefined) {
    if (!hasBackup && service.legacy) return `現版 ${currentDate} 可讀取，尚未建立上一版。`;
    requireThat(hasBackup, "缺少上一版平均成本。");
    const previous = validated(store.read(backupKey), "上一版");
    return `現版 ${currentDate}，上一版 ${previous.source.reportDate}，兩版皆可讀取。`;
  }
  const next = validated(raw, "匯出檔");
  const nextDate = next.source.reportDate;
  const sameFile = current.source.sha256 === next.source.sha256;
  const sameVersion = sameFile && current.schemaVersion === next.schemaVersion;
  const sameItems = isDeepStrictEqual(next.items, current.items);
  const backup = hasBackup ? store.read(backupKey) : null;
  function publish(key, text) {
    store.write(key, text);
    const actual = validated(store.read(key), "寫入後讀回");
    requireThat(isDeepStrictEqual(actual, JSON.parse(text)), "讀回結果不一致，請檢查 Cloudflare。");
  }
  if (seed) {
    requireThat(!hasBackup && !sameFile && nextDate < currentDate, "只能用較早的報表建立缺少的上一版。");
    requireThat(isDeepStrictEqual(Object.keys(next.items).sort(), Object.keys(current.items).sort()),
      "兩份報表的品號不一致。");
    if (!dryRun) publish(backupKey, raw);
    return `建立上一版 ${nextDate}，現版 ${currentDate} 保持不變。`;
  }
  if (sameVersion) {
    requireThat(sameItems && nextDate === currentDate, "相同檔案及格式產生不同成本，請核對解析程式。");
    if (!hasBackup && service.legacy) return `現版 ${currentDate} 沒有變更，尚未建立上一版。`;
    validated(backup, "上一版");
    return `平均成本 ${currentDate} 沒有變更，保留兩版。`;
  }
  requireThat(next.schemaVersion >= current.schemaVersion && nextDate >= currentDate &&
    (nextDate !== currentDate || sameFile || next.source.lastModified > current.source.lastModified),
    "報表較舊、修改時間不明或格式降版，停止寫入。");
  if (!dryRun) {
    // Never overwrite the live data until its backup has been read back and verified.
    publish(backupKey, currentRaw);
    requireThat(isDeepStrictEqual(validated(store.read(currentKey), "現版"), current),
      "另一台電腦已更新成本，請重新確認。");
    publish(currentKey, raw);
  }
  return `現版 ${nextDate}，符合 ${Object.keys(next.items).length} 個品項，上一版 ${currentDate}。`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [path, ...flags] = process.argv.slice(2);
    const check = path === "--check";
    const dryRun = flags.includes("--dry-run");
    requireThat(path && (check ? !flags.length : flags.every(f => ["--dry-run", "--seed-previous"].includes(f))),
      "更新參數有誤。");
    const info = await serviceInfo();
    const raw = check ? undefined : readFileSync(path, "utf8");
    const result = syncCosts(remote, info, raw, { dryRun, seed: flags.includes("--seed-previous") });
    console.log(dryRun ? "[DRY RUN]" : "[OK]", result);
  } catch (error) {
    console.error(error instanceof UpdateError ? error.message : "成本同步未完成。請檢查網路、Cloudflare 登入及 KV 權限。");
    process.exitCode = 1;
  }
}
