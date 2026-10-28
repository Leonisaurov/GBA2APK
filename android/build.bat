@echo off
setlocal enableextensions enabledelayedexpansion

REM ============================================================
REM GBA2APK - build minimalista estilo apkc (comandos secuenciales)
REM Requiere: JAVA_HOME, ANDROID_HOME, NDK_HOME en variables de entorno
REM ============================================================

echo [build] verificando entorno...
if not defined JAVA_HOME (
    echo ERROR: JAVA_HOME no definido
    exit /b 1
)
if not defined ANDROID_HOME (
    echo ERROR: ANDROID_HOME no definido
    exit /b 1
)
if not defined NDK_HOME (
    echo ERROR: NDK_HOME no definido
    exit /b 1
)

REM Detectar build-tools mas reciente
set BUILD_TOOLS=
for /f "delims=" %%d in ('dir /b /ad /o:n "%ANDROID_HOME%\build-tools"') do set BUILD_TOOLS=%%d
if not defined BUILD_TOOLS (
    echo ERROR: no se encontraron build-tools en %ANDROID_HOME%\build-tools
    exit /b 1
)
set BT=%ANDROID_HOME%\build-tools\%BUILD_TOOLS%
echo [build] build-tools: %BUILD_TOOLS%

REM Detectar platform (primera encontrada, preferir android-34)
set PLATFORM=
for /f "delims=" %%p in ('dir /b /ad /o:n "%ANDROID_HOME%\platforms"') do (
    if not defined PLATFORM set PLATFORM=%%p
)
if not defined PLATFORM (
    echo ERROR: no hay platforms en %ANDROID_HOME%\platforms
    exit /b 1
)
REM preferir android-34 si existe
if exist "%ANDROID_HOME%\platforms\android-34" set PLATFORM=android-34
set PLAT=%ANDROID_HOME%\platforms\%PLATFORM%
echo [build] platform: %PLATFORM%

set OUT=build
REM Bloques máximos a recompilar (subir para cobertura total; clang tarda ~2s/1000 bloques)
if not defined RECOMP_BLOCKS set RECOMP_BLOCKS=100000
if not exist %OUT% mkdir %OUT%
if not exist %OUT%\classes mkdir %OUT%\classes

REM ------------------------------------------------------------
echo [build] 0/7 recompilando ROM ARM -> C (recompiler.js)...
node ..\tools\recompiler.js "..\Pokemon - FireRed Version (USA, Europe) (Rev 1).gba" %RECOMP_BLOCKS% 2>&1
if not exist cpp\generated mkdir cpp\generated
if not exist cpp\generated\units mkdir cpp\generated\units
xcopy /y /q /s ..\tools\generated\units cpp\generated\units\ >nul
echo [build] recompilacion estatica lista

echo [build] 1/7 compilando codigo recompilado a ARM64 nativo (clang, incremental)...
set CLANG=%NDK_HOME%\toolchains\llvm\prebuilt\windows-x86_64\bin\clang.exe
if not exist %CLANG% (
    echo ERROR: clang no encontrado en %CLANG%
    exit /b 1
)
if not exist libs\arm64-v8a mkdir libs\arm64-v8a
if not exist %OUT%\obj mkdir %OUT%\obj
set SYSROOT=%NDK_HOME%\toolchains\llvm\prebuilt\windows-x86_64\sysroot

powershell -NoProfile -ExecutionPolicy Bypass -File compile_units.ps1
if errorlevel 1 (
    echo ERROR en compilacion de unidades
    exit /b 1
)

if exist %OUT%\objs.txt del %OUT%\objs.txt
REM clang interpreta '\' como escape en los ficheros @respuesta → usar rutas con /
powershell -NoProfile -Command "Get-ChildItem -Path (Join-Path (Get-Location) '%OUT%\obj') -Filter *.o | ForEach-Object { $_.FullName.Replace([char]92,[char]47) }" > %OUT%\objs.txt
if exist libs\arm64-v8a\libgba2apk.so del libs\arm64-v8a\libgba2apk.so
"%CLANG%" --target=aarch64-linux-android24 -shared -fPIC @%OUT%\objs.txt -llog -o libs\arm64-v8a\libgba2apk.so
if errorlevel 1 (
    echo ERROR en link
    exit /b 1
)
echo [build] native OK

REM ------------------------------------------------------------
echo [build] 2/7 compilando recursos (aapt2)...
if exist %OUT%\res.zip del %OUT%\res.zip
"%BT%\aapt2" compile --dir res -o %OUT%\res.zip
if errorlevel 1 (
    echo ERROR en aapt2 compile
    exit /b 1
)

REM ------------------------------------------------------------
echo [build] 3/7 enlazando recursos + manifest...
if exist %OUT%\app.apk del %OUT%\app.apk
if not exist %OUT%\gen mkdir %OUT%\gen
"%BT%\aapt2" link -o %OUT%\app.apk -I "%PLAT%\android.jar" --manifest AndroidManifest.xml --java %OUT%\gen -A assets %OUT%\res.zip
if errorlevel 1 (
    echo ERROR en aapt2 link
    exit /b 1
)

REM ------------------------------------------------------------
echo [build] 4/7 compilando Java...
if not exist %OUT%\classes mkdir %OUT%\classes
del /q %OUT%\classes\* 2>nul
javac -d %OUT%\classes -cp "%PLAT%\android.jar" %OUT%\gen\com\gba2apk\*.java src\com\gba2apk\*.java
if errorlevel 1 (
    echo ERROR en javac
    exit /b 1
)

REM ------------------------------------------------------------
echo [build] 5/7 dex (d8)...
dir /s /b %OUT%\classes\*.class > %OUT%\classes.txt
call "%BT%\d8.bat" --lib "%PLAT%\android.jar" --output %OUT% @%OUT%\classes.txt

if errorlevel 1 (
    echo ERROR en d8
    exit /b 1
)

REM ------------------------------------------------------------
echo [build] 6/7 empaquetando dex + native libs...
cd %OUT%
jar uf app.apk classes.dex
cd ..
REM añadir native libs (ndk-build deja .so en libs/<abi>/)
if exist libs (
    if exist %OUT%\lib rmdir /s /q %OUT%\lib
    xcopy /e /i /y libs %OUT%\lib >nul
    cd %OUT%
    jar uf app.apk lib
    cd ..
)
echo [build] packaging OK

REM ------------------------------------------------------------
echo [build] 7/7 alineando y firmando (debug key automatica)...
if not exist %OUT%\debug.keystore (
    keytool -genkeypair -v -keystore %OUT%\debug.keystore -alias androiddebugkey -keyalg RSA -keysize 2048 -validity 10000 -storepass android -keypass android -dname "CN=Android Debug,O=Android,C=US" 2>nul
)

REM Orden correcto: zipalign ANTES de firmar (si se alinea despues, la
REM reescritura del archivo deja la firma APK v2 inválida → INSTALL_PARSE_FAILED_NO_CERTIFICATES).
if exist %OUT%\app-aligned.apk del %OUT%\app-aligned.apk
"%BT%\zipalign" -p 4 %OUT%\app.apk %OUT%\app-aligned.apk
if errorlevel 1 (
    echo ERROR en zipalign
    exit /b 1
)

if exist %OUT%\app-final.apk del %OUT%\app-final.apk
call "%BT%\apksigner.bat" sign --ks %OUT%\debug.keystore --ks-pass pass:android --key-pass pass:android --out %OUT%\app-final.apk %OUT%\app-aligned.apk
if errorlevel 1 (
    echo ERROR en apksigner
    exit /b 1
)

call "%BT%\apksigner.bat" verify %OUT%\app-final.apk
if errorlevel 1 (
    echo ERROR: verificacion de firma fallo
    exit /b 1
)

echo.
echo [build] LISTO: %OUT%\app-final.apk
echo [build] Instalar con: adb install %OUT%\app-final.apk
exit /b 0

:fail
echo [build] FALLO
exit /b 1
