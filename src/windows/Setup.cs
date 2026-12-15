// SPDX-License-Identifier: MPL-2.0
using System;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Diagnostics;
using System.Windows.Forms;
[assembly:AssemblyTitle("Aurenza Local Setup")]
[assembly:AssemblyProduct("Aurenza")]
[assembly:AssemblyVersion("0.6.3.0")]
static class Setup {
    [STAThread]
    static int Main(string[] args) {
        bool extract = args.Length==2 && args[0]=="--extract";
        try {
            string dest=extract?Path.GetFullPath(args[1]):Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Programs","Aurenza 0.6.3");
            if (!extract && MessageBox.Show("安装本地开发版到\n"+dest+
                "\n\n此版本未签名，暂不支持自动安全更新。请勿用于敏感业务。\n不会更改默认浏览器。继续吗？",
                "Aurenza 0.6.3 · Windows x64",MessageBoxButtons.OKCancel,MessageBoxIcon.Information)!=DialogResult.OK) return 0;
            if(Directory.Exists(dest)||File.Exists(dest)) throw new IOException("目标已存在，未覆盖文件。\n"+dest);
            string stage=dest+"-"+Guid.NewGuid().ToString("N");
            Directory.CreateDirectory(stage);
            string prefix=Path.GetFullPath(stage)+Path.DirectorySeparatorChar;
            using(var stream=Assembly.GetExecutingAssembly().GetManifestResourceStream("payload"))
            using(var zip=new ZipArchive(stream,ZipArchiveMode.Read)) {
                foreach(var entry in zip.Entries) {
                    string path=Path.GetFullPath(Path.Combine(stage,entry.FullName));
                    if(!path.StartsWith(prefix,StringComparison.OrdinalIgnoreCase)) throw new InvalidDataException();
                    Directory.CreateDirectory(Path.GetDirectoryName(path));
                    using(var src=entry.Open())
                    using(var file=new FileStream(path,FileMode.CreateNew,FileAccess.Write)) src.CopyTo(file);
                }
            }
            if(!File.Exists(Path.Combine(stage,"Aurenza.exe"))) throw new InvalidDataException();
            Directory.Move(stage,dest);
            if(!extract) {
                string exe=Path.Combine(dest,"Aurenza.exe");
                string link=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs),"Aurenza 0.6.3.lnk");
                if(!File.Exists(link)){
                    ShellIdentity.CreateLink(link,exe);
                }
                if(MessageBox.Show("安装完成。现在启动 Aurenza 吗？","Aurenza",MessageBoxButtons.YesNo)==DialogResult.Yes)
                    Process.Start(exe);
            }
            return 0;
        } catch(Exception e) {
            if(!extract) MessageBox.Show(e.Message,"Aurenza",MessageBoxButtons.OK,MessageBoxIcon.Error);
            return 1;
        }
    }
}
