#requires -Version 5.1
<#
.SYNOPSIS
    Переносит доработки интерфейса DSH Desktop на текущую машину.

.DESCRIPTION
    Копирует плагины dsh-chat-rail, dsh-git-panel и dsh-session-cost в
    ~/.dsh/local-plugins, подключает их в профиле desktop, ставит зависимости
    встроенным pnpm из DSH runtime и копирует настройки профиля и home-патч.
    Все заменяемые файлы сохраняются рядом с суффиксом .bak-<дата-время>.

.PARAMETER DshHome
    Каталог DSH. По умолчанию %USERPROFILE%\.dsh.

.PARAMETER PluginsDir
    Куда копировать плагины. По умолчанию <DshHome>\local-plugins.

.PARAMETER SkipProfileFiles
    Не трогать cordis.patch.yml профиля и home-файлы.

.PARAMETER KeepHomeAgents
    Не перезаписывать ~/.dsh/AGENTS.md.
#>
[CmdletBinding()]
param(
    [string]$DshHome = (Join-Path $env:USERPROFILE '.dsh'),
    [string]$PluginsDir,
    [switch]$SkipProfileFiles,
    [switch]$KeepHomeAgents
)

$ErrorActionPreference = 'Stop'

function Write-Step {
    param([string]$Text)
    Write-Host ''
    Write-Host "==> $Text" -ForegroundColor Cyan
}

function Backup-File {
    param([string]$Path)
    if (Test-Path -LiteralPath $Path) {
        $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
        $backup = "$Path.bak-$stamp"
        Copy-Item -LiteralPath $Path -Destination $backup -Force
        Write-Host "    бэкап: $backup"
    }
}

$repoRoot = $PSScriptRoot
$sourcePlugins = Join-Path $repoRoot 'plugins'
$profileDir = Join-Path $DshHome 'profiles\desktop'
$profilePackage = Join-Path $profileDir 'package.json'

if ([string]::IsNullOrWhiteSpace($PluginsDir)) {
    $PluginsDir = Join-Path $DshHome 'local-plugins'
}

if (-not (Test-Path -LiteralPath $sourcePlugins)) {
    throw "Не найдена папка plugins рядом со скриптом: $sourcePlugins"
}
if (-not (Test-Path -LiteralPath $profilePackage)) {
    throw "Не найден профиль desktop: $profileDir. Запустите DSH Desktop хотя бы раз и повторите."
}

$pluginNames = @('dsh-session-cost', 'dsh-git-panel', 'dsh-chat-rail')

Write-Step "Копирую плагины в $PluginsDir"
New-Item -ItemType Directory -Force -Path $PluginsDir | Out-Null
foreach ($name in $pluginNames) {
    $src = Join-Path $sourcePlugins $name
    $dst = Join-Path $PluginsDir $name
    if (-not (Test-Path -LiteralPath $src)) {
        throw "Нет исходного плагина: $src"
    }
    if (Test-Path -LiteralPath $dst) {
        $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
        $old = "$dst.old-$stamp"
        Move-Item -LiteralPath $dst -Destination $old -Force
        Write-Host "    прежняя версия $name -> $old"
    }
    Copy-Item -LiteralPath $src -Destination $dst -Recurse -Force
    Write-Host "    $name"
}

Write-Step 'Подключаю плагины в профиле desktop'
Backup-File -Path $profilePackage
$pkg = Get-Content -LiteralPath $profilePackage -Raw -Encoding UTF8 | ConvertFrom-Json

if ($null -eq $pkg.PSObject.Properties['dependencies']) {
    $pkg | Add-Member -MemberType NoteProperty -Name dependencies -Value ([pscustomobject]@{})
}
foreach ($name in $pluginNames) {
    $id = "@local/$name"
    $spec = 'link:' + ((Join-Path $PluginsDir $name) -replace '\\', '/')
    $pkg.dependencies | Add-Member -MemberType NoteProperty -Name $id -Value $spec -Force
    Write-Host "    зависимость $id"
}

if ($null -eq $pkg.PSObject.Properties['dsh']) {
    $pkg | Add-Member -MemberType NoteProperty -Name dsh -Value ([pscustomobject]@{})
}
if ($null -eq $pkg.dsh.PSObject.Properties['profile']) {
    $pkg.dsh | Add-Member -MemberType NoteProperty -Name profile -Value ([pscustomobject]@{})
}
if ($null -eq $pkg.dsh.profile.PSObject.Properties['bundles']) {
    $pkg.dsh.profile | Add-Member -MemberType NoteProperty -Name bundles -Value @()
}
$bundles = @($pkg.dsh.profile.bundles)
foreach ($name in $pluginNames) {
    $id = "@local/$name"
    if ($bundles -notcontains $id) {
        $bundles = $bundles + $id
        Write-Host "    bundle $id"
    }
}
$pkg.dsh.profile.bundles = $bundles

$json = $pkg | ConvertTo-Json -Depth 20
$utf8 = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($profilePackage, $json + "`r`n", $utf8)

if (-not $SkipProfileFiles) {
    Write-Step 'Копирую настройки профиля и home-патч'
    $profilePatch = Join-Path $profileDir 'cordis.patch.yml'
    Backup-File -Path $profilePatch
    Copy-Item -LiteralPath (Join-Path $repoRoot 'profile\desktop\cordis.patch.yml') -Destination $profilePatch -Force
    Write-Host '    profile/desktop/cordis.patch.yml'

    $homePatch = Join-Path $DshHome 'cordis.patch.yml'
    Backup-File -Path $homePatch
    Copy-Item -LiteralPath (Join-Path $repoRoot 'home\cordis.patch.yml') -Destination $homePatch -Force
    Write-Host '    ~/.dsh/cordis.patch.yml'

    if (-not $KeepHomeAgents) {
        $homeAgents = Join-Path $DshHome 'AGENTS.md'
        Backup-File -Path $homeAgents
        Copy-Item -LiteralPath (Join-Path $repoRoot 'home\AGENTS.md') -Destination $homeAgents -Force
        Write-Host '    ~/.dsh/AGENTS.md'
    }
}

Write-Step 'Ставлю зависимости профиля (встроенный pnpm)'
$nodeExe = $null
$pnpmMjs = $null
$runtimeRoot = Join-Path $DshHome 'dsh-runtimes'
if (Test-Path -LiteralPath $runtimeRoot) {
    $pnpmFile = Get-ChildItem -Path $runtimeRoot -Recurse -Filter 'pnpm.mjs' -File -ErrorAction SilentlyContinue |
        Select-Object -First 1
    if ($null -ne $pnpmFile) {
        $pnpmMjs = $pnpmFile.FullName
        $depsDir = Split-Path (Split-Path (Split-Path $pnpmMjs -Parent) -Parent) -Parent
        $candidateNode = Join-Path $depsDir 'node\bin\node.exe'
        if (Test-Path -LiteralPath $candidateNode) {
            $nodeExe = $candidateNode
        }
    }
}
if ($null -eq $nodeExe) {
    $nodeCommand = Get-Command node -ErrorAction SilentlyContinue
    if ($null -ne $nodeCommand) {
        $nodeExe = $nodeCommand.Source
    }
}

if ($null -ne $nodeExe -and $null -ne $pnpmMjs) {
    & $nodeExe $pnpmMjs install --dir $profileDir
    if ($LASTEXITCODE -ne 0) {
        throw "pnpm install завершился с кодом $LASTEXITCODE."
    }
} else {
    Write-Warning 'pnpm из DSH runtime не найден. Перезапустите DSH Desktop — он доустановит зависимости профиля сам. Если плагины не появились, выполните pnpm install вручную в:'
    Write-Warning "    $profileDir"
}

Write-Step 'Проверка'
$missing = @()
foreach ($name in $pluginNames) {
    $link = Join-Path $profileDir "node_modules\@local\$name"
    if (-not (Test-Path -LiteralPath $link)) {
        $missing += $name
    }
}
if ($missing.Count -eq 0) {
    Write-Host '    @local/* на месте' -ForegroundColor Green
} else {
    Write-Warning ("Не созданы ссылки: " + ($missing -join ', '))
}

Write-Host ''
Write-Host 'Готово. Перезапустите DSH Desktop.' -ForegroundColor Green
Write-Host 'Ожидаемо: рейка чатов у свёрнутого левого меню, карточка Git справа,'
Write-Host 'оценка расходов под композером.'
