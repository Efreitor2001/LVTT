param([switch]$Production)
$ErrorActionPreference = 'Stop'
$lvtProject = Join-Path $PSScriptRoot 'lucifer-virtual-table'
$lvtNode = Get-Command node -ErrorAction SilentlyContinue
if (-not $lvtNode) {
    throw 'Node.js is missing. Install Node.js 24 and run npm ci in lucifer-virtual-table.'
}
if (-not (Test-Path -LiteralPath (Join-Path $lvtProject 'node_modules\next\package.json'))) {
    throw 'Dependencies are missing. Run npm ci in lucifer-virtual-table first.'
}
$lvtArguments = @((Join-Path $lvtProject 'scripts\run-local.mjs'))
if ($Production) { $lvtArguments += '--production' }
& $lvtNode.Source @lvtArguments
exit $LASTEXITCODE
