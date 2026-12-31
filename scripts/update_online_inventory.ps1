param(
    [string]$Source = "",
    [switch]$NoOpen,
    [switch]$SkipVerify,
    [ValidatePattern('^[0-9a-f]{40}$')][string]$ReleaseCommit
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot "..")).Path
$lockHandle = $null
try {
    if ((& git -C $root branch --show-current) -ne "main" -or $LASTEXITCODE) {
        throw "開發區禁止正式上傳。請使用正式資料夾的「更新封膜庫存」捷徑。"
    }
    if ($ReleaseCommit -and ($Source -or $SkipVerify)) {
        throw "功能發布只使用正式版已保存的資料，必須完成線上驗證。"
    }
    . (Join-Path $PSScriptRoot "inventory_operations.ps1")
    $lockHandle = Enter-InventoryOperation -Root $root
    if ($ReleaseCommit) {
        Merge-InventoryFeature -Root $root -Commit $ReleaseCommit -InventoryLock $lockHandle
    }
    # Load the latest implementation after waiting, even when a release updated the scripts.
    & (Join-Path $PSScriptRoot "inventory_pipeline.ps1") -InventoryLock $lockHandle -CodeOnly:([bool]$ReleaseCommit) -Source $Source -NoOpen:$NoOpen -SkipVerify:$SkipVerify
    exit $LASTEXITCODE
}
catch {
    Write-Host $_.Exception.Message -ForegroundColor Red
    exit 1
}
finally {
    if ($null -ne $lockHandle) { $lockHandle.Dispose() }
}
