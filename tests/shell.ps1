# Load only into the test shell. Check the operating system's window properties.
$ErrorActionPreference='Stop'
Add-Type -Path (Join-Path $PSScriptRoot '../src/windows/ShellIdentity.cs')
Add-Type -AssemblyName System.Drawing
$draw=@([Drawing.Icon].Assembly.Location,[Drawing.Color].Assembly.Location)|Select-Object -Unique
if($PSVersionTable.PSEdition -eq 'Core'){
    $draw+=@(Get-ChildItem $PSHOME -Filter 'System.*Windows*.dll'|ForEach-Object FullName)
}
Add-Type -ReferencedAssemblies $draw -TypeDefinition @'
using System;
using System.Drawing;
using System.Runtime.InteropServices;
public static class WindowIcons {
    [DllImport("user32.dll")]
    static extern IntPtr SendMessageTimeout(IntPtr hwnd,uint msg,IntPtr arg,IntPtr param,
                                             uint flags, uint timeout,out IntPtr result);
    [DllImport("shell32.dll",CharSet=CharSet.Unicode)]
    static extern uint ExtractIconEx(string path,int index,out IntPtr big,out IntPtr small,uint count);
    [DllImport("user32.dll")] static extern bool DestroyIcon(IntPtr icon);
    // Windows returns a premultiplied HICON for Gecko and straight alpha
    // for icons loaded from a PE file. Opaque colors must agree exactly.
    static bool Same(Color left,Color right){
        if(left.A!=right.A) return false;
        if(left.A==0 || left==right) return true;
        if(left.A==255) return false;
        return Math.Abs(left.R*255-right.R*right.A)<=255
            && Math.Abs(left.G*255-right.G*right.A)<=255
            && Math.Abs(left.B*255-right.B*right.A)<=255;
    }
    static int Difference(IntPtr a,IntPtr b) {
        if(a==IntPtr.Zero || b==IntPtr.Zero) return -1;
        using(var actual=Icon.FromHandle(a).ToBitmap())
        using(var reference=Icon.FromHandle(b).ToBitmap()) {
            if(actual.Size!=reference.Size) return -2;
            int diff=0;
            for(int y=0;y<actual.Height;++y) for(int x=0;x<actual.Width;++x)
                if(!Same(actual.GetPixel(x,y),reference.GetPixel(x,y))) diff++;
            return diff;
        }
    }
    public static int[] Compare(IntPtr hwnd,string exe) {
        IntPtr big,small,windowBig,windowSmall;
        if(ExtractIconEx(exe,0,out big,out small,1)==0) throw new Exception("Icon missing");
        try {
            SendMessageTimeout(hwnd,0x7f,(IntPtr)1,IntPtr.Zero,2,3000,out windowBig);
            SendMessageTimeout(hwnd,0x7f,IntPtr.Zero,IntPtr.Zero,2,3000,out windowSmall);
            return new int[]{Difference(windowBig,big),Difference(windowSmall,small)};
        } finally {DestroyIcon(big);DestroyIcon(small);}
    }
}
'@
function Test-AurenzaWindow($proc,$launcher){
    $proc.Refresh()
    if(!$proc.Responding -or $proc.MainWindowHandle -eq 0){throw 'No responding window'}
    $group=[ShellIdentity]::Read("",$proc.MainWindowHandle)
    $diff=[WindowIcons]::Compare($proc.MainWindowHandle,$launcher)
    $other=[WindowIcons]::Compare($proc.MainWindowHandle,$proc.Path)
    Write-Output "Group $group. Big / small pixels different vs launcher $diff. vs Gecko $other"
    if($group -ne [ShellIdentity]::AppID -or $diff[0] -ne 0 -or $diff[1] -ne 0 -or $other[0] -le 0 -or $other[1] -le 0){throw 'Incorrect window identity'}
}
function Test-AurenzaLink($launcher){
    $path=Join-Path (Resolve-Path (Join-Path $PSScriptRoot '../.build')).Path (([guid]::NewGuid()).ToString()+'.lnk')
    try{
        [ShellIdentity]::CreateLink($path,$launcher)
        if([ShellIdentity]::Read($path,[IntPtr]::Zero) -ne [ShellIdentity]::AppID){throw 'Incorrect shortcut identity'}
        if(![ShellIdentity]::MatchesLink($path,$launcher)){throw 'Incorrect shortcut target'}
        Write-Output 'Shortcut icon, target and taskbar identity verified'
    } finally {
        if(Test-Path -LiteralPath $path){Remove-Item -LiteralPath $path}
    }
}
