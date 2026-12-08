# Runs the devnet keeper on this computer and puts it on the internet through
# a Cloudflare quick tunnel, then points the Worker at the tunnel. Free, but
# guards sell and the market's insiders dump only while this window is open and
# the computer is awake. Needs services/keeper/.env (keys and RPC, as for
# `npm run dev`), cloudflared and a logged-in wrangler. From the repository root:
#   powershell -ExecutionPolicy Bypass -File services/keeper/local-devnet.ps1
$ErrorActionPreference = 'Stop'
$root = Resolve-Path "$PSScriptRoot/../.."
Set-Location $root

$cloudflared = (Get-Command cloudflared -ErrorAction SilentlyContinue).Source
if (-not $cloudflared) { $cloudflared = "${env:ProgramFiles(x86)}\cloudflared\cloudflared.exe" }

# One JSON array of the market coins, from .keys/market/devnet-*.json.
node -e "const fs=require('fs');const d='.keys/market';fs.writeFileSync('.keys/market-devnet.json',JSON.stringify(fs.readdirSync(d).filter(f=>f.startsWith('devnet-')).map(f=>JSON.parse(fs.readFileSync(d+'/'+f,'utf8')))))"

cmd /c "npm --prefix services/keeper run build >NUL 2>NUL"
if ($LASTEXITCODE) { throw 'The keeper did not build' }
$log = Join-Path $env:TEMP 'tellslip-tunnel.log'
Remove-Item $log -ErrorAction SilentlyContinue
$tunnel = Start-Process $cloudflared -ArgumentList 'tunnel', '--no-autoupdate', '--url', 'http://localhost:8080' -RedirectStandardError $log -PassThru -WindowStyle Hidden

$url = $null
for ($i = 0; $i -lt 60 -and -not $url; $i++) {
  Start-Sleep -Seconds 1
  $m = Select-String -Path $log -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($m) { $url = $m.Matches[0].Value }
}
if (-not $url) { Stop-Process -Id $tunnel.Id; throw "No tunnel address in $log" }
Write-Host "Tunnel: $url"

# The keeper's address is not a secret, but the Worker keeps it as one.
$bulk = Join-Path $env:TEMP 'tellslip-practice-url.json'
@{ PRACTICE_URL = $url } | ConvertTo-Json | Set-Content -Encoding ascii $bulk
Push-Location services/worker
try { npx wrangler secret bulk $bulk } finally { Pop-Location; Remove-Item $bulk }

# Devnet on top of .env, whose own CLUSTER and PORT may be for localnet: Node
# keeps variables already set over those in the file.
$env:CLUSTER = 'devnet'
$env:PORT = '8080'
$env:TICK_MS = '1500'
$env:MARKET_COINS_PATH = '.keys/market-devnet.json'
$env:MARKET_DELAY_MIN_S = '60'
$env:MARKET_DELAY_MAX_S = '300'
try {
  node --env-file=services/keeper/.env services/keeper/dist/keeper.mjs
} finally {
  Stop-Process -Id $tunnel.Id -ErrorAction SilentlyContinue
}
