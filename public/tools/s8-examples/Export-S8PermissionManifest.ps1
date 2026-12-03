#requires -Version 7.2
[CmdletBinding()]
param(
    [string]$TenantId,
    [string]$ClientId,
    [switch]$DeviceCode,
    [Parameter(Mandatory)][string]$OutputPath,
    [Parameter(Mandatory)][ValidatePattern('^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$')][string]$AppId
)
$requiredScopes = @('Application.Read.All')

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
Import-Module S8.M365 -MinimumVersion 1.1.1 -ErrorAction Stop
$connection = @{ Scopes = $requiredScopes; DeviceCode = $DeviceCode }
if ($TenantId) { $connection.TenantId = $TenantId }
if ($ClientId) { $connection.ClientId = $ClientId }
$null = Connect-S8Graph @connection
if (Test-Path -LiteralPath $OutputPath) { throw 'Output already exists. Choose a new evidence path; existing evidence was preserved.' }
$uri = "https://graph.microsoft.com/v1.0/applications?`$filter=appId%20eq%20'$AppId'&`$select=appId,requiredResourceAccess"
$apps = @(Get-S8GraphCollection -Uri $uri)
if ($apps.Count -ne 1 -or $apps[0].appId -ne $AppId) { throw 'Expected exactly the requested application; no output was written.' }
$app = $apps[0]
if (-not $app.PSObject.Properties['requiredResourceAccess'] -or $null -eq $app.requiredResourceAccess) { throw 'Missing permission configuration is not an empty manifest.' }
$guidPattern = '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
$resources = @($app.requiredResourceAccess | ForEach-Object {
    if (-not $_.PSObject.Properties['resourceAppId'] -or $_.resourceAppId -isnot [string] -or $_.resourceAppId -notmatch $guidPattern) { throw 'Invalid resource ID; no output was written.' }
    if (-not $_.PSObject.Properties['resourceAccess'] -or $_.resourceAccess -isnot [Collections.IList]) { throw 'Missing or malformed permission entries; no output was written.' }
    [pscustomobject]@{
        resourceAppId = $_.resourceAppId
        resourceAccess = @($_.resourceAccess | ForEach-Object {
            if (-not $_.PSObject.Properties['id'] -or $_.id -isnot [string] -or $_.id -notmatch $guidPattern -or -not $_.PSObject.Properties['type'] -or $_.type -cnotin @('Scope','Role')) { throw 'Invalid permission ID or type; no output was written.' }
            [pscustomobject]@{ id = $_.id; type = $_.type }
        })
    }
})
if ($resources.Count -gt 200 -or @($resources | ForEach-Object { $_.resourceAccess }).Count -gt 2000) { throw 'Manifest exceeds the permission-review tool limits.' }
$manifest = [pscustomobject]@{ appId = $app.appId; requiredResourceAccess = $resources }
$json = ConvertTo-Json -InputObject $manifest -Depth 12
if ([Text.Encoding]::UTF8.GetByteCount($json) -gt 1048576) { throw 'Manifest exceeds the permission-review tool byte limit.' }
$bytes = [Text.Encoding]::UTF8.GetBytes($json)
$stream = [IO.File]::Open($OutputPath, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
try { $stream.Write($bytes, 0, $bytes.Length) } finally { $stream.Dispose() }
Write-Host 'Saved configured permissions only. This does not show consent or effective access.'
