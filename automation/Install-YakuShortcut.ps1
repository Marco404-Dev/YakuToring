param([switch] $Startup, [switch] $Integrated)
$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
$launcher = Join-Path $project '.venv/Scripts/pythonw.exe'
$script = Join-Path $project $(if ($Integrated) { 'python/yakutoring_start.py' } else { 'python/yaku_desktop.py' })
$icon = Join-Path $project 'assets/Yaku.ico'
foreach ($path in $launcher, $script, $icon) {
    if (!(Test-Path -LiteralPath $path -PathType Leaf)) { throw "Falta $path" }
}
$destination = if ($Startup) {
    [Environment]::GetFolderPath('Startup')
} else {
    [Environment]::GetFolderPath('DesktopDirectory')
}
$path = Join-Path $destination $(if ($Integrated) { 'YakuToring.lnk' } else { 'Yaku.lnk' })
$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($path)
$shortcut.TargetPath = $launcher
$shortcut.Arguments = '-B "' + $script + '"'
$shortcut.WorkingDirectory = $project
$shortcut.IconLocation = "$icon,0"
$shortcut.Description = 'Yaku - Asistente inteligente de monitoreo ambiental de YakuToring'
$shortcut.Save()
$verified = $shell.CreateShortcut($path)
if ($verified.TargetPath -ne $launcher -or $verified.WorkingDirectory -ne $project) {
    throw 'El acceso directo no se pudo verificar.'
}
Write-Output $path
