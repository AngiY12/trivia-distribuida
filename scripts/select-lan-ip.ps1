param(
  [switch]$List
)

$ErrorActionPreference = 'Stop'

$virtualPattern = 'vEthernet|Hyper-V|WSL|Docker|VMware|VirtualBox|VBox|Virtual Adapter|Wi-Fi Direct|Loopback|Pseudo|ISATAP|Teredo|VPN|Tailscale|ZeroTier|Hamachi|OpenVPN|WireGuard|TAP-Windows|Npcap|Bluetooth|Network Bridge|Default Switch|Local Area Connection\*'
$virtualDescriptionPattern = 'VirtualBox|VMware|Hyper-V|WSL|Docker|VBox|Virtual Adapter|Wi-Fi Direct|Loopback|Pseudo|ISATAP|Teredo|VPN|Tailscale|ZeroTier|Hamachi|OpenVPN|WireGuard|TAP-Windows|Npcap|Bluetooth|WAN Miniport|Kernel Debug|Network Bridge|Default Switch'

$candidates = @(
  Get-NetIPAddress -AddressFamily IPv4 -ErrorAction Stop |
    Where-Object {
      $adapter = Get-NetAdapter -InterfaceIndex $_.InterfaceIndex -ErrorAction SilentlyContinue
      $_.IPAddress -and
      $_.IPAddress -ne '0.0.0.0' -and
      $_.IPAddress -notlike '127.*' -and
      $_.IPAddress -notlike '169.254.*' -and
      $_.AddressState -eq 'Preferred' -and
      $_.InterfaceAlias -notmatch $virtualPattern -and
      $adapter -and
      $adapter.Status -eq 'Up' -and
      $adapter.InterfaceDescription -notmatch $virtualDescriptionPattern
    } |
    ForEach-Object {
      $score = 0
      if ($_.InterfaceAlias -match 'Wi-?Fi|Wireless|WLAN|WiFi') {
        $score += 8
      } elseif ($_.InterfaceAlias -match 'Ethernet|LAN') {
        $score += 6
      }

      if ($_.IPAddress -like '192.168.*') {
        $score += 4
      } elseif ($_.IPAddress -like '10.*') {
        $score += 3
      } elseif ($_.IPAddress -match '^172\.(1[6-9]|2\d|3[01])\.') {
        $score += 2
      }

      if ($_.IPAddress -match '^192\.168\.(56|99)\.') {
        $score -= 10
      }

      [pscustomobject]@{
        Address = $_.IPAddress
        Interface = $_.InterfaceAlias
        Score = $score
      }
    }
)

$hosts = @(
  $candidates |
    Group-Object Address |
    ForEach-Object {
      $_.Group | Sort-Object -Property Score -Descending | Select-Object -First 1
    } |
    Sort-Object -Property @{ Expression = 'Score'; Descending = $true },
      @{ Expression = 'Address'; Descending = $false }
)

if ($List) {
  foreach ($hostEntry in $hosts) {
    Write-Output $hostEntry.Address
  }
  exit 0
}

if ($hosts.Count -eq 0) {
  Write-Output 'JOIN_HOST=localhost'
  Write-Output 'JOIN_HOSTS=localhost'
  exit 0
}

$selected = $hosts[0]

if ($hosts.Count -gt 1) {
  [Console]::Error.WriteLine('')
  [Console]::Error.WriteLine('IPs LAN detectadas para el QR:')
  for ($index = 0; $index -lt $hosts.Count; $index += 1) {
    [Console]::Error.WriteLine(
      ('  [{0}] {1}  ({2})' -f ($index + 1), $hosts[$index].Address, $hosts[$index].Interface)
    )
  }

  while ($true) {
    [Console]::Error.Write(
      ('Selecciona la IP para el QR [1-{0}] (Enter = 1): ' -f $hosts.Count)
    )
    $choice = [Console]::ReadLine()
    if ([string]::IsNullOrWhiteSpace($choice)) {
      $selected = $hosts[0]
      break
    }

    $number = 0
    if ([int]::TryParse($choice.Trim(), [ref]$number) -and $number -ge 1 -and $number -le $hosts.Count) {
      $selected = $hosts[$number - 1]
      break
    }

    [Console]::Error.WriteLine('Opcion invalida; intenta de nuevo.')
  }
}

$allHosts = ($hosts | ForEach-Object { $_.Address }) -join ','
Write-Output ('JOIN_HOST={0}' -f $selected.Address)
Write-Output ('JOIN_HOSTS={0}' -f $allHosts)
