# 平均成本登入與 Cloudflare 管理

正式庫存網址維持不變：

`https://phoenixes-marketing.github.io/phoenixes-film-inventory/`

公開庫存仍由 GitHub Pages 提供。平均成本（未稅）不會放進 GitHub Pages 或公開 JavaScript；使用者輸入共用密碼後，瀏覽器才向 Cloudflare Worker 取得成本資料。

## Cloudflare 資源

- Worker 技術名稱：`phoenixes-film-inventory-cost`
- Worker 用途：封王封膜庫存－平均成本登入服務
- KV 中文名稱：`封王封膜庫存－平均成本資料`
- 受保護的 KV 保存最新成本 `average-cost-data`、最新驗證備份 `average-cost-data-last-good` 和上一期緊急備援 `average-cost-data-previous`。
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

把分庫狀況表或庫存異動明細表存到這台電腦指定的 ERP 匯出資料夾後，執行：

`update-online-inventory.cmd`

程式會依內容辨識兩種報表，各自選擇報表日期最新的版本：

- 有新分庫狀況表：更新公開庫存。
- 有新庫存異動明細表：更新 Cloudflare 平均成本。
- 沒有其中一份或版本相同：該部分維持原資料。
- 新成本表未涵蓋全部監控品項：停止成本更新，保留 Cloudflare 舊資料。
- 最後一筆成本為 `0`：改用同份報表中該品項最後一筆非零平均成本；若沒有非零紀錄，仍顯示 `NT$0.00`。欄位名稱維持「平均成本（未稅）」。

## 平均成本自動備援

解鎖後，頁面只顯示最新平均成本。正常讀取時不查備份，畫面沒有版本選單、切換按鈕或備份提示。舊網頁送出的版本參數也不會指定歷史資料。

若主要資料缺少、讀取失敗或格式驗證未通過，服務先讀取最近一次驗證成功的成本副本。兩份都無法使用時才讀取上一期緊急備援。只在使用備份期間顯示實際報表日期。頁面保持開啟且可見時，每分鐘自動重試，恢復後移除提示。原先的庫存、出貨與採購提醒不受影響。所有資料都要通過登入驗證，若網路或整個 Cloudflare 服務中斷，無法重新取得成本。

### 更新與驗證

1. 上傳工具與 Worker 共用 `src/cost-data.ts`。工具確認服務支援自動備援與 V1/V2 格式。若無法驗證現有成本、來源日期倒退或報表驗證失敗，停止寫入。
2. 新報表先將原有成本保存為緊急備援。核對後才更新主要資料，逐筆讀回一致後再寫入最新備份並核對。
3. 各份資料分開寫入，勿同時從兩台電腦上傳。若中途斷線，請核對最後成功日期及報表內容。若只有最新備份缺少或不一致，重跑相同的已驗證報表即可補齊，不會覆蓋上一期緊急備援。初次啟用時也用這種方式建立最新備份。
4. `node --experimental-strip-types workers/average-cost-auth/sync-cost.mjs --check` 只比對主要資料與最新備份，不輸出金額。若主要資料損壞，由管理員核對原表再復原，不得把損壞資料存為備份。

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
