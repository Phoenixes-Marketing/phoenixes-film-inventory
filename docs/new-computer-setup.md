# 換機與復原指南

適用於 Windows。只要 GitHub、原 Cloudflare 帳戶和 ERP 共用資料夾仍可使用，即可在新電腦接手。安裝與驗收不會發布網站、改動成本或上傳報表。

## 1. 準備帳號和環境

- 安裝 Git for Windows、Python 3.11（含 pip）、Node.js 22.18 以上的 22 版或 24 LTS（含 npm）以及 Windows PowerShell 5.1。已測試的組合為 Python 3.11、Node.js 22.22.3。
- 在新電腦設定 Git 提交者姓名與電子郵件。從 Git Credential Manager 登入有權推送此專案兩個分支的帳號，或為新電腦建立並授權自己的 SSH 金鑰。不要把憑證寫進網址。
- 連到公司 ERP 匯出目錄，預設為 `Z:\TO承憲\ERP\IACF`。確認能讀到分庫狀況表與庫存異動明細表。日常可只更新一張表。
- 準備具備原 Cloudflare 帳戶 Workers KV 讀寫權限的身分。部署 Worker 時才需要編輯 Worker 的權限。網頁共用密碼無法取代管理員登入。

## 2. 從 GitHub 還原

在 PowerShell 開啟預定的上層資料夾，選用 HTTPS 或 SSH 其一。已有使用中的資料夾時，請先確認未提交的修改，勿覆蓋。

```powershell
git clone -o github -b main https://github.com/Phoenixes-Marketing/phoenixes-film-inventory.git "封王封膜庫存監控"
Set-Location -LiteralPath ".\封王封膜庫存監控"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\setup_new_computer.ps1 -SkipRemoteCheck
& ".\workers\average-cost-auth\node_modules\.bin\wrangler.cmd" login
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\setup_new_computer.ps1
```

使用 SSH 時把 clone 網址換成 `git@github.com:Phoenixes-Marketing/phoenixes-film-inventory.git`。登入 Cloudflare 時請在瀏覽器中確認帳戶。若已完成登入，可直接執行最後一行。

若資料夾或磁碟代號不同，在設定指令最後加上 `-Source "X:\ERP\IACF"`。設定會保存於此複本的 Git 本機設定，桌面捷徑會沿用。移動專案後請重跑設定以更新捷徑。

## 3. 確認可接手

完整設定程式會依序檢查下列項目。

1. 核對 Git 遠端、`main` 版本及兩個分支的推送預演。初次正式更新時工具會自動建立 `.deploy\gh-pages`。
2. 依 `requirements.txt` 安裝 Python 套件，依 `package-lock.json` 以 `npm ci` 安裝成本工具，執行程式測試和型別檢查。新電腦不需要複製舊機的 `node_modules` 或 `.dev.vars`。
3. 用暫存目錄驗證庫存歷史、出貨、採購設定與成本解析。核對品項數及日期，未提供的報表無法驗證。設定程式不改寫已追蹤的庫存檔。
4. 建立「更新封膜庫存」捷徑，確認線上成本服務支援的格式，讀取受保護的現版與上一版並只顯示檢查結果。
5. 若有跳過檢查、缺少報表、尚未部署備援、登入失敗或版本不一致的提示，請先處理相應項目。讀取和 Git 推送預演無法證實真正的寫入權限。首次獲授權更新後，依 [上線流程](online-update.md) 檢查兩個分支、網站、成本日期與切換結果。

已安裝依賴後，可單獨執行以下檢查。請代入實際來源路徑。

```powershell
python -X utf8 -B scripts\verify_inventory_restore.py --source "Z:\TO承憲\ERP\IACF"
node --experimental-strip-types workers\average-cost-auth\sync-cost.mjs --check
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\update_average_cost.ps1 -DryRun
```

若只需在乾淨副本驗證環境，可用 `-SkipShortcut` 保留原本捷徑。離線或沒有報表可加 `-SkipRemoteCheck`、`-NoSourceCheck`。未安裝 Node.js 時可用 `-SkipCloudflareSetup` 檢查公開庫存部分。這些選項都不代表完整驗收。

## 4. 換班、換機或環境故障

- 每次改用另一台電腦前，先檢查 `git status -sb`。工作區乾淨時執行 `git pull --ff-only github main`。同時間只用一台電腦上傳，避免兩邊競寫。
- 更新前確認庫存、出貨和成本的報表日期，日常雙擊 `update-online-inventory.cmd`。若 Git 推送中斷，先看 `logs` 和兩個分支的狀態，不要強制推送。
- [成本復原](average-cost-access.md) 與 [瀏覽計數](traffic-counter.md) 使用不同的 Cloudflare 服務。GitHub 保存 Worker 程式和計數器的 D1 建表檔，不含 KV 成本內容、D1 歷史紀錄、ERP 來源檔或任何登入憑證。
- 若連 Cloudflare 帳戶或儲存空間也遺失，需先由管理員復原帳戶和權限，再依公司保留的原始報表重建成本。只還原 GitHub 無法重建私密資料。
