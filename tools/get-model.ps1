# Downloads DAJ's default AI model (Qwen3.5 4B, Apache 2.0, about 3.3 GB) into the models folder beside DAJ.exe.
# The files come from Ollama's public library. Each one is checked against a fixed fingerprint before it's used.
param([string] $Out = (Join-Path $PSScriptRoot 'models\qwen3.5-4b'))
$ErrorActionPreference = 'Stop'
$from = 'https://registry.ollama.ai/v2/library/qwen3.5/blobs/sha256:'
$files = @(
  @{ Name = 'mmproj.gguf'; Size = 675569120; Hash = 'e56a899b1540860385465756dd308c84417410b94dbc1c380adffd20a921ca60' },
  @{ Name = 'qwen3.5-4b.gguf'; Size = 2648593216; Hash = 'a9d0a3e1d8c91732a3812becd31f8d4a8ff57414903f226306069f0437e2ac50' }
)
try {
  New-Item -ItemType Directory -Force $Out | Out-Null
  foreach ($f in $files) {
    $file = Join-Path $Out $f.Name
    if ((Test-Path -LiteralPath $file) -and (Get-Item -LiteralPath $file).Length -eq $f.Size) { "$($f.Name) is already here."; continue }
    if (Test-Path -LiteralPath $file) { throw "A different $($f.Name) is already in $Out. Move it somewhere else, then try again." }
    "Downloading $($f.Name) ($([math]::Round($f.Size / 1GB, 1)) GB). If it stops, run this again and it carries on."
    $part = "$file.part"
    if (-not (Test-Path -LiteralPath $part) -or (Get-Item -LiteralPath $part).Length -lt $f.Size) {
      & "$env:SystemRoot\System32\curl.exe" --fail --location --proto '=https' --proto-redir '=https' --retry 5 --continue-at - --output $part ($from + $f.Hash)
      if ($LASTEXITCODE) { throw 'The download stopped. Check your internet connection, then try again.' }
    }
    'Checking the file...'
    if ((Get-FileHash -LiteralPath $part -Algorithm SHA256).Hash -ne $f.Hash) {
      Remove-Item -LiteralPath $part
      throw "$($f.Name) didn't download correctly, so it was removed. Try again."
    }
    Move-Item -LiteralPath $part $file
  }
  'The AI model is ready. Open DAJ.exe. If DAJ was already open, close it and open it again.'
} catch {
  Write-Host $_.Exception.Message -ForegroundColor Yellow
  exit 1
}
