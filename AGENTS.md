# 封王封膜庫存監控 Agent 指引

這個 repo 是 Phoenixes 封膜庫存監控系統。當使用者要求設定新電腦、更新庫存、調整儀表板或維護一鍵上傳工具時，先閱讀：

1. `README.md`
2. `docs/new-computer-setup.md`
3. `docs/online-update.md`
4. `docs/分類與庫存規則.md`

新電腦設定請優先執行：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\setup_new_computer.ps1
```

正式更新入口是：

```cmd
update-online-inventory.cmd
```

重要原則：

- 沒有使用者明確確認「上線」、「更新」、「確認執行」或「幫我上傳」時，不要執行正式上傳或 push。
- 不要提交 Excel 暫存檔 `~$*.xlsx`。
- 不要把密碼、token、cookie、SSH private key 寫進 repo。
- ERP 來源依各台電腦的設定。用 `python -X utf8 -B scripts\erp_source.py` 查詢實際路徑，未指定時使用 `%USERPROFILE%\封膜庫存ERP`。本機資料夾即可，不需掛載共用磁碟。
- 預設專案資料夾是 `D:\封王封膜庫存監控`。
- GitHub Pages 正式網址是 `https://phoenixes-marketing.github.io/phoenixes-film-inventory/`。

## 日常更新與開發分開

- 正式根目錄的 `main` 留給使用者的一鍵更新。開發、修改文件、執行會產檔的測試與預覽，一律先建立獨立開發副本。禁止直接在正式根目錄編修或暫存開發中的檔案，禁止借用 `.deploy/gh-pages` 測試。
- 從正式根目錄執行 `powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\new_development.ps1 -Name task-name`。將 task-name 換成當次唯一名稱，進入 `.deploy/dev-task-name`，確認分支是 `dev/task-name`。後續所有編輯工具和命令都指定這個副本，開工後再確認正式目錄沒有新增修改。
- 開發副本沿用 ERP 資料夾設定。不得重建正式捷徑、改寫 ERP 設定或啟動正式上傳。測試資料留在暫存目錄或副本，僅提交審查過的程式、文件和測試。禁止提交預覽產生的庫存、歷史、出貨、採購資料或 ERP Excel。
- 保留使用者的新資料及其他未提交修改。正式目錄出現更新中的檔案時，不得 reset、stash、清理、代為提交或停用保護檢查。先查一鍵更新紀錄。驗收仍需測試桌機與手機、核對歷史及成本保護。

## 經授權的功能發布

1. 在開發副本測試，確認實際差異與完整提交碼。先取得本次正式上線及 GitHub 備份授權。Cloudflare 變更須另核對授權範圍。
2. 回到正式根目錄，執行 `update-online-inventory.cmd -ReleaseCommit 完整40碼提交碼 -NoOpen`。只用經核對的開發分支最新提交。不得手動複製副本覆蓋正式資料，或在排隊機制外先合併、推送或部署。
3. 一鍵更新與功能發布共用正式資料夾的排他鎖，直到驗證結束。已有更新進行時等候，不要中止使用者的程序，也不要刪鎖檔。取得鎖後以最新正式資料整合程式。若正式版程式已變更，回開發區重新整合、測試。不同電腦或不同正式副本不共用此鎖，請錯開上傳。
4. 功能發布不重讀 ERP、不輪替成本。若功能需要更新資料格式，須在授權範圍內另跑正常一鍵更新並驗證。發布後核對本機與 GitHub 的 main、gh-pages、線上檔案及庫存資料。未驗證不得回報完成。
