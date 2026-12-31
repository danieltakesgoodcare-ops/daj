# Packs DAJ, its window engine (Electron), AI engine (llama.cpp), speech engine (whisper.cpp) and voice (Kokoro) into one folder with DAJ.exe in it.
# Safe to run again to update DAJ: the "data" and "models" folders in the app folder are left alone.
param(
  [Parameter(Mandatory)] [string] $Electron,  # unzipped electron-v45.7.0-win32-x64.zip
  [Parameter(Mandatory)] [string] $Llama,     # unzipped llama-b13132-bin-win-vulkan-x64.zip
  [Parameter(Mandatory)] [string] $Whisper,   # whisper-bin-x64.zip (b5907) unzipped here, plus the two speech files (see docs/guide.md)
  [Parameter(Mandatory)] [string] $Voice,     # sherpa-onnx v2.0.4 and kokoro-multi-lang-v1_0, both unzipped here
  [string] $Out = "$env:LOCALAPPDATA\Programs\DAJ",
  [switch] $Shortcut
)
$ErrorActionPreference = 'Stop'
$project = Split-Path $PSScriptRoot
$exe = Join-Path $Out 'DAJ.exe'
if (Get-Process DAJ -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe }) { throw 'Close DAJ first, then run this again.' }

# Window engine
New-Item -ItemType Directory -Force $Out | Out-Null
Get-ChildItem $Electron | Where-Object { $_.Name -notin 'electron.exe', 'resources' } | Copy-Item -Destination $Out -Recurse -Force
Copy-Item (Join-Path $Electron 'electron.exe') $exe -Force

# DAJ itself
$app = Join-Path $Out 'resources\app'
if (Test-Path $app) { Remove-Item $app -Recurse -Force }
New-Item -ItemType Directory -Force $app | Out-Null
foreach ($item in 'main.js', 'preload.js', 'engine.js', 'server.js', 'organizer.js', 'reader.js', 'reader-worker.js', 'photo.js', 'lectures.js', 'inbox.js', 'search.js', 'overlap.js', 'papers.js', 'searchable.js', 'scancopy.js', 'courses.js', 'calendar.js', 'halo.js', 'voice.js', 'speakable.js', 'pronounce.json', 'online.js', 'catalog.js', 'updater.js', 'google.js', 'gdrive.js', 'calsync.js', 'shared.js', 'engineering.js', 'multisim.js', 'circuit.js', 'logic.js', 'simulate.js', 'simulate-worker.js', 'zip.js', 'mplab.js', 'makers.js', 'studio.js', 'explain.js', 'scans.js', 'pickup.js', 'phone-answers.js', 'phone', 'spaced.js', 'exams.js', 'tutor.js', 'today.js', 'semester.js', 'memory.js', 'spaces.js', 'classlink.js', 'community.js', 'save.js', 'door.js', 'homeserver.js', 'google-client.json', 'package.json', 'icon.ico', 'LICENSE', 'README.md', 'public', 'vendor') {
  Copy-Item (Join-Path $project $item) $app -Recurse
}

# AI engine: only the parts DAJ uses
$ai = Join-Path $Out 'ai'
if (Test-Path $ai) { Remove-Item $ai -Recurse -Force }
New-Item -ItemType Directory -Force $ai | Out-Null
Get-ChildItem $Llama -File | Where-Object { $_.Name -match '^(llama-server\.exe|llama-server-impl\.dll|llama-common\.dll|llama\.dll|mtmd\.dll|libomp\.dll|ggml(?!-rpc).*\.dll|LICENSE.*)$' } | Copy-Item -Destination $ai
Copy-Item (Join-Path $project 'tools\LICENSE-llama.cpp.txt') $ai

# Speech engine: only the parts DAJ uses
$cli = Get-ChildItem $Whisper -Recurse -Filter 'whisper-cli.exe' | Select-Object -First 1
if (-not $cli) { throw 'whisper-cli.exe was not found in the Whisper folder.' }
$speech = Join-Path $Out 'speech'
if (Test-Path $speech) { Remove-Item $speech -Recurse -Force }
New-Item -ItemType Directory -Force $speech | Out-Null
Get-ChildItem $cli.DirectoryName -File | Where-Object { $_.Name -match '^(whisper-cli\.exe|whisper\.dll|ggml.*\.dll)$' } | Copy-Item -Destination $speech
foreach ($file in 'ggml-small.en-q5_1.bin', 'ggml-silero-v6.2.0.bin') { Copy-Item (Join-Path $Whisper $file) $speech }
Copy-Item (Join-Path $project 'tools\LICENSE-speech.txt') $speech

# Voice: only the parts DAJ uses
$tts = Get-ChildItem $Voice -Recurse -Filter 'sherpa-onnx-offline-tts.exe' | Select-Object -First 1
$model = Get-ChildItem $Voice -Recurse -Filter 'voices.bin' | Select-Object -First 1
if (-not $tts -or -not $model) { throw 'The voice engine or its model was not found in the Voice folder.' }
$voiceOut = Join-Path $Out 'voice'
if (Test-Path $voiceOut) { Remove-Item $voiceOut -Recurse -Force }
New-Item -ItemType Directory -Force $voiceOut | Out-Null
foreach ($file in 'sherpa-onnx-offline-tts.exe', 'onnxruntime.dll') { Copy-Item (Join-Path $tts.DirectoryName $file) $voiceOut }
foreach ($file in 'model.onnx', 'voices.bin', 'tokens.txt', 'lexicon-gb-en.txt') { Copy-Item (Join-Path $model.DirectoryName $file) $voiceOut }
Copy-Item (Join-Path $model.DirectoryName 'LICENSE') (Join-Path $voiceOut 'LICENSE-Apache-2.0.txt')
Copy-Item (Join-Path $project 'tools\LICENSE-voice.txt') $voiceOut

New-Item -ItemType Directory -Force (Join-Path $Out 'models'), (Join-Path $Out 'data') | Out-Null
foreach ($file in 'get-model.ps1', 'Get the AI model.bat') { Copy-Item (Join-Path $project "tools\$file") $Out }

if ($Shortcut) {
  $link = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) 'DAJ.lnk'))
  $link.TargetPath = $exe
  $link.WorkingDirectory = $Out
  $link.IconLocation = Join-Path $app 'icon.ico'
  $link.Description = 'DAJ file manager'
  $link.Save()
}
"DAJ is ready: $exe"
