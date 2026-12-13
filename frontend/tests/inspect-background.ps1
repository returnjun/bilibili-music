# A window launched by the Java service is invisible to Playwright's page events.
param([Parameter(Mandatory)][ValidateRange(1,65535)][int]$Port)
$ErrorActionPreference = 'Stop'
$parent = @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object {
    $_.CommandLine -match ('[\\/]desktop[\\/]compact-player\.mjs"?\s+' + $Port + '\s*$')
})
if ($parent.Count -ne 1) { throw "Expected one player on port $Port, found $($parent.Count)." }
$edge = @(Get-CimInstance Win32_Process -Filter "Name='msedge.exe' AND ParentProcessId=$($parent[0].ProcessId)")
if ($edge.Count -ne 1) { throw "Expected one Edge process for the player, found $($edge.Count)." }
$browser = $edge[0]
[pscustomobject]@{
    pid = $browser.ProcessId
    headless = $browser.CommandLine -match '\s--headless(\s|=|$)'
    forcedMute = $browser.CommandLine -match '\s--mute-audio(\s|$)'
    hasWindow = (Get-Process -Id $browser.ProcessId).MainWindowHandle -ne 0
} | ConvertTo-Json -Compress
