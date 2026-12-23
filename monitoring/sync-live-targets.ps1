param([switch]$Watch)

$ErrorActionPreference = "Stop"

function Get-Records($url) {
    $response = Invoke-RestMethod $url -TimeoutSec 10

    foreach ($entry in $response) {
        foreach ($record in $entry) {
            $record
        }
    }
}

function New-Target($device, $address) {
    [ordered]@{
        targets = @($address)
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

function Write-TargetFile($name, $targets) {
    $folder = Join-Path $PSScriptRoot "prometheus/live-targets"

    New-Item -ItemType Directory -Force -Path $folder | Out-Null

    $file = Join-Path $folder $name
    $json = ConvertTo-Json -InputObject @($targets) -Depth 6

    if ((Test-Path $file) -and
        ([IO.File]::ReadAllText($file) -eq $json)) {
        return
    }

    $tempFile = "$file.$PID.tmp"
    $backup = "$file.$PID.bak"

    [IO.File]::WriteAllText(
        $tempFile,
        $json,
        (New-Object System.Text.UTF8Encoding($false))
    )

    if (Test-Path $file) {
        [IO.File]::Replace($tempFile, $file, $backup)
        Remove-Item $backup -ErrorAction SilentlyContinue
    } else {
        [IO.File]::Move($tempFile, $file)
    }
}

function Sync-LiveTargets {
    $devices = @(Get-Records "http://localhost:3003/api/devices")
    $performance = @(Get-Records "http://localhost:3003/api/performance/targets")

    $ping = @(
        foreach ($device in $devices) {
            if (-not $device.name -or -not $device.ip_address) {
                throw "Invalid device inventory response"
            }

            if ($device.name -in @("Phase17-Lab", "Test17-Lab")) {
                continue
            }

            $address = [string]$device.ip_address

            if ($address -eq "127.0.0.1") {
                $config = $performance |
                    Where-Object { $_.id -eq $device.id } |
                    Select-Object -First 1

                if ($config.target_address) {
                    $address = $config.target_address
                } elseif ($device.collector_id -eq "nocserver") {
                    $address = "192.168.56.101"
                } else {
                    continue
                }
            }

            New-Target $device $address
        }
    )

    $definitions = @(
        @{ file = "snmp-devices.yml"; flag = "snmp_enabled"; port = "snmp_port" },
        @{ file = "netdata.yml"; flag = "netdata_enabled"; port = "netdata_port" },
        @{ file = "servers.yml"; flag = "node_enabled"; port = "node_port" }
    )

    $files = @{
        "ping.yml" = $ping
        "snmp-devices.yml" = @()
        "netdata.yml" = @()
        "servers.yml" = @()
    }

    $seen = @{}

    foreach ($device in $performance) {
        if ($device.name -in @("Phase17-Lab", "Test17-Lab")) {
            continue
        }

        $address = if ($device.target_address) {
            [string]$device.target_address
        } else {
            [string]$device.ip_address
        }

        foreach ($definition in $definitions) {
            if (-not $device.PSObject.Properties[$definition.flag].Value) {
                continue
            }

            $parsed = $null

            if (-not [Net.IPAddress]::TryParse($address, [ref]$parsed) -or
                $parsed.AddressFamily -ne [Net.Sockets.AddressFamily]::InterNetwork -or
                $address.StartsWith("127.") -or $address -eq "0.0.0.0") {
                throw "Invalid performance address for $($device.name)"
            }

            $port = [int]$device.PSObject.Properties[$definition.port].Value

            if ($port -lt 1 -or $port -gt 65535) {
                throw "Invalid performance port for $($device.name)"
            }

            $target = "${address}:${port}"
            $unique = "$($definition.file)|$target"

            if ($seen.ContainsKey($unique)) {
                Write-Warning "Duplicate target skipped: $target"
                continue
            }

            $seen[$unique] = $true

            $files[$definition.file] += New-Target $device $target
        }
    }

    foreach ($name in $files.Keys) {
        Write-TargetFile $name $files[$name]
    }

    Write-Host "$(Get-Date -Format HH:mm:ss) - Synced ping=$($ping.Count), SNMP=$($files['snmp-devices.yml'].Count), Netdata=$($files['netdata.yml'].Count), Node=$($files['servers.yml'].Count)" -ForegroundColor Green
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
