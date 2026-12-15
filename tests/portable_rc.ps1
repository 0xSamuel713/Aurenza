# Run the portable launcher with one new, uniquely scoped local profile.
$ErrorActionPreference='Stop'
$root=(Resolve-Path -LiteralPath "$PSScriptRoot\..\.build").Path
$dest=Join-Path $root ("portable-"+[Guid]::NewGuid().ToString("N"))
$archive=Join-Path $PSScriptRoot '..\dist\Phase7\Aurenza-0.7.0-rc.1-win64-Portable.zip'
$profile=Join-Path $dest 'Aurenza\Data\Profiles\RCPortableTest'
$runtime=Join-Path $dest 'Aurenza\runtime\firefox.exe'
$client=$null
try {
    Expand-Archive -LiteralPath $archive -DestinationPath $dest
    Start-Process -FilePath "$dest\Aurenza\Aurenza.exe" -ArgumentList '--profile','RCPortableTest' -WindowStyle Hidden
    for($i=0;$i -lt 35;$i++){
        Start-Sleep -Milliseconds 600
        $windows=@(Get-CimInstance Win32_Process -Filter "Name='firefox.exe'" |
            Where-Object {$_.ExecutablePath -eq $runtime -and $_.CommandLine.Contains($profile)} |
            ForEach-Object {Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue} | Where-Object {$_.MainWindowHandle -ne 0})
        if($windows.Count -eq 1 -and $windows[0].MainWindowTitle -like "*Aurenza*"){$client=$windows[0];break}
    }
    if(!$client){throw 'Portable application window missing'}
    Start-Sleep -Seconds 6
    $client.Refresh()
    if(!(Test-Path -LiteralPath "$profile\parent.lock")){throw 'Local profile missing'}
    if(!$client.CloseMainWindow() -or !$client.WaitForExit(18000)){throw 'Portable close failed'}
    if(!(Test-Path -LiteralPath "$profile\prefs.js")){throw 'No persisted preferences'}
    Write-Output 'Portable browser started, used local Data profile and closed cleanly.'
}finally{
    if($client -and $client.HasExited -and (Test-Path -LiteralPath $dest)){
        $folder=Get-Item -LiteralPath $dest
        if($folder.Parent.FullName -eq $root -and $folder.Name -match '^portable-[0-9a-f]{32}$' -and !$folder.LinkType){
            Remove-Item -LiteralPath $folder.FullName -Recurse -Force
        }
    }
}
