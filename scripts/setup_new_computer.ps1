param(
    [string]$Source = "",
    [switch]$SkipPipInstall,
    [switch]$SkipCloudflareSetup,
    [switch]$SkipShortcut,
    [switch]$NoSourceCheck,
    [switch]$SkipRemoteCheck
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

try {
    [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
    $OutputEncoding = [System.Text.UTF8Encoding]::new($false)
}
catch {
    # Older PowerShell hosts can ignore console encoding setup.
}

function Join-Chars {
    param([int[]]$Codes)
    return -join ($Codes | ForEach-Object { [char]$_ })
}

function Write-Step {
    param([string]$Message)
    Write-Host ""
    Write-Host "== $Message" -ForegroundColor Cyan
}

function Write-Ok {
    param([string]$Message)
    Write-Host "[OK] $Message" -ForegroundColor Green
}

function Write-Note {
    param([string]$Message)
    Write-Host "  $Message" -ForegroundColor DarkGray
}

function Require-Command {
    param([string]$Name)

    $command = Get-Command $Name -ErrorAction SilentlyContinue
    if (-not $command) {
        throw "Command not found: $Name"
    }

    return $command
}

function Invoke-Checked {
    param(
        [string]$Command,
        [string[]]$Arguments,
        [string]$WorkingDirectory = $ProjectRoot
    )

    Push-Location $WorkingDirectory
    try {
        & $Command @Arguments
        if ($LASTEXITCODE -ne 0) {
            throw "Command failed: $Command $($Arguments -join ' ')"
        }
    }
    finally {
        Pop-Location
    }
}

function Get-GitOutput {
    param([string[]]$Arguments)

    $output = & git -C $ProjectRoot @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "Git command failed: git -C $ProjectRoot $($Arguments -join ' ')"
    }

    return $output
}

$ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$sourceTool = Join-Path $PSScriptRoot "erp_source.py"
$RepoUrlSsh = "git@github.com:Phoenixes-Marketing/phoenixes-film-inventory.git"
$RequirementsFile = Join-Path $ProjectRoot "requirements.txt"
$Updater = Join-Path $ProjectRoot "update-online-inventory.cmd"
$UpdateScript = Join-Path $ProjectRoot "scripts\update_online_inventory.ps1"
$ShortcutScript = Join-Path $ProjectRoot "scripts\create_shortcuts.ps1"
$PurchaseAlertSettingsName = Join-Chars @(0x63A1, 0x8CFC, 0x63D0, 0x9192, 0x8A2D, 0x5B9A)
$PurchaseAlertSettingsFile = Join-Path $ProjectRoot "data\$PurchaseAlertSettingsName.xlsx"
$AverageCostWorkerDir = Join-Path $ProjectRoot "workers\average-cost-auth"
$AverageCostWorkerPackage = Join-Path $AverageCostWorkerDir "package.json"

Write-Host "Phoenixes Film Inventory - New Computer Setup" -ForegroundColor White
Write-Note "Project folder: $ProjectRoot"

Write-Step "Checking required commands"
Require-Command -Name "git" | Out-Null
$pythonCommand = Get-Command "python" -ErrorAction SilentlyContinue
$pythonArgsPrefix = @()
if (-not $pythonCommand) {
    $pythonCommand = Require-Command -Name "py"
    $pythonArgsPrefix = @("-3")
}
Require-Command -Name "powershell" | Out-Null
Write-Ok "Required commands are available"

Write-Step "Checking repository"
$insideWorkTree = (& git -C $ProjectRoot rev-parse --is-inside-work-tree 2>$null)
if ($LASTEXITCODE -ne 0 -or $insideWorkTree -ne "true") {
    throw "This folder is not a Git repository. Clone the repo first: $RepoUrlSsh"
}
if ((Get-GitOutput -Arguments @("branch", "--show-current")) -ne "main") {
    throw "Check out the main branch first."
}
foreach ($field in @("user.name", "user.email")) {
    & git -C $ProjectRoot config --get $field *> $null
    if ($LASTEXITCODE -ne 0) { throw "Please configure git $field before setup." }
}

$remoteNames = @(Get-GitOutput -Arguments @("remote"))
if ($remoteNames -notcontains "github") {
    if ($remoteNames -contains "origin") {
        $originUrl = (Get-GitOutput -Arguments @("remote", "get-url", "origin") | Select-Object -First 1)
        Invoke-Checked -Command "git" -Arguments @("-C", $ProjectRoot, "remote", "add", "github", $originUrl)
        Write-Ok "Added github remote from origin"
    }
    else {
        Invoke-Checked -Command "git" -Arguments @("-C", $ProjectRoot, "remote", "add", "github", $RepoUrlSsh)
        Write-Ok "Added github remote: $RepoUrlSsh"
    }
}
else {
    Write-Ok "github remote exists"
}
if (-not $SkipRemoteCheck) {
    Write-Step "Checking GitHub access without pushing"
    foreach ($url in @((Get-GitOutput -Arguments @("remote","get-url","github")), (Get-GitOutput -Arguments @("remote","get-url","--push","github")))) {
        if ($url -notmatch '^(git@github\.com:|https://github\.com/|ssh://git@github\.com/)Phoenixes-Marketing/phoenixes-film-inventory(\.git)?$') {
            throw "Unexpected github remote. Check the repository and use a credential manager for HTTPS."
        }
    }
    Invoke-Checked -Command "git" -Arguments @("fetch","github","main","gh-pages")
    if ((Get-GitOutput -Arguments @("rev-parse","HEAD")) -ne (Get-GitOutput -Arguments @("rev-parse","github/main"))) {
        throw "This clone differs from github/main. Check git status and sync before updating."
    }
    Invoke-Checked -Command "git" -Arguments @("push","--dry-run","github","HEAD:refs/heads/main","refs/remotes/github/gh-pages:refs/heads/gh-pages")
}

Write-Step "Checking project files"
foreach ($path in @($RequirementsFile, $Updater, $UpdateScript, $ShortcutScript, $PurchaseAlertSettingsFile, $AverageCostWorkerPackage, $sourceTool,
        "$AverageCostWorkerDir\package-lock.json", "$AverageCostWorkerDir\sync-cost.mjs", "$AverageCostWorkerDir\wrangler.jsonc",
        "$PSScriptRoot\inventory_operations.ps1", "$PSScriptRoot\inventory_pipeline.ps1", "$PSScriptRoot\new_development.ps1",
        "$PSScriptRoot\update_average_cost.ps1", "$PSScriptRoot\refresh_inventory_history.py", "$PSScriptRoot\verify_inventory_restore.py")) {
    if (-not (Test-Path $path)) {
        throw "Missing required project file: $path"
    }
}
Write-Ok "Project files are present"

if (-not $SkipPipInstall) {
    Write-Step "Installing Python packages"
    $pipArgs = $pythonArgsPrefix + @("-X", "utf8", "-m", "pip", "install", "-r", $RequirementsFile)
    Invoke-Checked -Command $pythonCommand.Source -Arguments $pipArgs -WorkingDirectory $ProjectRoot
    Write-Ok "Python packages installed"
}
else {
    Write-Note "Python package installation skipped"
}

Write-Step "Verifying Python packages"
$verifyArgs = $pythonArgsPrefix + @("-X", "utf8", "-B", "-c", "import sys, python_calamine, openpyxl; assert sys.version_info >= (3, 10); print('python packages OK')")
Invoke-Checked -Command $pythonCommand.Source -Arguments $verifyArgs -WorkingDirectory $ProjectRoot
Write-Ok "Python packages can be imported"

if (-not $SkipCloudflareSetup) {
    Write-Step "Installing Cloudflare average cost updater"
    Require-Command -Name "node" | Out-Null
    $npmCommand = Get-Command "npm.cmd" -ErrorAction SilentlyContinue
    if (-not $npmCommand) {
        $npmCommand = Require-Command -Name "npm"
    }
    Invoke-Checked -Command "node" -Arguments @("-e", "const [major,minor]=process.versions.node.split('.').map(Number); if (major < 22 || (major === 22 && minor < 18)) throw Error('Use Node.js 22.18+ or 24 LTS')")
    Invoke-Checked -Command $npmCommand.Source -Arguments @("ci", "--include=dev", "--no-audit", "--no-fund") -WorkingDirectory $AverageCostWorkerDir
    $wrangler = Join-Path $AverageCostWorkerDir "node_modules\.bin\wrangler.cmd"
    if (-not (Test-Path -LiteralPath $wrangler)) {
        throw "Cloudflare updater was not installed: $wrangler"
    }
    Write-Ok "Cloudflare update tool installed"

    Invoke-Checked -Command $npmCommand.Source -Arguments @("test") -WorkingDirectory $AverageCostWorkerDir
    Invoke-Checked -Command $npmCommand.Source -Arguments @("run","check") -WorkingDirectory $AverageCostWorkerDir
}
else {
    Write-Note "Cloudflare average cost updater setup skipped"
}

if (-not $NoSourceCheck) {
    Write-Step "Checking ERP Excel source folder"
    if ([string]::IsNullOrWhiteSpace($Source)) {
        $Source = & $pythonCommand.Source @pythonArgsPrefix -X utf8 -B $sourceTool --initialize
        if ($LASTEXITCODE) { throw "Could not determine the ERP source folder." }
    }
    if (-not (Test-Path -LiteralPath $Source -PathType Container)) {
        throw "ERP source folder not found: $Source"
    }

    $excelFiles = @(Get-ChildItem -LiteralPath $Source -Filter "*.xlsx" -File | Where-Object { -not $_.Name.StartsWith("~$") })
    if ($excelFiles.Count -eq 0) {
        Write-Note "Source folder exists, but no .xlsx files were found yet. Export ERP report before uploading."
    }
    else {
        $latest = $excelFiles | Sort-Object LastWriteTime -Descending | Select-Object -First 1
        Write-Ok "ERP source folder is available"
        Write-Note "Latest Excel: $($latest.Name)"
        $restoreArgs = $pythonArgsPrefix + @("-X","utf8","-B","$PSScriptRoot\verify_inventory_restore.py","--source",$Source)
        Invoke-Checked -Command $pythonCommand.Source -Arguments $restoreArgs
    }
    $Source = & $pythonCommand.Source @pythonArgsPrefix -X utf8 -B $sourceTool --save $Source
    if ($LASTEXITCODE) { throw "Could not save the ERP source folder." }
}
else {
    Write-Note "ERP source folder check skipped"
}

if (-not $SkipShortcut) {
    Write-Step "Creating desktop and Start Menu shortcuts"
    Invoke-Checked -Command "powershell" -Arguments @("-NoProfile", "-ExecutionPolicy", "Bypass", "-File", $ShortcutScript) -WorkingDirectory $ProjectRoot
    Write-Ok "Shortcuts created"
}
else {
    Write-Note "Shortcut creation skipped"
}

if (-not $SkipCloudflareSetup -and -not $SkipRemoteCheck) {
    Write-Step "Verifying Cloudflare without changing any data"
    & node --experimental-strip-types "$AverageCostWorkerDir\sync-cost.mjs" --check
    if ($LASTEXITCODE -ne 0) {
        Write-Note "Sign in using: & '$wrangler' login"
        throw "Cloudflare verification incomplete. Check the account, worker version and KV access, then retry."
    }
}
Write-Step "Done"
if ($SkipRemoteCheck -or $SkipCloudflareSetup -or $NoSourceCheck -or $excelFiles.Count -eq 0) {
    Write-Note "Partial setup only. Run full setup before relying on this computer for uploads."
} else {
    Write-Ok "Restore checks passed. No data was published. Actual write permissions require an authorized upload."
}
if (-not $NoSourceCheck) { Write-Note "Export the ERP Excel report to: $Source" }
Write-Note "Then run: $Updater"
Write-Note "If Git push fails, sign in or configure GitHub SSH/HTTPS credentials for this repo."
Write-Note "If average cost stays unchanged, confirm this computer is signed in to Cloudflare."
