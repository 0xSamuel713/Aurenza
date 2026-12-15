// SPDX-License-Identifier: MPL-2.0
using System;
using System.IO;
static class Storage {
    static readonly string Base=AppDomain.CurrentDomain.BaseDirectory;
    public static readonly bool Portable=File.Exists(Path.Combine(Base,"portable.flag"));
    public static readonly string ProfileRoot=Path.Combine(Portable?Path.Combine(Base,"Data"):
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"SereinPhase3"),"Profiles");
}
