param([Parameter(Mandatory)][ValidatePattern('^[a-z0-9][a-z0-9-]{0,48}$')][string]$Name)

$ErrorActionPreference = "Stop"
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot "..")).Path
if ((& git -C $root branch --show-current) -ne "main" -or $LASTEXITCODE) {
    throw "Start a development copy from the main checkout."
}
$dir = Join-Path $root ".deploy\dev-$Name"
if (Test-Path -LiteralPath $dir) { throw "This copy already exists. Inspect it or choose a new name." }
& git -C $root check-ignore -q -- ".deploy/dev-$Name/"
if ($LASTEXITCODE) { throw "The development folder must be ignored in production." }
& git -C $root worktree add -b "dev/$Name" $dir main
if ($LASTEXITCODE) { throw "Cannot create the development copy. Choose an unused branch name." }
Write-Host "Development only: $dir"
