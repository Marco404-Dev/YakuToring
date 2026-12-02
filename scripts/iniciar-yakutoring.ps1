param(
  [ValidatePattern('^COM[1-9][0-9]*$')]
  [string]$Port = 'COM16'
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$pidFile = Join-Path $root '.local/heltec-live.pid'
$tokenFile = Join-Path $root '.local/heltec-cloud-token'
$node = (Get-Command node.exe).Source

if (Test-Path -LiteralPath $pidFile) {
  $agentId = (Get-Content -Raw -LiteralPath $pidFile).Trim()
  if ($agentId -match '^\d+$') {
    $running = Get-CimInstance Win32_Process -Filter "ProcessId=$agentId"
    if ($running.Name -eq 'node.exe' -and $running.CommandLine -match 'heltec-agent\.js') {
      Write-Host 'El agente ya está abierto. Revisa la ventana del agente o abre YakuToring.'
      Start-Process 'https://yakutoring.vercel.app/'
      return
    }
  }
}

if (!(Test-Path -LiteralPath $tokenFile)) {
  throw 'Falta .local/heltec-cloud-token. Configura el token de esta estación antes de iniciar el agente.'
}
$token = (Get-Content -Raw -LiteralPath $tokenFile).Trim()
if ($token.Length -lt 32) { throw 'El token de la estación no es válido.' }
if (!(Test-Path -LiteralPath (Join-Path $root 'node_modules/serialport'))) {
  throw 'Faltan las dependencias del agente. Ejecuta npm.cmd ci en la carpeta del proyecto.'
}

$env:YAKUTORING_INGEST_TOKEN = $token
$env:YAKUTORING_AGENT_URL = 'https://yakutoring-api.onrender.com'
try {
  $process = Start-Process -FilePath $node -ArgumentList @('scripts/heltec-agent.js', $Port) -WorkingDirectory $root -NoNewWindow -PassThru
  Set-Content -LiteralPath $pidFile -Value $process.Id
} finally {
  Remove-Item Env:YAKUTORING_INGEST_TOKEN -ErrorAction SilentlyContinue
  Remove-Variable token -ErrorAction SilentlyContinue
}
Start-Process 'https://yakutoring.vercel.app/'
Write-Host 'Deja esta ventana abierta mientras uses el Receiver. Ctrl+C detiene el agente.'
$process.WaitForExit()
exit $process.ExitCode
