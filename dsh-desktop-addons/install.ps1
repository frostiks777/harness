#requires -Version 5.1
<#
.SYNOPSIS
    Ставит UI-плагины DSH (рейка чатов, Git-панель, расход сессии) в профили DSH.

.DESCRIPTION
    Копирует плагины dsh-chat-rail, dsh-git-panel и dsh-session-cost в
    <DshHome>\local-plugins, подключает их в профилях desktop и web (по умолчанию —
    во все найденные), ставит зависимости встроенным pnpm из DSH runtime и копирует
    настройки профилей и home-патч. Все заменяемые файлы сохраняются рядом с
    суффиксом .bak-<дата-время>.

.PARAMETER DshHome
    Каталог DSH. По умолчанию %USERPROFILE%\.dsh.

.PARAMETER PluginsDir
    Куда копировать плагины. По умолчанию <DshHome>\local-plugins.

.PARAMETER Profiles
    Профили, куда подключать плагины: desktop, web. По умолчанию — все найденные.

.PARAMETER SkipProfileFiles
    Не трогать cordis.patch.yml профилей и home-файлы.

.PARAMETER KeepHomeAgents
    Не перезаписывать ~/.dsh/AGENTS.md.
#>
[CmdletBinding()]
param(
    [string]$DshHome = (Join-Path $env:USERPROFILE '.dsh'),
    [string]$PluginsDir,
    [string[]]$Profiles,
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
$pluginNames = @('dsh-session-cost', 'dsh-git-panel', 'dsh-chat-rail')
$supportedProfiles = @('desktop', 'web')

if ([string]::IsNullOrWhiteSpace($PluginsDir)) {
    $PluginsDir = Join-Path $DshHome 'local-plugins'
}

if (-not (Test-Path -LiteralPath $sourcePlugins)) {
    throw "Не найдена папка plugins рядом со скриптом: $sourcePlugins"
}

# Профили: явный список из -Profiles или все найденные среди поддерживаемых.
$resolvedProfiles = @()

function Get-ProfileDir {
    param([string]$Profile)
    return (Join-Path (Join-Path $DshHome 'profiles') $Profile)
}

function Resolve-Profiles {
    $found = @()
    if ($null -ne $Profiles -and $Profiles.Count -gt 0) {
        foreach ($raw in $Profiles) {
            foreach ($profile in ([string]$raw -split '[, ]+')) {
                $profile = $profile.Trim()
                if ([string]::IsNullOrWhiteSpace($profile)) { continue }
                if ($supportedProfiles -notcontains $profile) {
                    throw "Неизвестный профиль «$profile»; поддерживаются: $($supportedProfiles -join ', ')."
                }
                $packagePath = Join-Path (Get-ProfileDir $profile) 'package.json'
                if (-not (Test-Path -LiteralPath $packagePath)) {
                    throw "Не найден профиль $profile`: $packagePath. Запустите DSH ($profile) хотя бы раз и повторите."
                }
                $found += $profile
            }
        }
    } else {
        foreach ($profile in $supportedProfiles) {
            $packagePath = Join-Path (Get-ProfileDir $profile) 'package.json'
            if (Test-Path -LiteralPath $packagePath) { $found += $profile }
        }
        if ($found.Count -eq 0) {
            throw "Не найден ни один профиль DSH (desktop/web) в $(Join-Path $DshHome 'profiles'). Запустите DSH Desktop или 'dsh web' хотя бы раз и повторите."
        }
    }
    return $found
}

$resolvedProfiles = @(Resolve-Profiles)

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

foreach ($profile in $resolvedProfiles) {
    $profileDir = Get-ProfileDir $profile
    $profilePackage = Join-Path $profileDir 'package.json'

    Write-Step "Подключаю плагины в профиле $profile"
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
}

if (-not $SkipProfileFiles) {
    Write-Step 'Копирую настройки профилей и home-патч'
    foreach ($profile in $resolvedProfiles) {
        $profileDir = Get-ProfileDir $profile
        $sourcePatch = Join-Path (Join-Path $repoRoot 'profile') $profile
        $sourcePatch = Join-Path $sourcePatch 'cordis.patch.yml'
        if (Test-Path -LiteralPath $sourcePatch) {
            $targetPatch = Join-Path $profileDir 'cordis.patch.yml'
            Backup-File -Path $targetPatch
            Copy-Item -LiteralPath $sourcePatch -Destination $targetPatch -Force
            Write-Host "    profile/$profile/cordis.patch.yml"
        } else {
            Write-Warning "В репозитории нет profile/$profile/cordis.patch.yml — патч профиля $profile не меняю."
        }
    }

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

Write-Step 'Ставлю зависимости профилей (встроенный pnpm)'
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
    foreach ($profile in $resolvedProfiles) {
        $profileDir = Get-ProfileDir $profile
        & $nodeExe $pnpmMjs install --dir $profileDir
        if ($LASTEXITCODE -ne 0) {
            throw "pnpm install для профиля $profile завершился с кодом $LASTEXITCODE."
        }
    }
} else {
    Write-Warning 'pnpm из DSH runtime не найден. Перезапустите DSH — он доустановит зависимости профилей сам. Если плагины не появились, выполните pnpm install вручную в:'
    foreach ($profile in $resolvedProfiles) {
        Write-Warning "    $(Get-ProfileDir $profile)"
    }
}

Write-Step 'Проверка'
$missing = @()
foreach ($profile in $resolvedProfiles) {
    $profileDir = Get-ProfileDir $profile
    foreach ($name in $pluginNames) {
        $link = Join-Path $profileDir "node_modules\@local\$name"
        if (Test-Path -LiteralPath $link) {
            Write-Host "    [$profile] @local/$name на месте"
        } else {
            $missing += "[$profile] $name"
        }
    }
}
if ($missing.Count -gt 0) {
    Write-Warning ("Не созданы ссылки: " + ($missing -join ', '))
}

Write-Host ''
if ($missing.Count -eq 0) {
    Write-Host ("Готово. Профили: " + ($resolvedProfiles -join ', ')) -ForegroundColor Green
    Write-Host 'DSH Desktop — перезапустите приложение; dsh web — обновите страницу в браузере.'
    Write-Host 'Ожидаемо: рейка чатов у свёрнутого левого меню, карточка Git справа,'
    Write-Host 'оценка расходов под композером.'
} else {
    Write-Warning 'Установка завершена с предупреждениями: перезапустите DSH и проверьте ссылки.'
    exit 1
}
