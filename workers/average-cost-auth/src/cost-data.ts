// Shared by the Worker and the Windows uploader. V2 changes only the zero-cost rule.
export const supportedSchemas = [1, 2];
export const lastGoodKey = (key: string) => `${key}-last-good`;
export const previousKey = (key: string) => `${key}-previous`;

type CostData = {
  schemaVersion: number;
  generatedAt: string;
  source: { reportDate: string; sha256: string; lastModified: string };
  items: Record<string, { averageCost: number }>;
  summary: { dashboardItemCount: number; matchedItemCount: number; missingCostCount: number };
};

const invalid = { error: "平均成本資料格式有誤，請聯絡管理員檢查資料。" } as const;

export function parseCosts(raw: string | null): { data: CostData } | { error: string } {
  if (raw === null) return { error: "平均成本資料尚未上傳。" };
  let data: CostData;
  try {
    data = JSON.parse(raw);
  } catch {
    return invalid;
  }
  if (!Number.isInteger(data?.schemaVersion)) return invalid;
  if (!supportedSchemas.includes(data.schemaVersion)) {
    return { error: "目前不支援這個平均成本資料版本，請聯絡管理員更新服務。" };
  }
  const { items, summary, source } = data;
  if (!items || typeof items !== "object" || Array.isArray(items)) return invalid;
  const entries = Object.entries(items);
  if (
    !entries.length ||
    entries.some(([code, item]) => !code.trim() || !Number.isFinite(item?.averageCost)) ||
    summary?.dashboardItemCount !== entries.length ||
    summary.matchedItemCount !== entries.length ||
    summary.missingCostCount !== 0 ||
    !/^\d{4}-\d{2}-\d{2}$/.test(source?.reportDate) ||
    !/^[a-f0-9]{64}$/.test(source.sha256)
  ) return invalid;
  return { data };
}
