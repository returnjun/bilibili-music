param(
    [string]$Port = $(if ($env:MUSIC_PLAYER_PORT) { $env:MUSIC_PLAYER_PORT } else { '18765' }),
    [switch]$WebOnly
)

$ErrorActionPreference = 'Stop'

function Invoke-StartupStep {
    param([string]$Command, [string[]]$Arguments, [string]$FailureMessage)

    & $Command @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "$FailureMessage (exit code $LASTEXITCODE)."
    }
}

function Test-PlayerService {
    param([int]$PortNumber)
    try {
        $page = Invoke-WebRequest -Uri "http://127.0.0.1:$PortNumber/" -UseBasicParsing -MaximumRedirection 0 -TimeoutSec 2
        return $page.StatusCode -eq 200 -and $page.Content.Contains('name="music-player" content="official-embed"')
    } catch {
        return $false
    }
}

function Open-PlayerWindow {
    param([int]$PortNumber)
    Write-Host 'Opening the dedicated Edge player. The first launch uses a new, separate library.'
    Invoke-StartupStep 'node.exe' @('frontend/desktop/player-window.mjs', "$PortNumber") 'Cannot open the player. Check that Edge is installed and the player window is not already open'
}

Push-Location -LiteralPath $PSScriptRoot
$buildLock = $null
$runtimeJar = $null
$service = $null
try {
    $portNumber = 0
    if (-not [int]::TryParse($Port, [ref]$portNumber) -or $portNumber -lt 1 -or $portNumber -gt 65535) {
        throw 'Specify a port between 1 and 65535, for example: .\start.cmd -Port 18766'
    }

    $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $portNumber)
    $listener.ExclusiveAddressUse = $true
    try {
        $listener.Start()
    } catch {
        if (-not $WebOnly -and (Test-PlayerService $portNumber)) {
            Open-PlayerWindow $portNumber
            return
        }
        throw "Cannot bind 127.0.0.1:$portNumber. Close the previous player or choose a free port with .\start.cmd -Port 18766."
    } finally {
        $listener.Stop()
    }

    $java = $null
    $javac = $null
    if ($env:JAVA_HOME) {
        $java = Join-Path $env:JAVA_HOME 'bin\java.exe'
        $javac = Join-Path $env:JAVA_HOME 'bin\javac.exe'
    }
    if (-not $java -or -not (Test-Path -LiteralPath $java -PathType Leaf) -or
        -not (Test-Path -LiteralPath $javac -PathType Leaf)) {
        $javac = Get-Command javac.exe -CommandType Application -ErrorAction SilentlyContinue |
            Select-Object -First 1 -ExpandProperty Source
        if (-not $javac) {
            throw 'JDK 17 or newer is required. Set JAVA_HOME to a JDK directory or add its bin directory to PATH.'
        }
        $jdkBin = Split-Path -Parent $javac
        $java = Join-Path $jdkBin 'java.exe'
        if (-not (Test-Path -LiteralPath $java -PathType Leaf)) {
            throw 'java.exe and javac.exe must come from the same JDK. Check JAVA_HOME and PATH.'
        }
        $env:JAVA_HOME = $null
        $env:Path = "$jdkBin;$env:Path"
    }
    $jdkVersion = & $javac -version
    if ($LASTEXITCODE -ne 0 -or "$jdkVersion" -notmatch '^javac (\d+)' -or [int]$Matches[1] -lt 17) {
        throw 'JDK 17 or newer is required. Check JAVA_HOME and PATH.'
    }

    $node = Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue |
        Select-Object -First 1 -ExpandProperty Source
    $npm = Get-Command npm.cmd -CommandType Application -ErrorAction SilentlyContinue |
        Select-Object -First 1 -ExpandProperty Source
    if (-not $node -or -not $npm) {
        throw 'Install Node.js 20.19+ or 22.12+ with npm and add it to PATH.'
    }
    $nodeVersion = & $node --version
    if ($LASTEXITCODE -ne 0 -or "$nodeVersion" -notmatch '^v(\d+)\.(\d+)') {
        throw 'Unable to read the Node.js version. Check PATH.'
    }
    $nodeMajor = [int]$Matches[1]
    $nodeMinor = [int]$Matches[2]
    if (-not (($nodeMajor -eq 20 -and $nodeMinor -ge 19) -or
        ($nodeMajor -eq 22 -and $nodeMinor -ge 12) -or $nodeMajor -gt 22)) {
        throw "Installed Node.js is $nodeVersion. Vite requires Node.js 20.19+ or 22.12+."
    }

    $appTarget = Join-Path $PSScriptRoot 'music-player-app\target'
    [IO.Directory]::CreateDirectory($appTarget) | Out-Null
    $lockPath = Join-Path $appTarget '.startup-build.lock'
    try {
        $buildLock = [IO.File]::Open($lockPath, [IO.FileMode]::OpenOrCreate, [IO.FileAccess]::ReadWrite, [IO.FileShare]::None)
    } catch [IO.IOException] {
        throw 'Cannot acquire the application build lock. If another launcher is building, wait for it and try again.'
    }

    $installedLock = Get-Item -LiteralPath 'frontend\node_modules\.package-lock.json' -ErrorAction SilentlyContinue
    $projectLock = Get-Item -LiteralPath 'frontend\package-lock.json'
    $manifest = Get-Item -LiteralPath 'frontend\package.json'
    if (-not $installedLock -or $installedLock.LastWriteTimeUtc -lt $projectLock.LastWriteTimeUtc -or
        $installedLock.LastWriteTimeUtc -lt $manifest.LastWriteTimeUtc -or
        -not (Test-Path -LiteralPath 'frontend\node_modules\playwright-core\package.json' -PathType Leaf) -or
        -not (Test-Path -LiteralPath 'frontend\node_modules\.bin\vite.cmd' -PathType Leaf) -or
        -not (Test-Path -LiteralPath 'frontend\node_modules\.bin\tsc.cmd' -PathType Leaf)) {
        Write-Host 'Installing frontend dependencies...'
        Invoke-StartupStep $npm @(
            '--prefix', 'frontend', 'ci', '--include=dev', '--no-audit', '--no-fund', '--prefer-offline'
        ) 'Frontend dependency installation failed. Check the npm output and network access'
    }

    Write-Host 'Building the frontend...'
    Invoke-StartupStep $npm @('--prefix', 'frontend', 'run', 'build') 'Frontend build failed'

    Write-Host 'Packaging the application with Maven Wrapper...'
    Invoke-StartupStep '.\mvnw.cmd' @('--settings', '.mvn/settings.xml', '--batch-mode', '--no-transfer-progress',
        '-pl', 'music-player-app', '-am', '-DskipTests', 'package') 'Application packaging failed'

    $jar = Join-Path $appTarget 'music-player-app.jar'
    if (-not (Test-Path -LiteralPath $jar -PathType Leaf)) {
        throw "Application JAR was not created: $jar"
    }
    $runtimeJar = Join-Path ([IO.Path]::GetTempPath()) ('music-player-' + [Guid]::NewGuid().ToString('N') + '.jar')
    [IO.File]::Copy($jar, $runtimeJar)
    $buildLock.Dispose()
    $buildLock = $null

    Write-Host "Starting Music Player on http://127.0.0.1:$portNumber/ (Ctrl+C to stop)"
    if ($WebOnly) {
        Invoke-StartupStep $java @('-jar', $runtimeJar, "--server.port=$portNumber") 'Music Player stopped with an error'
    } else {
        $service = Start-Process -FilePath $java -ArgumentList @('-jar', ('"' + $runtimeJar + '"'), "--server.port=$portNumber") `
            -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $appTarget "player-$portNumber.log") `
            -RedirectStandardError (Join-Path $appTarget "player-$portNumber.err")
        $deadline = [DateTime]::UtcNow.AddSeconds(45)
        while (-not (Test-PlayerService $portNumber)) {
            if ($service.HasExited -or [DateTime]::UtcNow -gt $deadline) {
                throw "Music Player failed to start. See $appTarget\player-$portNumber.log"
            }
            Start-Sleep -Milliseconds 300
        }
        Open-PlayerWindow $portNumber
    }
} catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    exit 1
} finally {
    if ($service -and -not $service.HasExited) {
        $service.Kill()
        $service.WaitForExit()
    }
    if ($buildLock) { $buildLock.Dispose() }
    if ($runtimeJar) {
        try {
            [IO.File]::Delete($runtimeJar)
        } catch [IO.IOException] {
            [Console]::Error.WriteLine("Could not remove the temporary runtime file: $runtimeJar")
        }
    }
    Pop-Location
}
