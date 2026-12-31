param(
    [string]$Source = "",
    [string]$DashboardData = "",
    [switch]$DryRun,
    [switch]$SeedPrevious,
    [IO.FileStream]$InventoryLock
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

try {
    [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
    $OutputEncoding = [System.Text.UTF8Encoding]::new($false)
}
catch {
    # Older PowerShell hosts can ignore console encoding setup.
}

if ($SeedPrevious -and (-not $Source -or -not (Test-Path -LiteralPath $Source -PathType Leaf))) {
    throw "建立上一版時，請指定經核對的單一舊報表。"
}

$ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
if (-not $DryRun -and ((& git -C $ProjectRoot branch --show-current) -ne "main" -or $LASTEXITCODE)) {
    throw "Publish costs only from the main checkout. Use -DryRun for development."
}
if ([string]::IsNullOrWhiteSpace($DashboardData)) {
    $DashboardData = Join-Path $ProjectRoot "public\phoenixes-film-inventory\dashboard-data.js"
}

$BuildScript = Join-Path $PSScriptRoot "build_average_cost.py"
$WorkerDir = Join-Path $ProjectRoot "workers\average-cost-auth"
$Publisher = Join-Path $WorkerDir "sync-cost.mjs"
$TempOutput = Join-Path ([System.IO.Path]::GetTempPath()) ("phoenixes-average-cost-{0}.json" -f [guid]::NewGuid().ToString("N"))

$ownLock = $null
try {
    if (-not $DryRun) {
        if ($null -eq $InventoryLock) {
            . (Join-Path $PSScriptRoot "inventory_operations.ps1")
            $ownLock = Enter-InventoryOperation -Root $ProjectRoot
        }
        elseif (-not $InventoryLock.CanWrite -or $InventoryLock.Name -ne (Join-Path $ProjectRoot ".deploy\inventory-publish.lock")) {
            throw "Invalid inventory update lock."
        }
    }
    $pythonCommand = Get-Command "python" -ErrorAction SilentlyContinue
    $pythonArgs = @()
    if (-not $pythonCommand) {
        $pythonCommand = Get-Command "py"
        $pythonArgs = @("-3")
    }
    if ([string]::IsNullOrWhiteSpace($Source)) {
        $Source = & $pythonCommand.Source @pythonArgs -X utf8 -B "$PSScriptRoot\erp_source.py"
        if ($LASTEXITCODE) { throw "無法讀取 ERP 資料夾設定。" }
    }
    if (-not (Test-Path -LiteralPath $Source)) { throw "找不到 ERP 來源 $Source，請重新選擇資料夾。" }
    $pythonArgs += @("-X", "utf8", "-B", $BuildScript, "--source", $Source, "--dashboard", $DashboardData, "--output", $TempOutput)
    & $pythonCommand.Source @pythonArgs
    if ($LASTEXITCODE -eq 3 -and -not $SeedPrevious) {
        Write-Host "  未找到庫存異動明細表，平均成本維持原樣。"
        return
    }
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $TempOutput)) {
        throw "庫存異動明細表未通過驗證，未上傳成本。"
    }
    $nodeArgs = @("--experimental-strip-types", $Publisher, $TempOutput)
    if ($DryRun) { $nodeArgs += "--dry-run" }
    if ($SeedPrevious) { $nodeArgs += "--seed-previous" }
    & node @nodeArgs
    if ($LASTEXITCODE -ne 0) { throw "平均成本更新未通過驗證，請檢查上述訊息。" }
}
finally {
    if ($null -ne $ownLock) { $ownLock.Dispose() }
    if (Test-Path -LiteralPath $TempOutput -PathType Leaf) {
        Remove-Item -LiteralPath $TempOutput -Force
    }
}
