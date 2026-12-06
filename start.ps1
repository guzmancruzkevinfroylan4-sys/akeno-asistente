$ErrorActionPreference = 'Stop'
$server = Join-Path $PSScriptRoot 'server.ps1'
if (-not (Test-Path -LiteralPath $server -PathType Leaf)) {
    throw "No se encontro el servidor de Akeno: $server"
}
& $server
