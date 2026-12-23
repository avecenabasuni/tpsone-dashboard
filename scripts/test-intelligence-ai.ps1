# Run from PowerShell. No RADAR instance, .env file or database required.
[CmdletBinding(DefaultParameterSetName = 'Mock')]
param(
    [Parameter(ParameterSetName = 'Live', Mandatory)][string]$BaseUrl,
    [Parameter(ParameterSetName = 'Qwen', Mandatory)][switch]$QwenTokenPlan,
    [Parameter(ParameterSetName = 'Qwen')]
    [Parameter(ParameterSetName = 'Live', Mandatory)][string]$Model = 'qwen3.8-flash',
    [switch]$DryRun,
    [ValidateRange(0, 6)][int]$Group = 6
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$live = $PSCmdlet.ParameterSetName -eq 'Live' -or $QwenTokenPlan
if ($QwenTokenPlan) {
    $BaseUrl = 'https://token-plan.maas.qwencloudapi.com/compatible-mode/v1'
}
if ($live) {
    $uri = [uri]$BaseUrl
    if (!$uri.IsAbsoluteUri -or $uri.Scheme -ne 'https' -or $uri.UserInfo -or $uri.Query -or $uri.Fragment -or $uri.AbsolutePath -match '/chat/completions/?$') {
        throw 'Masukkan base URL HTTPS tanpa kredensial, query, atau /chat/completions.'
    }
    if (!$Model.Trim()) { throw 'Isi model ID dari provider.' }
    $BaseUrl = $uri.AbsoluteUri.TrimEnd('/')
} else {
    $BaseUrl = 'https://fixture.invalid/v1'
    $Model = 'fixture-model'
}
$dockerArgs = @('run','--rm','-i',
    '-v',"${root}/backend:/app/backend:ro",
    '-v',"${root}/shared:/app/shared:ro",
    '-v',"${root}/package.json:/app/package.json:ro",
    '-v','dailyactivityreport_cargo:/usr/local/cargo/registry',
    '-v','dailyactivityreport_target:/app/backend/target',
    '-w','/app/backend','-e','CARGO_PROFILE_DEV_DEBUG=0',
    '-e',"UAT_BASE_URL=$BaseUrl",'-e',"UAT_MODEL=$Model",'-e',"UAT_GROUP=$Group",
    'rust:slim-bookworm','cargo','test','--locked',
    'intelligence::extract::conversation_tests::provider_trial','--','--ignored','--exact','--nocapture')
if ($live) {
    $calls = if ($Group -eq 0) { 6 } else { 1 }
    Write-Host "Tujuan $BaseUrl/chat/completions | Model $Model | $calls request berbayar jika dikenakan biaya oleh provider"
    Write-Host 'Hanya percakapan dummy dan instruksi ekstraksi yang dikirim.'
    if ($DryRun) { return }
    $secret = Read-Host 'API key sementara' -AsSecureString
    try {
        if (!$secret.Length) { throw 'API key kosong.' }
        ([PSCredential]::new('uat',$secret)).GetNetworkCredential().Password | docker @dockerArgs
    } finally {
        $secret.Dispose()
    }
} else {
    Write-Host 'Simulasi lokal. Tidak memanggil provider AI.'
    'fixture-only' | docker @dockerArgs
}
if ($LASTEXITCODE -ne 0) { throw 'Tes ekstraksi gagal.' }
