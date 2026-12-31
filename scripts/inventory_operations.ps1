# Both a data refresh and a feature release own this handle until verification ends.
# The file stays in place. Only the OS handle is the lock, so a crash cannot leave a stale flag.
function Enter-InventoryOperation {
    param([Parameter(Mandatory)][string]$Root)
    $folder = Join-Path $Root ".deploy"
    [void][IO.Directory]::CreateDirectory($folder)
    $path = Join-Path $folder "inventory-publish.lock"
    $waiting = $false
    while ($true) {
        try {
            return [IO.File]::Open($path, [IO.FileMode]::OpenOrCreate, [IO.FileAccess]::ReadWrite, [IO.FileShare]::None)
        }
        catch [IO.IOException] {
            if (($_.Exception.HResult -band 0xffff) -notin @(32, 33)) { throw }
            if (-not $waiting) {
                Write-Host "另一項庫存更新或功能發布正在進行。完成後將自動繼續，請勿關閉視窗。" -ForegroundColor Yellow
                $waiting = $true
            }
            Start-Sleep -Milliseconds 500
        }
    }
}

function Merge-InventoryFeature {
    param(
        [Parameter(Mandatory)][string]$Root,
        [Parameter(Mandatory)][ValidatePattern('^[0-9a-f]{40}$')][string]$Commit,
        [Parameter(Mandatory)][IO.FileStream]$InventoryLock
    )
    if (-not $InventoryLock.CanWrite -or $InventoryLock.Name -ne (Join-Path $Root ".deploy\inventory-publish.lock")) {
        throw "Missing inventory release lock."
    }
    function Invoke-ReleaseGit {
        param([string[]]$Arguments, [string]$Directory = $Root)
        $result = & git -C $Directory @Arguments
        if ($LASTEXITCODE -ne 0) { throw "Release stopped during git $($Arguments[0])." }
        return $result
    }
    $pages = Join-Path $Root ".deploy\gh-pages"
    if ((Invoke-ReleaseGit @("branch", "--show-current")) -ne "main" -or
        (Invoke-ReleaseGit @("status", "--porcelain"))) {
        throw "Release requires a clean main checkout. Existing changes were left in place."
    }
    if (Test-Path -LiteralPath $pages) {
        if ((Invoke-ReleaseGit @("branch", "--show-current") $pages) -ne "gh-pages" -or
            (Invoke-ReleaseGit @("status", "--porcelain") $pages)) {
            throw "Check the Pages checkout before releasing."
        }
    }
    Invoke-ReleaseGit @("fetch", "github", "main", "gh-pages")
    $head = Invoke-ReleaseGit @("rev-parse", "HEAD")
    if ($head -ne (Invoke-ReleaseGit @("rev-parse", "github/main"))) {
        throw "GitHub main changed. Reconcile it before releasing."
    }
    if (Test-Path -LiteralPath $pages) {
        Invoke-ReleaseGit @("merge-base", "--is-ancestor", "gh-pages", "github/gh-pages")
    }
    if (-not (Invoke-ReleaseGit @("for-each-ref", "--points-at=$Commit", "--format=%(refname)", "refs/heads/dev/"))) {
        throw "Release the exact reviewed tip of a local dev/ branch."
    }
    $base = Invoke-ReleaseGit @("merge-base", $head, $Commit)
    if ($base -eq $Commit) {
        Write-Host "Feature already integrated. Checking the live site against the current main."
        return
    }
    $app = "public/phoenixes-film-inventory"
    $data = @("data/", "$app/dashboard-data.js", "$app/purchase-alert-data.js",
              "$app/stock-history-data.js", "$app/shipment-summary.js")
    # Also reject a preview snapshot committed and then reverted in the feature history.
    if (Invoke-ReleaseGit (@("rev-list", "-1", "--full-history", "$base..$Commit", "--") + $data)) {
        throw "Feature history contains inventory data or settings. Prepare a code-only branch."
    }
    $exclude = @($data | ForEach-Object { ":(exclude)$_" })
    if (Invoke-ReleaseGit (@("diff", "--name-only", $base, $head, "--", ".") + $exclude)) {
        throw "Production code changed during development. Integrate and test in the development copy first."
    }
    Write-Host "Integrating reviewed code with production data from $head"
    Invoke-ReleaseGit @("merge", "--no-edit", "--no-stat", $Commit)
    if (Invoke-ReleaseGit (@("diff", "--name-only", $head, "HEAD", "--") + $data)) {
        throw "Unexpected change to production data. Stopped before push."
    }
    Invoke-ReleaseGit @("push", "github", "main")
}
