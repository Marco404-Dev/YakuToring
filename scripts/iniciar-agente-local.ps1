param([switch]$Instalar, [string]$Modelo = 'qwen3.5:4b')
$ErrorActionPreference = 'Stop'
if ($Modelo -notmatch '^[a-zA-Z0-9._/-]+:[a-zA-Z0-9._-]+$' -or $Modelo -match 'cloud') { throw 'Indica una etiqueta de modelo local explícita, sin cloud.' }
$taskRoot = Split-Path -Parent $PSScriptRoot
$taskLocal = Join-Path $taskRoot '.local'
$taskRuntime = Join-Path $taskLocal 'ollama-runtime'
$taskExecutable = Join-Path $taskRuntime 'ollama.exe'
New-Item -ItemType Directory -Path $taskLocal -Force | Out-Null
$existingOllama = Get-Command ollama -ErrorAction SilentlyContinue
if ($existingOllama) { $taskExecutable = $existingOllama.Source }
if (!(Test-Path -LiteralPath $taskExecutable)) {
  if (!$Instalar) { throw 'Falta Ollama. Ejecuta este script con -Instalar para descargar el runtime oficial y el modelo local.' }
  # Runtime fijado para reproducibilidad. No ejecuta scripts remotos ni cambia el PATH.
  $taskRelease = 'https://github.com/ollama/ollama/releases/download/v0.40.19'
  $taskZip = Join-Path $taskLocal 'ollama-windows-amd64.zip'
  $taskChecksums = (Invoke-WebRequest "$taskRelease/sha256sum.txt").Content
  if ($taskChecksums -is [byte[]]) { $taskChecksums = [System.Text.Encoding]::UTF8.GetString($taskChecksums) }
  $taskChecksumLine = ($taskChecksums -split "`n" | Where-Object { $_ -match '\s+(\./)?\*?ollama-windows-amd64\.zip\s*$' })
  if (@($taskChecksumLine).Count -ne 1) { throw 'No se encontró un hash oficial único para el runtime.' }
  $taskExpectedHash = ($taskChecksumLine.Trim() -split '\s+')[0]
  if (!(Test-Path -LiteralPath $taskZip)) {
    & curl.exe --fail --location --retry 3 --output $taskZip "$taskRelease/ollama-windows-amd64.zip"
    if ($LASTEXITCODE -ne 0) { throw 'Falló la descarga de Ollama.' }
  }
  if ((Get-FileHash -LiteralPath $taskZip -Algorithm SHA256).Hash -ne $taskExpectedHash) { throw 'Hash de Ollama incorrecto. No se ejecuta el archivo.' }
  New-Item -ItemType Directory -Path $taskRuntime -Force | Out-Null
  Expand-Archive -LiteralPath $taskZip -DestinationPath $taskRuntime -Force
}
$env:OLLAMA_HOST = '127.0.0.1:11434'
$env:OLLAMA_NO_CLOUD = '1'
$env:OLLAMA_MODELS = Join-Path $taskLocal 'ollama-models'
$env:OLLAMA_CONTEXT_LENGTH = '8192'
$env:OLLAMA_NUM_PARALLEL = '1'
try { $null = Invoke-RestMethod 'http://127.0.0.1:11434/api/version' -TimeoutSec 2 }
catch {
  $taskServer = Start-Process -FilePath $taskExecutable -ArgumentList 'serve' -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $taskLocal 'ollama.stdout.log') -RedirectStandardError (Join-Path $taskLocal 'ollama.stderr.log')
  $taskServer.Id | Set-Content (Join-Path $taskLocal 'ollama.pid')
  $taskReady = $false
  for ($taskAttempt = 0; $taskAttempt -lt 30; $taskAttempt++) {
    Start-Sleep -Seconds 1
    try { $null = Invoke-RestMethod 'http://127.0.0.1:11434/api/version' -TimeoutSec 1; $taskReady = $true; break } catch {}
  }
  if (!$taskReady) { throw 'Ollama no inició. Revisa .local/ollama.stderr.log.' }
}
if ($Instalar) {
  & $taskExecutable pull $Modelo
  if ($LASTEXITCODE -ne 0) { throw 'No se pudo descargar el modelo.' }
}
$taskModels = Invoke-RestMethod 'http://127.0.0.1:11434/api/tags'
$taskSelected = $taskModels.models | Where-Object name -EQ $Modelo
if (!$taskSelected) { throw "Falta $Modelo. Repite con -Instalar." }
$taskSelected | Select-Object name,digest,size | ConvertTo-Json | Set-Content (Join-Path $taskLocal 'modelo-agente-instalado.json')
Write-Output "Agente local preparado en 127.0.0.1:11434 con $Modelo. Inicia YakuToring por separado."
