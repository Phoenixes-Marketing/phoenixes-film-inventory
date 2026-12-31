# 換機與復原指南

適用於 Windows。新電腦可直接讀取本機的 ERP Excel，不需要共用資料夾或指定磁碟代號。更新網站時需連上網路並有 GitHub、Cloudflare 權限。安裝與驗收不會發布網站、改動成本或上傳報表。

## 1. 準備帳號和環境

- 安裝 Git for Windows、Python 3.11（含 pip）、Node.js 22.18 以上的 22 版或 24 LTS（含 npm）以及 Windows PowerShell 5.1。已測試的組合為 Python 3.11、Node.js 22.22.3。
- 在新電腦設定 Git 提交者姓名與電子郵件。從 Git Credential Manager 登入有權推送此專案兩個分支的帳號，或為新電腦建立並授權自己的 SSH 金鑰。不要把憑證寫進網址。
- 準備一個存放 ERP 報表的資料夾，例如 `D:\ERP匯出`。建議放在專案外。分庫狀況表和庫存異動明細表可直接匯出到該處，日常可只更新其中一張。無須複製舊電腦的全部 Excel。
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

### 選擇 ERP 匯出資料夾

雙擊專案中的 `設定ERP資料夾.cmd`，選擇你要匯出 Excel 的資料夾。也可以直接把資料夾拖曳到這個檔案。按取消會保留原設定，設定時不會上傳。若未另行指定，新機設定程式會在使用者家目錄建立 `%USERPROFILE%\封膜庫存ERP`。在檔案總管的路徑列貼上這個位置即可開啟。

也可以在安裝指令最後加上 `-Source "D:\ERP匯出"` 指向已存在的目錄。資料夾選擇僅存於該專案的本機 Git 設定，桌面捷徑、庫存與出貨、成本更新和預覽都沿用這個位置。若資料夾已搬走，重新指定即可。只換資料夾不必重裝工具。變更專案本身的位置時，請重新建立捷徑。

執行 `python -X utf8 -B scripts\erp_source.py` 可查看目前路徑。單次執行 `update-online-inventory.cmd -Source "D:\其他報表"` 僅覆蓋該次來源，不改動保存的設定。可自選共用目錄，但系統不會額外掃描其他磁碟。

## 3. 確認可接手

完整設定程式會依序檢查下列項目。

1. 核對 Git 遠端、`main` 版本及兩個分支的推送預演。初次正式更新時工具會自動建立 `.deploy\gh-pages`。
2. 依 `requirements.txt` 安裝 Python 套件，依 `package-lock.json` 以 `npm ci` 安裝成本工具，執行程式測試和型別檢查。新電腦不需要複製舊機的 `node_modules` 或 `.dev.vars`。
3. 用暫存目錄驗證庫存歷史、出貨、採購設定與成本解析。核對品項數及日期，未提供的報表無法驗證。設定程式不改寫已追蹤的庫存檔。
4. 建立「更新封膜庫存」捷徑，確認線上成本服務支援自動備援，核對最新成本與備份內容一致。檢查結果不含成本金額。
5. 若有跳過檢查、缺少報表、尚未部署備援、登入失敗或版本不一致的提示，請先處理相應項目。讀取和 Git 推送預演無法證實真正的寫入權限。首次獲授權更新後，依 [上線流程](online-update.md) 檢查兩個分支、網站、成本日期與備份驗證結果。

安裝完成後，可單獨執行以下檢查。工具會沿用這台電腦選定的資料夾。

```powershell
python -X utf8 -B scripts\verify_inventory_restore.py
node --experimental-strip-types workers\average-cost-auth\sync-cost.mjs --check
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\update_average_cost.ps1 -DryRun
```

若只需在乾淨副本驗證環境，可用 `-SkipShortcut` 保留原本捷徑。離線或沒有報表可加 `-SkipRemoteCheck`、`-NoSourceCheck`。未安裝 Node.js 時可用 `-SkipCloudflareSetup` 檢查公開庫存部分。這些選項都不代表完整驗收。

## 4. 換班、換機或環境故障

新電腦只需要還原正式專案並建立正式捷徑，不要複製舊電腦的 `.deploy` 或鎖檔。要開發時依 [AGENTS.md](../AGENTS.md) 就地建立獨立副本。新電腦使用相同的一鍵更新與發布排隊機制，保護範圍限同一份正式專案。

- 每次改用另一台電腦前，先檢查 `git status -sb`。工作區乾淨時執行 `git pull --ff-only github main`。同時間只用一台電腦上傳，避免兩邊競寫。
- 更新前確認庫存、出貨和成本的報表日期，日常雙擊 `update-online-inventory.cmd`。若 Git 推送中斷，先看 `logs` 和兩個分支的狀態，不要強制推送。
- [成本復原](average-cost-access.md) 與 [瀏覽計數](traffic-counter.md) 使用不同的 Cloudflare 服務。GitHub 保存 Worker 程式和計數器的 D1 建表檔，不含 KV 成本內容、D1 歷史紀錄、ERP 來源檔或任何登入憑證。
- 若連 Cloudflare 帳戶或儲存空間也遺失，需先由管理員復原帳戶和權限，再依公司保留的原始報表重建成本。只還原 GitHub 無法重建私密資料。
