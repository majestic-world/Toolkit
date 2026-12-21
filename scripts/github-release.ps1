#Requires -Version 7.4
# Publishes one Windows installer to GitHub Releases as the new Latest release.
# Adapted from the phoenix-pipeline-deploy skill to the AppUpdater contract (src/Utilities/AppUpdater.cs):
# - Feed: releases/latest, so drafts and pre-releases never reach installed apps.
# - Tag: the numeric APP_VERSION itself (3.14), compared as System.Version with missing parts = 0.
# - Asset: the first .exe of the release; the client checks its size and GitHub sha256 digest.
param(
    [Parameter(Mandatory)][string]$AppName,
    [Parameter(Mandatory)][string]$Repository,
    [Parameter(Mandatory)][string]$Version,
    # Installer produced by the build.
    [Parameter(Mandatory)][string]$Asset,
    # Published asset name; the build output is copied under this name before upload.
    [Parameter(Mandatory)][string]$AssetName,
    [Parameter(Mandatory)][string[]]$Build,
    [string]$Branch = 'main',
    [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$total = [Diagnostics.Stopwatch]::StartNew()
$step = 0
$count = $DryRun ? 2 : 8
$interactive = $Host.UI.SupportsVirtualTerminal -and ![Console]::IsOutputRedirected -and
    !$env:CI -and !$env:NO_COLOR -and $env:TERM -ne 'dumb' -and [Console]::WindowWidth -ge 56
if ($interactive) {
    $gold = $PSStyle.Foreground.FromRgb(0xf8cc7a)
    $muted = $PSStyle.Foreground.FromRgb(0x9399ac)
    $green = $PSStyle.Foreground.FromRgb(0x72d6ad)
    $red = $PSStyle.Foreground.FromRgb(0xff807d)
    $bold = $PSStyle.Bold
    $reset = $PSStyle.Reset
    $spinner = [PowerShell]::Create().AddScript({
        param($color, $reset)
        while ($true) {
            foreach ($frame in '⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏'.ToCharArray()) {
                [Console]::Write("`r  $color$frame$reset")
                Start-Sleep -Milliseconds 85
            }
        }
    }).AddArgument($gold).AddArgument($reset)
}

function Invoke-Step([string]$Label, [scriptblock]$Action) {
    $script:step++
    $timer = [Diagnostics.Stopwatch]::StartNew()
    $ok = $false
    $line = "$muted$step/$count$reset  $Label"
    if ($interactive) {
        [Console]::Write("  ${gold}⠋$reset  $line")
        $null = $spinner.BeginInvoke()
    } else {
        [Console]::Write("  $line")
    }
    try {
        & $Action
        $ok = $true
    } finally {
        if ($interactive) { $spinner.Stop() }
        $elapsed = if ($timer.ElapsedMilliseconds -lt 1000) {
            "$($timer.ElapsedMilliseconds) ms"
        } else {
            '{0:N1} s' -f $timer.Elapsed.TotalSeconds
        }
        if ($interactive) {
            $mark = $ok ? "${green}✓" : "${red}×"
            $padding = ' ' * [Math]::Max(2, 32 - $Label.Length)
            [Console]::WriteLine("`r  $mark$reset  $line$padding$muted$elapsed$reset")
        } else {
            $result = $ok ? 'OK' : 'FALHA'
            [Console]::WriteLine(" - $result ($elapsed)")
        }
    }
}

function Invoke-Tool([string]$Program, [string[]]$Arguments) {
    # Preserve native diagnostics without mixing progress output into JSON or the spinner.
    $PSNativeCommandUseErrorActionPreference = $false
    $lines = & $Program @Arguments 2>&1
    if ($LASTEXITCODE -ne 0) {
        throw "$Program saiu com código ${LASTEXITCODE}:`n$($lines -join "`n")"
    }
    $lines | Where-Object { $_ -is [string] }
}

# Same rule as AppUpdater.ParseVersion: "3.8", "v3.8.1" -> System.Version with missing parts = 0.
function ConvertTo-AppVersion([string]$Text) {
    $parsed = $null
    if (!$Text -or ![version]::TryParse(($Text.Trim() -replace '^[vV]+', ''), [ref]$parsed)) { return $null }
    [version]::new($parsed.Major, $parsed.Minor, [Math]::Max($parsed.Build, 0), [Math]::Max($parsed.Revision, 0))
}

function Assert-ReleaseCommit {
    if ((git branch --show-current) -cne $Branch -or (git rev-parse HEAD) -cne $commit) {
        throw "Publique a partir da $Branch, sem trocar de commit durante o build."
    }
    if (git status --porcelain --untracked-files=all) {
        throw 'Há alterações locais. Faça commit antes de publicar ou use make deploy-preview.'
    }
}

function Assert-Remote {
    $remote = Invoke-Tool git @('ls-remote', '--refs', 'origin', "refs/heads/$Branch", $ref)
    if ($remote -cnotcontains "$commit`trefs/heads/$Branch") {
        throw "A $Branch local difere de origin/$Branch. Sincronize os commits antes de publicar."
    }
    if ((git tag --list $Tag) -or ($remote -match "`trefs/tags/")) {
        throw "A tag $Tag já existe. Use uma nova versão."
    }
    # A renamed origin can still redirect to the official repository. Never publish to a fork.
    $origin = git remote get-url origin
    if ($origin -notmatch '^(?:https://github\.com/|git@github\.com:|ssh://git@github\.com/)([\w.-]+/[\w.-]+?)(?:\.git)?/?$') {
        throw 'O remoto origin precisa apontar para um repositório do github.com.'
    }
    $info = Invoke-Tool gh @('repo', 'view', "github.com/$($Matches[1])", '--json', 'nameWithOwner,latestRelease,viewerPermission') | ConvertFrom-Json
    if ($info.nameWithOwner -cne $Repository -or $info.viewerPermission -notin 'WRITE','MAINTAIN','ADMIN') {
        throw "Confira o destino de origin e a permissão de escrita em $Repository."
    }
    # Installed apps only update when the tag is above their version; an equal or lower tag would be ignored.
    $latest = $info.latestRelease.tagName
    if ($latest) {
        $latestVersion = ConvertTo-AppVersion $latest
        if (!$latestVersion) { throw "A tag da release Latest ($latest) não é uma versão numérica." }
        if ($appVersion -le $latestVersion) { throw "A versão $Version precisa superar a release Latest $latest." }
    }
}

function Get-VerifiedRelease([bool]$Draft) {
    # Read Latest itself for the published release, not just a release that happens to share the tag.
    $query = @('release', 'view', '--repo', "github.com/$Repository", '--json',
        'tagName,targetCommitish,isDraft,isPrerelease,assets,url,databaseId')
    if ($Draft) { $query += $Tag }
    $release = Invoke-Tool gh $query | ConvertFrom-Json
    if ($release.tagName -cne $Tag -or $release.targetCommitish -cne $commit -or
        $release.isDraft -ne $Draft -or $release.isPrerelease) {
        throw "A release $Tag não corresponde ao commit ou ao canal Latest."
    }
    # AppUpdater installs the first .exe asset, so the installer must be the only one.
    $installers = @($release.assets | Where-Object { $_.name.EndsWith('.exe', [StringComparison]::OrdinalIgnoreCase) })
    if ($installers.Count -ne 1 -or $installers[0].name -cne $AssetName -or $installers[0].state -cne 'uploaded' -or
        $installers[0].size -ne $file.Length -or $installers[0].digest -cne $digest) {
        throw "O anexo $AssetName no GitHub não corresponde ao instalador local. Confira também a versão do gh."
    }
    # GitHub can use a temporary untagged URL until the draft is published.
    if (!$Draft -and $installers[0].url -cne $download) {
        throw "A URL do anexo publicado difere de $download."
    }
    $release
}

$originalEncoding = [Console]::OutputEncoding
try {
    [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
    $commit = git rev-parse HEAD
    $Tag = $Version
    $appVersion = ConvertTo-AppVersion $Version
    if ($Version -cnotmatch '^[0-9]+(\.[0-9]+){1,3}$' -or !$appVersion) {
        throw "A versão $Version precisa ser numérica, como 3.14 ou 3.14.1."
    }
    if ($AssetName -cnotmatch '^[A-Za-z0-9_-][A-Za-z0-9._-]*\.exe$') {
        throw 'Use um nome de anexo .exe que o GitHub preserve na URL.'
    }
    $download = "https://github.com/$Repository/releases/download/$Tag/$AssetName"
    $ref = "refs/tags/$Tag"
    # Staging under build/ keeps the git-ignored build output untouched and the tree clean.
    $staged = Join-Path 'build/release' $Tag $AssetName
    $create = @('release', 'create', $Tag, $staged, '--repo', "github.com/$Repository",
        '--target', $commit, '--title', $Tag, '--generate-notes', '--draft')
    $mode = $DryRun ? 'Prévia' : 'Deploy'
    Write-Host "`n  ${gold}╭─  ─╮  ${bold}$AppName$reset  ${muted}/  $mode · Latest$reset"
    Write-Host "  $gold  ✦     $reset$Repository"
    Write-Host "  ${gold}╰─  ─╯  $Tag  ${muted}·  $($commit.Substring(0, 7))$reset`n"

    if (!$DryRun) {
        Invoke-Step 'Verificar acesso e destino' {
            Assert-ReleaseCommit
            Invoke-Tool gh @('auth', 'status', '--hostname', 'github.com', '--active') | Out-Null
            Assert-Remote
        }
    }
    Invoke-Step 'Compilar e gerar instalador' {
        Invoke-Tool $Build[0] ($Build | Select-Object -Skip 1) | Out-Null
    }
    $file = Invoke-Step 'Conferir versão do instalador' {
        $installer = Get-Item -LiteralPath $Asset
        if (!$installer.Length -or $installer.VersionInfo.ProductVersion?.Trim() -cne $Version) {
            throw "O instalador $Asset não está na versão $Version."
        }
        New-Item -ItemType Directory -Force -Path (Split-Path -Parent $staged) | Out-Null
        Copy-Item -LiteralPath $Asset -Destination $staged -Force
        Get-Item -LiteralPath $staged
    }
    $digest = 'sha256:' + (Get-FileHash -LiteralPath $staged -Algorithm SHA256).Hash.ToLowerInvariant()
    $size = '{0:N2} MiB' -f ($file.Length / 1MB)
    Write-Host "       $muted$staged  ·  $size`n       $digest$reset"

    if ($DryRun) {
        $arguments = foreach ($arg in $create) { if ($arg -match '\s') { "`"$arg`"" } else { $arg } }
        Write-Host "`n  ${muted}gh $($arguments -join ' ')`n  $download$reset"
        $summary = 'Prévia concluída. Nada foi publicado.'
    } else {
        Invoke-Step "Conferir $Branch e tag" {
            Assert-ReleaseCommit
            Assert-Remote
        }
        $url = Invoke-Step 'Enviar rascunho ao GitHub' { Invoke-Tool gh $create }
        Write-Host "       $gold$url$reset"
        $draft = Invoke-Step 'Verificar anexo no GitHub' {
            $result = Get-VerifiedRelease $true
            if ($result.url -cne $url) { throw 'O rascunho encontrado não é o que acabou de ser criado.' }
            $result
        }
        Invoke-Step 'Publicar e verificar Latest' {
            # Uploads can outlast another release. Recheck before making this draft visible.
            Assert-Remote
            Invoke-Tool gh @('api', '--hostname', 'github.com', '--method', 'PATCH',
                "repos/$Repository/releases/$($draft.databaseId)", '-F', 'draft=false', '-f', 'make_latest=true', '--silent') | Out-Null
            Get-VerifiedRelease $false | Out-Null
        }
        Write-Host "       $gold$download$reset"
        Invoke-Step 'Sincronizar tag local' {
            Invoke-Tool git @('fetch', '--no-tags', 'origin', "${ref}:${ref}") | Out-Null
            if ((git rev-parse "${ref}^{commit}") -cne $commit) {
                throw "A tag $Tag não aponta para o commit publicado."
            }
        }
        $summary = "Release $Tag publicada."
    }
    $duration = '{0:N1} s' -f $total.Elapsed.TotalSeconds
    Write-Host "`n  $green$bold$summary$reset  $muted$duration$reset`n"
} catch {
    [Console]::Error.WriteLine("`n  ${red}Falha:$reset $($_.Exception.Message)")
    exit 1
} finally {
    if ($interactive) { $spinner.Dispose() }
    [Console]::OutputEncoding = $originalEncoding
}
exit 0
