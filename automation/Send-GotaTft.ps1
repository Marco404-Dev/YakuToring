param(
    [Parameter(Mandatory)]
    [ValidatePattern('^COM[1-9][0-9]*$')]
    [string] $Port,
    [ValidateSet(57600, 115200)]
    [int] $Baud = 115200,
    [switch] $Probe,
    [switch] $Verify,
    [string] $TftPath = (Join-Path $PSScriptRoot '../nextion/Gota.tft')
)

$ErrorActionPreference = 'Stop'
$serial = [System.IO.Ports.SerialPort]::new($Port, 115200)
$serial.ReadTimeout = 1000
$serial.WriteTimeout = 5000
$serial.ReadBufferSize = 8192

function Send-NextionCommand([string] $Command) {
    $bytes = [Text.Encoding]::ASCII.GetBytes($Command)
    if ($bytes.Length) {
        $serial.Write($bytes, 0, $bytes.Length)
    }
    $end = [byte[]] @(255, 255, 255)
    $serial.Write($end, 0, $end.Length)
}

function Wait-NextionAck([string] $Stage) {
    $timer = [Diagnostics.Stopwatch]::StartNew()
    while ($timer.Elapsed.TotalSeconds -lt 20) {
        try {
            if ($serial.ReadByte() -eq 5) {
                return
            }
        } catch [TimeoutException] {
            continue
        }
    }
    throw "La Nextion no confirmó $Stage."
}

function Read-NextionNumber([string] $Expression) {
    $serial.DiscardInBuffer()
    Send-NextionCommand "get $Expression"
    $timer = [Diagnostics.Stopwatch]::StartNew()
    while ($timer.Elapsed.TotalSeconds -lt 2) {
        try {
            if ($serial.ReadByte() -ne 0x71) {
                continue
            }
            $payload = [byte[]]::new(4)
            for ($index = 0; $index -lt $payload.Length; $index++) {
                $payload[$index] = [byte] $serial.ReadByte()
            }
            if ($serial.ReadByte() -eq 255 -and $serial.ReadByte() -eq 255 -and $serial.ReadByte() -eq 255) {
                return [BitConverter]::ToInt32($payload, 0)
            }
        } catch [TimeoutException] {
            continue
        }
    }
    throw [TimeoutException]::new("No hubo respuesta numérica a get $Expression.")
}

try {
    $serial.Open()
    Start-Sleep -Milliseconds 350
    if ($Verify) {
        try {
            $state = Read-NextionNumber 'sys1'
        } catch [TimeoutException] {
            # The display can return to 9600 after updating. Reset the bridge
            # through the CH343 so UART1 also returns to its startup speed.
            $serial.RtsEnable = $true
            Start-Sleep -Milliseconds 100
            $serial.RtsEnable = $false
            Start-Sleep -Milliseconds 1000
            $state = Read-NextionNumber 'sys1'
        }
        $picture = Read-NextionNumber 'p0.pic'
        $manifest = Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot '../nextion/pictures.json') |
            ConvertFrom-Json
        if ($state -ne 1 -or $picture -notin $manifest.states[1].frames.picture_id) {
            throw "Estado o fotograma inesperado después de la carga: estado $state, imagen $picture."
        }
        Write-Output "Gota verificada en la pantalla física: estado IDLE, imagen $picture."
        return
    }
    Send-NextionCommand ''
    Send-NextionCommand 'sleep=0'
    Start-Sleep -Milliseconds 200
    $serial.DiscardInBuffer()
    Send-NextionCommand 'connect'
    $timer = [Diagnostics.Stopwatch]::StartNew()
    $reply = [Text.StringBuilder]::new()
    while ($timer.Elapsed.TotalSeconds -lt 3) {
        try {
            $byte = $serial.ReadByte()
            if ($byte -eq 255 -and $reply.ToString().Contains('comok')) {
                break
            }
            if ($byte -ge 32 -and $byte -le 126) {
                [void] $reply.Append([char] $byte)
            }
        } catch [TimeoutException] {
            continue
        }
    }
    if ($reply.ToString() -notmatch 'comok.*NX4827P043[-_]011(?:R)?(?:,|\s|$)') {
        throw "La respuesta no identificó el modelo esperado en ${Port}. Respuesta: $reply"
    }
    Write-Output "Nextion NX4827P043_011 identificada en $Port."
    if ($Probe) {
        return
    }

    $file = [IO.File]::OpenRead((Resolve-Path -LiteralPath $TftPath).Path)
    try {
        $serial.DiscardInBuffer()
        Send-NextionCommand "whmi-wri $($file.Length),$Baud,0"
        Wait-NextionAck 'el inicio de la transferencia'
        $buffer = [byte[]]::new(4096)
        $reportedPercent = -1
        while (($count = $file.Read($buffer, 0, $buffer.Length)) -gt 0) {
            # The bridge buffers one complete block. The next block is sent
            # only after the display confirms this one.
            $serial.Write($buffer, 0, $count)
            Wait-NextionAck "el bloque que termina en $($file.Position) bytes"
            $percent = [Math]::Floor($file.Position * 100 / $file.Length)
            if ($percent -ge ($reportedPercent + 10) -or $percent -eq 100) {
                Write-Output "Confirmado por Nextion: $percent % ($($file.Position)/$($file.Length) bytes)."
                $reportedPercent = $percent
            }
        }
    } finally {
        $file.Dispose()
    }

    $serial.ReadTimeout = 500
    $timer = [Diagnostics.Stopwatch]::StartNew()
    $ready = $false
    $position = 0
    $startup = [byte[]] @(0x88, 255, 255, 255)
    while ($timer.Elapsed.TotalSeconds -lt 25 -and !$ready) {
        try {
            $byte = $serial.ReadByte()
            if ($byte -eq $startup[$position]) {
                $position++
            } elseif ($byte -eq $startup[0]) {
                $position = 1
            } else {
                $position = 0
            }
            $ready = $position -eq $startup.Length
        } catch [TimeoutException] {
            continue
        }
    }
    if ($ready) {
        Write-Output 'Nextion confirmó el arranque después de la carga.'
    } else {
        Write-Output 'Todos los bloques fueron confirmados. Falta verificar el arranque del panel.'
    }
} finally {
    $serial.Dispose()
}
