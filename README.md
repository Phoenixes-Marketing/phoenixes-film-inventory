# 封王封膜庫存監控

從 ERP 將 Excel 匯出到指定資料夾，雙擊「更新封膜庫存」即可上傳。每台電腦都能單獨設定來源，不需要連到共用磁碟。

雙擊 `設定ERP資料夾.cmd` 選取資料夾，或將資料夾拖到該檔案。選擇資料夾時不會上傳。新電腦未另行指定時，設定程式會建立本機 `%USERPROFILE%\封膜庫存ERP`。

正式網站使用 GitHub Pages 上線：

`https://phoenixes-marketing.github.io/phoenixes-film-inventory/`

## 換機與復原

請從 [新電腦設定與驗收](docs/new-computer-setup.md) 開始。完整複製 `main` 後執行設定程式，日常更新仍使用 `update-online-inventory.cmd`。

- `main` 保存程式、採購設定、公開資料、兩個 Worker 原始碼、測試與安裝說明。`gh-pages` 只放公開靜態頁面。
- 成本現版和備援版由 Cloudflare KV 保管，ERP 原表留在指定資料夾。GitHub 不保存成本明細、ERP 原表、登入密碼、權杖或私鑰。
- 換電腦使用同一個 GitHub 專案與 Cloudflare 帳戶。重新登入即可沿用既有服務，無須另建 KV 或重新設定網站密碼。
- [平均成本與自動備援](docs/average-cost-access.md) 說明最新成本的驗證、備份與異常處理。

## 本機預覽

正式資料夾保留給日常更新。開發前在正式資料夾執行下列指令，將 `example` 換成這次的新名稱。

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\new_development.ps1 -Name example
Set-Location -LiteralPath .\.deploy\dev-example
```

以下操作在開發副本進行。正式目錄的預覽只會顯示已保存的資料。功能發布和日常上傳共用同一個入口，詳見 [開發與發布](AGENTS.md)。

1. 將 ERP 分庫狀況表與庫存異動明細表匯出成 `.xlsx`，放在來源資料夾；兩份報表不必同時存在。
2. 在測試副本執行 `python -X utf8 -B scripts\refresh_inventory_history.py --app public\phoenixes-film-inventory` 更新庫存與趨勢。若只想檢查來源，請使用換機文件中的唯讀驗收指令。
3. 用 `scripts\start_dashboard.ps1` 啟動本機預覽。

線上更新：

1. 將要更新的 ERP 報表匯出成 `.xlsx`，放在來源資料夾。
2. 雙擊 `update-online-inventory.cmd`。
3. 等視窗顯示「線上網站已顯示最新資料」。

詳細一鍵更新流程：

`docs\online-update.md`

新電腦設定與交接指南：

`docs\new-computer-setup.md`

在新電腦 clone repo 後，可執行：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\setup_new_computer.ps1
```

如需重建桌面與開始功能表捷徑：

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\create_shortcuts.ps1
```

本機預覽：

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\start_dashboard.ps1
```

預設網址：

`http://localhost/phoenixes-film-inventory/`

同網段手機可嘗試：

`http://192.168.5.47/phoenixes-film-inventory/`

或：

`http://Phoenixes-MD/phoenixes-film-inventory/`

所有分類與庫存顏色規則記錄在：

`docs\分類與庫存規則.md`

今日瀏覽次數功能與 API 設定記錄在：

`docs\traffic-counter.md`

平均成本登入、Cloudflare 資料與修改密碼方式記錄在：

`docs\average-cost-access.md`

如需讓同網段同事測試，可把 `Bind` 改成 `0.0.0.0`：

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\start_dashboard.ps1 -Bind 0.0.0.0 -Port 80
```

第一版只顯示五個倉：

- 台北倉
- 台中倉
- 臺南倉
- 高雄倉
- 欣凱倉

核心檔案：

- `public\phoenixes-film-inventory\index.html`：監控儀表板頁面
- `public\phoenixes-film-inventory\dashboard-data.js`：目前上線資料
- `public\phoenixes-film-inventory\traffic-counter-config.js`：今日瀏覽次數 API 設定
- `workers\traffic-counter`：今日瀏覽次數 Cloudflare Worker + D1 範本
- `workers\average-cost-auth`：平均成本密碼驗證 Cloudflare Worker
- `scripts\build_dashboard.py`：讀取 ERP Excel 並產生資料
- `scripts\build_average_cost.py`：讀取庫存異動明細表並產生受保護的平均成本資料
- `scripts\update_average_cost.ps1`：只在有新成本報表時更新 Cloudflare，否則維持原資料
- `scripts\update_online_inventory.ps1`：一鍵更新與上傳 GitHub Pages
- `scripts\setup_new_computer.ps1`：新電腦初始化與環境檢查
- `update-online-inventory.cmd`：給使用者雙擊的更新入口
- `docs\分類與庫存規則.md`：分類與庫存顏色規則
- `docs\traffic-counter.md`：今日瀏覽次數植入、部署、修改與移除說明
