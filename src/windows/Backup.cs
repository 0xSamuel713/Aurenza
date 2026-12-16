// SPDX-License-Identifier: MPL-2.0
// Windows profile I/O adapter. All encryption, authentication and key
// generation are delegated to the bundled age executables.
using System;
using System.IO;
using System.Text;
using System.IO.Compression;
using System.Diagnostics;
using System.Text.RegularExpressions;
using System.Windows.Forms;
using System.Collections.Generic;
using System.Reflection;
[assembly:AssemblyTitle("Aurenza Backup")]
[assembly:AssemblyProduct("Aurenza")]
[assembly:AssemblyVersion("0.7.0.1")]
static class Backup {
    const long LegacyLimit=512L*1024*1024, Limit=8L*1024*1024*1024;
    const int MaxFiles=99999;
    static readonly Encoding Utf8=new UTF8Encoding(false,true);
    static readonly byte[] Magic=Encoding.ASCII.GetBytes("SEREIN4\n");
    static readonly string Root=Path.Combine(Storage.ProfileRoot);
    static readonly HashSet<string> Skip=new HashSet<string>(StringComparer.OrdinalIgnoreCase){
        "parent.lock",".parentlock","lock","cache2","startupCache","shader-cache","thumbnails","minidumps","crashes","safebrowsing","pending_pings","datareporting","serein-device.json","serein-device.json.tmp","serein-wallet","serein-ai","serein-network","serein-tor"
    };
    static string Quote(string path) {
        return "\""+Path.GetFullPath(path)+"\"";
    }
    static Process Start(string name,string args,bool encrypt,bool decrypt) {
        var pi=new ProcessStartInfo(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"age",name+".exe"),args);
        pi.UseShellExecute=false;
        pi.CreateNoWindow=true;
        pi.RedirectStandardInput=encrypt;
        pi.RedirectStandardOutput=decrypt;
        // Framework's redirected StreamWriter can emit a UTF-8 BOM before the
        // first binary write. Keep the same console code page without a BOM.
        if(encrypt && Console.InputEncoding.CodePage==Utf8.CodePage)
            Console.InputEncoding=Utf8;
        return Process.Start(pi);
    }
    static void Check(Process p) {
        p.WaitForExit();
        if(p.ExitCode!=0) throw new InvalidDataException("age 操作失败，请检查密钥、目标文件和备份完整性。");
    }
    static string Profile(string name) {
        if(!Regex.IsMatch(name,@"\A[A-Za-z0-9][A-Za-z0-9_-]{0,47}\z")) throw new ArgumentException("资料名称只允许英文字母、数字、短横线和下划线。");
        return Path.Combine(Root,name);
    }
    static void Outside(string path) {
        if(Path.GetFullPath(path).StartsWith(Root+"\\",StringComparison.OrdinalIgnoreCase)) throw new IOException("请将备份和密钥保存在资料目录之外。");
        if(File.Exists(path)||Directory.Exists(path)) throw new IOException("目标已存在，不会覆盖。");
    }
    static void Keys(string key) {
        Outside(key); Outside(key+".pub");
        using(var p=Start("age-keygen","-o "+Quote(key),false,false)) Check(p);
        using(var p=Start("age-keygen","-y -o "+Quote(key+".pub")+" "+Quote(key),false,false)) Check(p);
    }
    static IEnumerable<string> Files(string root,string dir) {
        foreach(string f in Directory.EnumerateFileSystemEntries(dir)) {
            if(root==dir && Skip.Contains(Path.GetFileName(f))) continue;
            var attr=File.GetAttributes(f);
            if((attr&FileAttributes.ReparsePoint)!=0) throw new IOException("资料中含链接，已停止备份。");
            if((attr&FileAttributes.Directory)!=0) {
                foreach(string child in Files(root,f)) yield return child;
            } else yield return f;
        }
    }
    static void Save(string name,string pub,string target) {
        Outside(target);
        string profile=Profile(name);
        if(!File.Exists(Path.Combine(profile,"prefs.js"))) throw new IOException("未找到已使用过的资料。");
        if(new FileInfo(pub).Length>4096) throw new InvalidDataException("公钥文件无效");
        string recipient=File.ReadAllText(pub).Trim();
        if(!Regex.IsMatch(recipient,@"\Aage1[a-z0-9]{50,3000}\z"))throw new InvalidDataException("请选择 age 原生公钥 .pub。");
        string tmp=target+"."+Guid.NewGuid().ToString("N")+".part";
        try {
            using(var guard=new FileStream(Path.Combine(profile,"parent.lock"),FileMode.OpenOrCreate,FileAccess.ReadWrite,FileShare.None))
            using(var p=Start("age","-r "+recipient+" -o "+Quote(tmp),true,false)) {
                try {
                    using(var output=p.StandardInput.BaseStream)
                    {
                        output.Write(Magic,0,Magic.Length);
                        using(var gzip=new GZipStream(output,CompressionLevel.Fastest,true))
                        using(var packed=new BinaryWriter(gzip,Utf8,true)) {
                            packed.Write(162);
                            long total=0;int count=0;
                            foreach(string path in Files(profile,profile)) {
                                string entry=path.Substring(profile.Length+1).Replace('\\','/');
                                Validate(entry);
                                byte[] nameBytes=Utf8.GetBytes(entry);
                                using(var input=File.OpenRead(path)) {
                                    if(++count>MaxFiles||input.Length>Limit-total||nameBytes.Length>4096)
                                        throw new IOException("文件数量、路径长度或容量超出限制。");
                                    total+=input.Length;
                                    packed.Write(nameBytes.Length);packed.Write(nameBytes);packed.Write(input.Length);
                                    input.CopyTo(gzip);
                                }
                            }
                            packed.Write(0);packed.Write(count);packed.Write(total);
                        }
                    }
                } finally { p.WaitForExit(); }
                Check(p);
            }
            File.Move(tmp,target);
        } finally { if(File.Exists(tmp)) File.Delete(tmp); }
    }
    static void Validate(string entry) {
        string[] parts=entry.Split('/');
        if(Skip.Contains(parts[0])||parts[0].Equals(".serein-version",StringComparison.OrdinalIgnoreCase))
            throw new InvalidDataException("备份含排除或保留的路径。");
        foreach(string part in parts) {
            if(part.Length==0 || part.EndsWith(".") || part.EndsWith(" ") || part.IndexOfAny(Path.GetInvalidFileNameChars())>=0 ||
               Regex.IsMatch(part,@"^(con|prn|aux|nul|com\d|lpt\d)(\.|$)",RegexOptions.IgnoreCase))throw new InvalidDataException();
        }
    }
    static void Unpack(Stream input,string stage,string entry,long size,byte[] block) {
        Validate(entry);
        string path=Path.GetFullPath(Path.Combine(stage,entry));
        if(!path.StartsWith(stage+"\\",StringComparison.OrdinalIgnoreCase))throw new InvalidDataException();
        Directory.CreateDirectory(Path.GetDirectoryName(path));
        using(var file=new FileStream(path,FileMode.CreateNew,FileAccess.Write)){
            while(size>0) {
                int n=input.Read(block,0,(int)Math.Min(block.Length,size));
                if(n<=0)throw new EndOfStreamException();
                file.Write(block,0,n);size-=n;
            }
        }
    }
    static void Legacy(Stream input,byte[] prefix,string stage) {
        using(var bytes=new MemoryStream()) {
            bytes.Write(prefix,0,prefix.Length);
            byte[] block=new byte[65536];int n;
            while((n=input.Read(block,0,block.Length))>0) {
                if(bytes.Length+n>LegacyLimit+32L*1024*1024)throw new InvalidDataException("旧版备份过大");
                bytes.Write(block,0,n);
            }
            bytes.Position=0;
            using(var zip=new ZipArchive(bytes,ZipArchiveMode.Read)){
                var version=zip.GetEntry(".serein-version");
                if(zip.Entries.Count>MaxFiles+1||version==null||version.Length>32)throw new InvalidDataException();
                using(var m=new StreamReader(version.Open()))if(m.ReadToEnd()!="3:162")throw new InvalidDataException("备份版本不兼容。");
                long total=0;
                foreach(var entry in zip.Entries){
                    if(entry==version)continue;
                    if(entry.Length<0||entry.Length>LegacyLimit-total)throw new InvalidDataException();
                    total+=entry.Length;
                    using(var src=entry.Open()){
                        Unpack(src,stage,entry.FullName,entry.Length,block);
                        if(src.ReadByte()!=-1)throw new InvalidDataException();
                    }
                }
            }
        }
    }
    static void ReadStream(Stream input,string stage) {
        using(var gzip=new GZipStream(input,CompressionMode.Decompress,true))
        using(var reader=new BinaryReader(gzip,Utf8,true)) {
            if(reader.ReadInt32()!=162)throw new InvalidDataException("Gecko 版本不兼容");
            long total=0;int count=0;
            var block=new byte[65536];
            while(true){
                int length=reader.ReadInt32();
                if(length==0)break;
                if(length<0||length>4096||++count>MaxFiles)throw new InvalidDataException();
                byte[] bytes=reader.ReadBytes(length);
                if(bytes.Length!=length)throw new EndOfStreamException();
                long size=reader.ReadInt64();
                if(size<0||size>Limit-total)throw new InvalidDataException();
                total+=size;
                Unpack(gzip,stage,Utf8.GetString(bytes),size,block);
            }
            if(reader.ReadInt32()!=count||reader.ReadInt64()!=total||gzip.ReadByte()!=-1)throw new InvalidDataException();
        }
        if(input.ReadByte()!=-1)throw new InvalidDataException();
    }
    static void Restore(string name,string key,string source) {
        string target=Profile(name);
        if(Directory.Exists(target)||File.Exists(target)) throw new IOException("请使用尚不存在的新资料名称。");
        if(new FileInfo(key).Length>8192 || !Regex.IsMatch(File.ReadAllText(key),@"\A(?:#[^\r\n]*\r?\n)*AGE-SECRET-KEY-(?:PQ-)?1[A-Z0-9]+\s*\z"))
            throw new InvalidDataException("仅支持原生 age 密钥。");
        string stage=Path.Combine(Root,".restore-"+Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(stage);
        try {
            using(var p=Start("age","-d -i "+Quote(key)+" "+Quote(source),false,true)) {
                try {
                    using(var input=p.StandardOutput.BaseStream)
                    using(var reader=new BinaryReader(input,Utf8,true)) {
                        byte[] prefix=reader.ReadBytes(Magic.Length);
                        // Older CP65001 saves have exactly one BOM before SEREIN4.
                        bool oldUtf8=prefix.Length==Magic.Length && prefix[0]==0xef && prefix[1]==0xbb && prefix[2]==0xbf;
                        if(oldUtf8){
                            Buffer.BlockCopy(prefix,3,prefix,0,Magic.Length-3);
                            for(int i=Magic.Length-3;i<Magic.Length;i++)prefix[i]=reader.ReadByte();
                        }
                        if(BitConverter.ToString(prefix)==BitConverter.ToString(Magic))ReadStream(input,stage);
                        else if(!oldUtf8&&prefix.Length==Magic.Length&&prefix[0]=='P'&&prefix[1]=='K')Legacy(input,prefix,stage);
                        else throw new InvalidDataException("不支持的备份格式");
                    }
                    // Do not publish the staging directory until age authenticates the final chunk.
                    Check(p);
                } finally { if(!p.HasExited){p.Kill();p.WaitForExit();} }
            }
            if(!File.Exists(Path.Combine(stage,"prefs.js")))throw new InvalidDataException("缺少浏览器设置");
            Directory.Move(stage,target);
        } finally {if(Directory.Exists(stage)) Directory.Delete(stage,true);}
    }
    static string Pick(bool save,string title,string ext) {
        using(FileDialog d=save?(FileDialog)new SaveFileDialog():new OpenFileDialog()){
            d.Title=title; d.Filter=ext+"|*."+ext;
            if(d.ShowDialog()!=DialogResult.OK) throw new OperationCanceledException();
            return d.FileName;
        }
    }
    [STAThread]
    static int Main(string[] a) {
        try {
            if(a.Length==0) {
                Console.WriteLine("Aurenza 离线备份 · 先关闭浏览器 · 新版上限 8 GiB，兼容旧版 3:162\n1  生成密钥（私钥为明文，请保存在独立安全位置）\n2  加密备份（只需 .pub 公钥）\n3  恢复自己创建的可信备份至新资料");
                string action=Console.ReadLine();
                if(action=="1") Keys(Pick(true,"保存私钥，公钥将保存到同目录并追加 .pub","key"));
                else if(action=="2"){
                    Console.WriteLine("要备份的资料名称（默认 Default）");
                    var name=Console.ReadLine();
                    Save(String.IsNullOrEmpty(name)?"Default":name,Pick(false,"选择公钥","pub"),Pick(true,"选择新备份文件","age"));
                } else if(action=="3"){
                    Console.WriteLine("请输入新的资料名称，恢复后用 Aurenza.exe --profile 名称 打开");
                    Restore(Console.ReadLine(),Pick(false,"选择私钥","key"),Pick(false,"仅打开自己创建且可信的备份","age"));
                } else return 1;
                MessageBox.Show("操作完成。","Aurenza");
            } else if(a.Length==2&&a[0]=="keygen") Keys(a[1]);
            else if(a.Length==4&&a[0]=="save") Save(a[1],a[2],a[3]);
            else if(a.Length==4&&a[0]=="restore") Restore(a[1],a[2],a[3]);
            else return 1;
            return 0;
        } catch(OperationCanceledException) {return 1;}
          catch(Exception e) { if(a.Length==0)MessageBox.Show(e.Message,"Aurenza");else Console.Error.WriteLine(e.Message);return 2; }
    }
}
