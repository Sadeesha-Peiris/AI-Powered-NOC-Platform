param([switch]$Watch)

$ErrorActionPreference = "Stop"

function Sync-LiveTargets {
    $response = Invoke-RestMethod "http://localhost:3003/api/devices" -TimeoutSec 5

    $devices = @(
        foreach ($entry in $response) {
            foreach ($device in $entry) {
                $device
            }
        }
    )

    $targets = @(
        foreach ($device in $devices) {
            if (-not $device.name -or -not $device.ip_address) {
                throw "Invalid inventory response"
            }

            if ($device.name -in @("Phase17-Lab", "Test17-Lab")) {
                continue
            }

            $targetIp = [string]$device.ip_address

            if ($targetIp -eq "127.0.0.1") {
                if ($device.collector_id -eq "nocserver") {
                    $targetIp = "192.168.56.101"
                } else {
                    continue
                }
            }

            [ordered]@{
                targets = @($targetIp)
                labels = [ordered]@{
                    device = [string]$device.name
                    device_id = [string]$device.id
                    collector_id = [string]$device.collector_id
                    kind = ([string]$device.device_type).ToLowerInvariant()
                    ip = [string]$device.ip_address
                    environment = "live"
                    site = "Lab"
                }
            }
        }
    )

    $folder = Join-Path $PSScriptRoot "prometheus/live-targets"
    $file = Join-Path $folder "ping.yml"
    $json = ConvertTo-Json -InputObject $targets -Depth 6

    New-Item -ItemType Directory -Force -Path $folder | Out-Null

    foreach ($name in @("snmp-devices.yml", "servers.yml")) {
        $targetFile = Join-Path $folder $name

        if (-not (Test-Path $targetFile)) {
            [IO.File]::WriteAllText(
                $targetFile,
                "[]",
                (New-Object System.Text.UTF8Encoding($false))
            )
        }
    }

    $netdata = Join-Path $folder "netdata.yml"

    if (-not (Test-Path $netdata)) {
        Copy-Item (Join-Path $PSScriptRoot "prometheus/targets/netdata.yml") $netdata
    }

    if ((Test-Path $file) -and
        ([IO.File]::ReadAllText($file) -eq $json)) {
        return
    }

    $tempFile = "$file.tmp"

    [IO.File]::WriteAllText(
        $tempFile,
        $json,
        (New-Object System.Text.UTF8Encoding($false))
    )

    if (Test-Path $file) {
        [IO.File]::Replace($tempFile, $file, "$file.bak")
        Remove-Item "$file.bak" -ErrorAction SilentlyContinue
    } else {
        [IO.File]::Move($tempFile, $file)
    }

    Write-Host "$(Get-Date -Format HH:mm:ss) - Synced $($targets.Count) live targets" -ForegroundColor Green
}

if ($Watch) {
    Write-Host "Automatic target synchronization: every 30 seconds"

    while ($true) {
        try {
            Sync-LiveTargets
        } catch {
            Write-Warning $_.Exception.Message
        }

        Start-Sleep -Seconds 30
    }
} else {
    Sync-LiveTargets
}