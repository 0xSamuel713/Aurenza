# Exercise only the windows created by this test, with two fresh profile IDs.
$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'shell.ps1')
$exe=(Resolve-Path "dist/Phase6.3/Aurenza/Aurenza.exe").Path
$runtime=(Resolve-Path "dist/Phase6.3/Aurenza/runtime/firefox.exe").Path
Test-AurenzaLink $exe
$root=Join-Path $env:LOCALAPPDATA "SereinPhase3\Isolated"
$skip=@(Get-ChildItem -LiteralPath $root -Directory -ErrorAction SilentlyContinue | ForEach-Object FullName)
$started=@()
try{
    for($i=0;$i -lt 2;$i++){
        $option=if($i -eq 0){'--private'}else{'--tor'}
        $client=Start-Process -FilePath $exe -ArgumentList $option -WindowStyle Hidden -PassThru
        Start-Sleep -Seconds 7
        $fresh=@(Get-ChildItem -LiteralPath $root -Directory | Where-Object {($_.FullName -notin $skip) -and (Test-Path -LiteralPath (Join-Path $_.FullName 'serein-isolated.ready'))})
        if($fresh.Count -ne 1 -or $client.HasExited){throw "Unique ready profile missing"}
        $dir=$fresh[0].FullName
        $skip+=$dir
        $info=@(Get-CimInstance Win32_Process -Filter "Name='firefox.exe'" | Where-Object {$_.ExecutablePath -eq $runtime -and $_.CommandLine.Contains($dir) -and $_.CommandLine.Contains('-private')})
        $windows=@(foreach($entry in $info){$p=Get-Process -Id $entry.ProcessId;if($p.MainWindowHandle -ne 0){$p}})
        if($windows.Count -ne 1){throw "Unexpected window count"}
        $started+=@{proc=$windows[0];root=$dir;launcher=$client}
        if($option -eq "--tor" -and !(Test-Path -LiteralPath (Join-Path $dir "serein-tor\control"))){throw "Missing offline Tor control endpoint"}
        Write-Output ("Private session ready "+$windows[0].Id+" "+$windows[0].MainWindowTitle)
    }
    foreach($w in $started){Test-AurenzaWindow $w.proc $exe}
} finally {
    foreach($w in $started){
        if(!$w.proc.CloseMainWindow()){throw "Could not close test window"}
        if(!$w.launcher.WaitForExit(16000) -or $w.launcher.ExitCode -ne 0 -or (Test-Path -LiteralPath $w.root)){throw "Session not removed"}
        Write-Output "Isolated profile removed after browser exit"
        if($w -eq $started[0] -and !(Test-Path -LiteralPath $started[1].root)){throw "Second session disappeared"}
    }
}
