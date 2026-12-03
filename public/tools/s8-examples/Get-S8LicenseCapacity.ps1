# Adapted from Eilaf Barmare, Microsoft 365 PnP Community, MIT.
# Source: https://github.com/pnp/script-samples/blob/94e4bdf8a70da2c8ab1fff8c37f086c67a8ddbc7/scripts/graph-get-licenses-by-sku-email-if-low/README.md
# Changes: S8 delegated authentication, every SKU, JSON evidence; no secrets or email writes.
# See LICENSE-PNP.txt alongside this script.
#requires -Version 7.2
[CmdletBinding()]
param(
    [string]$TenantId,
    [string]$ClientId,
    [switch]$DeviceCode,
    [Parameter(Mandatory)][string]$OutputPath
)
$requiredScopes = @('LicenseAssignment.Read.All')

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
Import-Module S8.M365 -MinimumVersion 1.1.1 -ErrorAction Stop
$connection = @{ Scopes = $requiredScopes; DeviceCode = $DeviceCode }
if ($TenantId) { $connection.TenantId = $TenantId }
if ($ClientId) { $connection.ClientId = $ClientId }
$null = Connect-S8Graph @connection
if (Test-Path -LiteralPath $OutputPath) { throw 'Output already exists. Choose a new evidence path; existing evidence was preserved.' }
$skus = @(Get-S8GraphCollection -Uri 'https://graph.microsoft.com/v1.0/subscribedSkus')
$rows = @($skus | ForEach-Object {
    [pscustomobject]@{
        SkuId = $_.skuId
        SkuPartNumber = $_.skuPartNumber
        CapabilityStatus = $_.capabilityStatus
        Enabled = $_.prepaidUnits.enabled
        Warning = $_.prepaidUnits.warning
        Suspended = $_.prepaidUnits.suspended
        Consumed = $_.consumedUnits
        Available = if ($null -eq $_.prepaidUnits.enabled -or $null -eq $_.consumedUnits) { $null } else { [long]$_.prepaidUnits.enabled - [long]$_.consumedUnits }
    }
})
$json = ConvertTo-Json -InputObject $rows -Depth 5
$bytes = [Text.Encoding]::UTF8.GetBytes($json)
$stream = [IO.File]::Open($OutputPath, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
try { $stream.Write($bytes, 0, $bytes.Length) } finally { $stream.Dispose() }
Write-Host "Saved $($rows.Count) observed SKU rows. Capacity is not a billing or Copilot-readiness verdict."
