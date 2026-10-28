# compile_units.ps1 — compilación paralela+incremental de los .c nativos
# (md5 en build\obj\*.md5; clang en paralelo hasta N jobs).
# Uso (desde build.bat, cwd=android):
#   powershell -NoProfile -ExecutionPolicy Bypass -File compile_units.ps1
param(
    [int]$Jobs = 0
)
$ErrorActionPreference = 'Stop'

# Modo eco (GBA2APK_ECO=1): recorta prioridad y afinidad de ESTE proceso. Los
# jobs de Start-Job viven dentro y clang es hijo suyo, así que todo el árbol
# hereda los atributos → el portatil no entra en turbo compilando unidades.
$eco = ($env:GBA2APK_ECO -match '^(1|on|true|yes)$')
if ($eco) {
    $me = Get-Process -Id $PID
    $prio = $env:GBA2APK_ECO_PRIORITY
    if (-not $prio) { $prio = 'BelowNormal' }
    $me.PriorityClass = [System.Diagnostics.ProcessPriorityClass]::$prio
    $n = 2
    if ($env:GBA2APK_ECO_CORES) { $n = [int]$env:GBA2APK_ECO_CORES }
    if ($n -gt 0) {
        # máscara de los n primeros núcleos: (1<<n)-1, sin jugar con -shr/uint32
        if ($n -gt 30) { $n = 30 }
        $mask = [IntPtr]((1 -shl $n) - 1)
        $me.ProcessorAffinity = $mask
    }
    Write-Host "[ps] modo eco: prioridad=$prio nucleos=$n"
}
if ($Jobs -le 0) {
    if ($env:GBA2APK_JOBS) { $Jobs = [int]$env:GBA2APK_JOBS }
    elseif ($eco)          { $Jobs = 2 }
    else                   { $Jobs = [Math]::Max(2, [Environment]::ProcessorCount - 2) }
}
$root    = Get-Location
$ndk     = $env:NDK_HOME
if (-not $ndk) { Write-Host 'ERROR: NDK_HOME no definida'; exit 1 }
$clang   = Join-Path $ndk 'toolchains\llvm\prebuilt\windows-x86_64\bin\clang.exe'
$sysroot = Join-Path $ndk 'toolchains\llvm\prebuilt\windows-x86_64\sysroot'
$objDir  = Join-Path $root 'build\obj'
New-Item -ItemType Directory -Force -Path $objDir | Out-Null

$targets = @()
$targets += (Get-Item (Join-Path $root 'cpp\gba2apk.c'))
$targets += (Get-Item (Join-Path $root 'cpp\gba_runtime.c'))
$targets += (Get-Item (Join-Path $root 'cpp\generated\units\*.c'))

$flags = @(
    '--target=aarch64-linux-android24', '-fPIC', '-O2',
    "-I$sysroot\usr\include",
    "-I$sysroot\usr\include\aarch64-linux-android",
    "-I$(Join-Path $root 'cpp')"
)

$dirty = @()
foreach ($f in $targets) {
    $name  = $f.BaseName
    $o     = Join-Path $objDir "$name.o"
    $stamp = Join-Path $objDir "$name.md5"
    $cur = (Get-FileHash -Algorithm MD5 $f.FullName).Hash
    if ((Test-Path $o) -and (Test-Path $stamp)) {
        $old = (Get-Content $stamp -Raw).Trim()
        if ($old -eq $cur) { continue }
    }
    $dirty += ,@{ Src = $f.FullName; Obj = $o; Hash = $cur; Name = $name }
}

if ($dirty.Count -eq 0) { Write-Host "[ps] todas las unidades al dia (0 compilaciones)"; exit 0 }
Write-Host "[ps] compilando $($dirty.Count) ficheros con $Jobs jobs..."

# Pool de clang DIRECTO (sin Start-Job). Start-Job arranca un runspace de
# powershell.exe por fichero — con las ~50 unidades eran 50 procesos de framework
# gastando CPU y RAM en cargar PowerShell, además del sondeo con Sleep. Aquí se
# spawna clang y se controla la concurrencia contando procesos vivos.
$running = @()
$fail = 0
$t0 = Get-Date
$errDir = Join-Path $env:TEMP ("gba2apk_cc_{0}" -f $PID)
New-Item -ItemType Directory -Force -Path $errDir | Out-Null

foreach ($d in $dirty) {
    while (@($running | Where-Object { -not $_.P.HasExited }).Count -ge $Jobs) { Start-Sleep -Milliseconds 200 }
    # borrar el .o previo: si falla la compilación no debe contar como éxito por
    # quedar el objeto de una pasada anterior
    Remove-Item $d.Obj -ErrorAction SilentlyContinue
    $argLine = '"' + (($flags + @('-c', $d.Src, '-o', $d.Obj)) -join '" "') + '"'
    $ef = Join-Path $errDir ($d.Name + '.err')
    $p = Start-Process -FilePath $clang -ArgumentList $argLine -NoNewWindow -PassThru `
                       -RedirectStandardError $ef -RedirectStandardOutput ($ef + '.out')
    $running += ,@{ P = $p; D = $d; E = $ef }
}

foreach ($r in $running) {
    $r.P.WaitForExit()
    if (-not (Test-Path $r.D.Obj)) {
        Write-Host "[ps] ERROR compilando $($r.D.Name):"
        Write-Host ((Get-Content $r.E -Raw -ErrorAction SilentlyContinue) + '')
        $fail = 1
    } else {
        Set-Content -Path (Join-Path $objDir ($r.D.Name + '.md5')) -Value $r.D.Hash -NoNewline
    }
    Remove-Item $r.E, ($r.E + '.out') -ErrorAction SilentlyContinue
}
Remove-Item $errDir -Recurse -Force -ErrorAction SilentlyContinue

$mins = [math]::Round(((Get-Date) - $t0).TotalSeconds, 1)
if ($fail) { exit 1 }
Write-Host "[ps] OK $($dirty.Count) compilados en $mins s"
exit 0
