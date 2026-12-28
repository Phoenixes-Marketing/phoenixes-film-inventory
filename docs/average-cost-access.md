# 平均成本登入與 Cloudflare 管理

正式庫存網址維持不變：

`https://phoenixes-marketing.github.io/phoenixes-film-inventory/`

公開庫存仍由 GitHub Pages 提供。平均成本（未稅）不會放進 GitHub Pages 或公開 JavaScript；使用者輸入共用密碼後，瀏覽器才向 Cloudflare Worker 取得成本資料。

## Cloudflare 資源

- Worker 技術名稱：`phoenixes-film-inventory-cost`
- Worker 用途：封王封膜庫存－平均成本登入服務
- KV 中文名稱：`封王封膜庫存－平均成本資料`
- 現版與上一版分別使用同一個受保護 KV 的 `average-cost-data` 與 `average-cost-data-previous`。
- 原有瀏覽計數 Worker：`phoenixes-film-inventory-traffic`
- 原有瀏覽計數 D1：`phoenixes-film-inventory-traffic`

Worker 技術名稱同時會出現在 `workers.dev` 網址中。為避免改網址造成正式頁面中斷，原有計數器與新成本 Worker 都保留英數技術名稱；中文用途寫在部署訊息與本文件中。KV 名稱只供後台辨識，不影響程式綁定，因此使用中文。

## 修改共用密碼

1. 登入 Cloudflare。
2. 進入「Workers & Pages」。
3. 選擇 `phoenixes-film-inventory-cost`。
4. 進入 Settings／Bindings（設定／綁定）。
5. 找到 Variables and Secrets（變數與密鑰）。
6. 編輯 `INVENTORY_SHARED_PASSWORD`，輸入新密碼並儲存／部署。

密碼只存成 Cloudflare Secret，Git、網頁與本文件都沒有密碼值。修改密碼後，既有的 30 天解鎖會立即失效，所有裝置都要用新密碼重新登入。

`SESSION_SECRET` 是簽署 30 天登入憑證的系統密鑰，平常不要修改；若懷疑登入憑證外洩，可以更新它，讓所有裝置立即失效。

## 日常更新

把分庫狀況表、庫存異動明細表放在同一個 IACF 資料夾後，執行：

`update-online-inventory.cmd`

程式會依內容辨識兩種報表，各自選擇報表日期最新的版本：

- 有新分庫狀況表：更新公開庫存。
- 有新庫存異動明細表：更新 Cloudflare 平均成本。
- 沒有其中一份或版本相同：該部分維持原資料。
- 新成本表未涵蓋全部監控品項：停止成本更新，保留 Cloudflare 舊資料。
- 最後一筆成本為 `0`：改用同份報表中該品項最後一筆非零平均成本；若沒有非零紀錄，仍顯示 `NT$0.00`。欄位名稱維持「平均成本（未稅）」。

## 查看上一版與復原

部署新版成本 Worker 與對應的網頁後，解鎖即可看到報表日期。按「查看上一版」切換，再按「回到現版」即可回復。此功能只切換平均成本，庫存、出貨與採購提醒保持原狀。重新整理以現版為優先。

若現版缺少、讀取失敗、格式不支援、品項數量與摘要不符或成本不是有效數字，服務會改讀上一版。畫面以橘色標示上一版及日期，並提供「重試現版」。兩版都讀不到時才顯示錯誤。沒有正確登入時兩版都不提供。整個 Cloudflare 服務或網路中斷時，兩版都無法讀取。

### 更新與驗證

1. 上傳工具和 Worker 共用 `src/cost-data.ts`。工具檢查線上服務宣告的格式，舊服務只允許已核對的 V1/V2 過渡版本。遇到未識別版本、無法讀取現版、來源日期倒退或報表驗證失敗時停止寫入。
2. 新報表先保存原本的現版，再讀回比對，核對無誤才可更新現版。更新完成後逐筆比對寫入內容。同一份報表重跑不會擠掉上一版。
3. 兩個 KV 值分開寫入，不是單一交易。勿同時從兩台上傳。若中途斷線，查清兩版和最後成功日期後再重試。兩個值可能暫時相同。保留歷次 ERP 原表，以便重建。
4. `node --experimental-strip-types workers/average-cost-auth/sync-cost.mjs --check` 只讀取版本與檢查資料，不輸出金額。若現版損壞，先用網頁查上一版，由管理員核對原始報表後復原。不要用損壞的資料覆蓋備援。

### 首次建立上一版

只有在上一版尚不存在時，才使用已確認的較早報表。將下例的路徑換成單一庫存異動明細檔案，先預演。

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\update_average_cost.ps1 -Source "X:\ERP\IACF\舊報表.xlsx" -SeedPrevious -DryRun
```

確認日期與品號一致、取得正式寫入授權後，移除 `-DryRun` 執行一次。此模式只建立缺少的上一版，無法覆蓋現版或已存在的上一版。若當時沒有留下 JSON，依照舊報表重建的資料會套用目前的成本計算規則。

### 變更格式時的發布順序

先測試新舊格式、錯誤回退和備份讀回，再更新服務及前端，最後才讓上傳程式送出新格式。確認 `npm test`、`npm run check` 和 `wrangler deploy --dry-run` 均通過。正式部署、寫入 KV 和推送 GitHub 各需當次授權。僅變更上傳工具或換機時，無須重新部署既有 Worker。

## 安全特性與限制

- 成本 API 只接受正式 GitHub Pages 網址的瀏覽器跨來源請求。
- 密碼連續錯誤會依來源位址暫時限制嘗試次數。
- 解鎖憑證在該瀏覽器保存 30 天；不是用 IP 共享，所以每台新裝置第一次都要輸入密碼。
- 修改共用密碼或 `SESSION_SECRET` 會使舊憑證失效。
- 共用密碼無法分辨是哪一位同事，也無法阻止已取得成本的人截圖或轉傳；密碼需要定期更換並只提供給內部同事。
