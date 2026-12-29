param(
  [Parameter(Mandatory = $true)][string]$ApkPath,
  [Parameter(Mandatory = $true)][string]$KeystorePath,
  [Parameter(Mandatory = $true)][string]$KeyAlias,
  [Parameter(Mandatory = $true)][string]$StorePassword,
  [string]$KeyPassword = $StorePassword
)

$ErrorActionPreference = 'Stop'

if (-not (Test-Path $ApkPath)) { throw "APK not found: $ApkPath" }
if (-not (Test-Path $KeystorePath)) { throw "Keystore not found: $KeystorePath" }

if (-not $env:JAVA_HOME) {
  $jdk = Get-ChildItem "C:\Program Files\Microsoft\jdk-*","C:\Program Files\Java\jdk-*" -Directory -ErrorAction SilentlyContinue | Sort-Object Name -Descending | Select-Object -First 1
  if ($jdk) { $env:JAVA_HOME = $jdk.FullName }
}

$sdkRoot = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { Join-Path $env:LOCALAPPDATA 'Android\Sdk' }
$buildTools = Get-ChildItem (Join-Path $sdkRoot 'build-tools') | Sort-Object Name -Descending | Select-Object -First 1
if (-not $buildTools) { throw "No Android SDK build-tools found under $sdkRoot" }

$zipalign = Join-Path $buildTools.FullName 'zipalign.exe'
$apksigner = Join-Path $buildTools.FullName 'apksigner.bat'

$aligned = [System.IO.Path]::ChangeExtension($ApkPath, '.aligned.apk')
if (Test-Path $aligned) { Remove-Item -Force $aligned }

& $zipalign -f -p 4 $ApkPath $aligned
if ($LASTEXITCODE -ne 0) { throw "zipalign failed with exit code $LASTEXITCODE" }

& $apksigner sign `
  --ks $KeystorePath `
  --ks-key-alias $KeyAlias `
  --ks-pass "pass:$StorePassword" `
  --key-pass "pass:$KeyPassword" `
  --out $ApkPath `
  $aligned
if ($LASTEXITCODE -ne 0) { throw "apksigner sign failed with exit code $LASTEXITCODE" }

Remove-Item -Force $aligned -ErrorAction SilentlyContinue
& $apksigner verify --print-certs $ApkPath
