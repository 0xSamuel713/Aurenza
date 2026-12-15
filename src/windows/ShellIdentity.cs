// SPDX-License-Identifier: MPL-2.0
using System;
using System.Runtime.InteropServices;

// Match the taskbar group on the browser window and the Start menu link.
// Set only the property of the new .lnk. No registry or default app changes.
public static class ShellIdentity {
    public const string AppID = "Aurenza.Browser.Desktop";

    [StructLayout(LayoutKind.Sequential, Pack=4)]
    struct PropertyKey {
        public Guid format;
        public uint id;
    }
    [StructLayout(LayoutKind.Explicit, Size=24)]
    struct PropVariant {
        [FieldOffset(0)] public ushort type;
        [FieldOffset(8)] public IntPtr value;
    }
    [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"),
     InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface PropertyStore {
        void GetCount(out uint n);
        void GetAt(uint index, out PropertyKey key);
        void GetValue(ref PropertyKey key, out PropVariant value);
        void SetValue(ref PropertyKey key, ref PropVariant value);
        void Commit();
    }
    [DllImport("shell32.dll",CharSet=CharSet.Unicode,PreserveSig=false)]
    static extern void SHGetPropertyStoreFromParsingName(string path, IntPtr context, uint flags,
                                                        ref Guid iid, out PropertyStore store);
    [DllImport("shell32.dll",PreserveSig=false)]
    static extern void SHGetPropertyStoreForWindow(IntPtr hwnd, ref Guid iid, out PropertyStore store);
    [DllImport("ole32.dll")]
    static extern int PropVariantClear(ref PropVariant value);
    static PropertyKey Key() {
        return new PropertyKey {format=new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"),id=5};
    }
    // Use the Unicode shell interface, including for paths outside the system code page.
    [ComImport, Guid("00021401-0000-0000-C000-000000000046")]
    class Link {}
    [ComImport, Guid("000214F9-0000-0000-C000-000000000046"),
     InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface ShellLink {
        void GetPath([Out,MarshalAs(UnmanagedType.LPWStr)] System.Text.StringBuilder path,int length,IntPtr findData,uint flags);
        void GetIDList(out IntPtr list);
        void SetIDList(IntPtr list);
        void GetDescription(IntPtr dest,int length);
        void SetDescription([MarshalAs(UnmanagedType.LPWStr)] string description);
        void GetWorkingDirectory(IntPtr dest,int length);
        void SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] string directory);
        void GetArguments(IntPtr dest,int length);
        void SetArguments([MarshalAs(UnmanagedType.LPWStr)] string arguments);
        void GetHotkey(out short key);
        void SetHotkey(short key);
        void GetShowCmd(out int cmd);
        void SetShowCmd(int cmd);
        void GetIconLocation([Out,MarshalAs(UnmanagedType.LPWStr)] System.Text.StringBuilder path,int length,out int index);
        void SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string path,int index);
        void SetRelativePath([MarshalAs(UnmanagedType.LPWStr)] string path,uint reserved);
        void Resolve(IntPtr parent,uint flags);
        void SetPath([MarshalAs(UnmanagedType.LPWStr)] string path);
    }
    public static void CreateLink(string path,string exe) {
        var link=(ShellLink)new Link();
        try {
            link.SetPath(exe);
            link.SetWorkingDirectory(System.IO.Path.GetDirectoryName(exe));
            link.SetDescription("Aurenza");
            link.SetIconLocation(exe,0);
            ((System.Runtime.InteropServices.ComTypes.IPersistFile)link).Save(path,true);
        } finally { Marshal.ReleaseComObject(link); }
        MarkLink(path);
    }
    public static bool MatchesLink(string path,string exe) {
        var link=(ShellLink)new Link();
        try {
            ((System.Runtime.InteropServices.ComTypes.IPersistFile)link).Load(path,0);
            var target=new System.Text.StringBuilder(32768);
            var icon=new System.Text.StringBuilder(32768);
            int index;
            link.GetPath(target,target.Capacity,IntPtr.Zero,0);
            link.GetIconLocation(icon,icon.Capacity,out index);
            return index==0 && String.Equals(target.ToString(),exe,StringComparison.OrdinalIgnoreCase)
                && String.Equals(icon.ToString(),exe,StringComparison.OrdinalIgnoreCase);
        } finally { Marshal.ReleaseComObject(link); }
    }
    static void MarkLink(string path) {
        Guid iid=typeof(PropertyStore).GUID;
        PropertyStore store;
        SHGetPropertyStoreFromParsingName(path, IntPtr.Zero, 2, ref iid, out store);
        var key=Key();
        var value=new PropVariant {type=31,value=Marshal.StringToCoTaskMemUni(AppID)};
        try {
            store.SetValue(ref key,ref value);
            store.Commit();
        } finally {
            PropVariantClear(ref value);
            Marshal.ReleaseComObject(store);
        }
    }
    public static string Read(string link, IntPtr hwnd) {
        Guid iid=typeof(PropertyStore).GUID;
        PropertyStore store;
        if(hwnd!=IntPtr.Zero) SHGetPropertyStoreForWindow(hwnd,ref iid,out store);
        else SHGetPropertyStoreFromParsingName(link,IntPtr.Zero,0,ref iid,out store);
        var key=Key();
        var value=new PropVariant();
        try {
            store.GetValue(ref key,out value);
            return value.type==31 ? Marshal.PtrToStringUni(value.value) : "";
        } finally {
            PropVariantClear(ref value);
            Marshal.ReleaseComObject(store);
        }
    }
}
