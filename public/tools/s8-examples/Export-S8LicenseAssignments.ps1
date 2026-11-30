#requires -Version 7.2
[CmdletBinding()]
param(
    [string]$TenantId,
    [string]$ClientId,
    [switch]$DeviceCode,
    [Parameter(Mandatory)][string]$OutputPath
)
$requiredScopes = @('User.Read.All')

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
Import-Module S8.M365 -MinimumVersion 1.1.0 -ErrorAction Stop
$connection = @{ Scopes = $requiredScopes; DeviceCode = $DeviceCode }
if ($TenantId) { $connection.TenantId = $TenantId }
if ($ClientId) { $connection.ClientId = $ClientId }
$null = Connect-S8Graph @connection
if (Test-Path -LiteralPath $OutputPath) { throw 'Output already exists. Choose a new evidence path; existing evidence was preserved.' }
$users = @(Get-S8GraphCollection -Uri 'https://graph.microsoft.com/v1.0/users?$select=userPrincipalName,assignedLicenses')
$rows = [Collections.Generic.List[object]]::new()
foreach ($user in $users) {
    $upn = [string]$user.userPrincipalName
    $parts = $upn.ToLowerInvariant().Split('@')
    $valid = $parts.Count -eq 2 -and $upn.Length -le 254 -and $parts[0].Length -le 64
    $valid = $valid -and $parts[0] -cmatch "^[a-z0-9'!#^~_-]+(?:\.[a-z0-9'!#^~_-]+)*$"
    if ($valid) {
        $valid = $parts[1].Contains('.')
        foreach ($label in $parts[1].Split('.')) { $valid = $valid -and $label -cmatch '^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$' }
    }
    if (-not $valid -or $upn -match "^[=+@'-]" -or $upn -match '[^\x21-\x7e]') {
        throw 'An identity cannot be safely exported for this tool. No output was written.'
    }
    if (-not $user.PSObject.Properties['assignedLicenses']) { throw 'Missing assignment evidence; no output was written.' }
    foreach ($license in @($user.assignedLicenses)) {
        $sku = [string]$license.skuId
        if ($sku -notmatch '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$') { throw 'Invalid SKU evidence; no output was written.' }
        $rows.Add([pscustomobject]@{ UserPrincipalName = $upn; SkuId = $sku })
        if ($rows.Count -gt 5000) { throw 'The reconcile tool accepts at most 5000 assignment rows; narrow the authorized inventory first.' }
    }
}
$csv = if ($rows.Count) { ($rows | ConvertTo-Csv -NoTypeInformation) -join "`r`n" } else { '"UserPrincipalName","SkuId"' }
if ([Text.Encoding]::UTF8.GetByteCount($csv) -gt 1048576) { throw 'The reconcile tool accepts at most 1 MiB; no output was written.' }
$bytes = [Text.Encoding]::UTF8.GetBytes($csv)
$stream = [IO.File]::Open($OutputPath, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
try { $stream.Write($bytes, 0, $bytes.Length) } finally { $stream.Dispose() }
Write-Host "Saved $($rows.Count) assignment pairs. A zero-row inventory is explicit but cannot be compared by the current reconcile page."
