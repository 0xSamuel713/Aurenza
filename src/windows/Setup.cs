// SPDX-License-Identifier: MPL-2.0
using System;
using System.IO;
using System.Reflection;
using System.Diagnostics;
using System.Windows.Forms;
using System.Security.Cryptography;
[assembly:AssemblyTitle("Aurenza Local Setup")]
[assembly:AssemblyProduct("Aurenza")]
[assembly:AssemblyVersion("0.7.0.1")]
static class Setup {
    [STAThread]
    static int Main(string[] args) {
        bool silent=Array.IndexOf(args,"--silent")>=0;
        try {
            bool desktop=false, uninstall=false, menu=true;
            string dest=null;
            for(int i=0;i<args.Length;i++){
                switch(args[i]){
                  case "--silent":break;
                  case "--desktop":desktop=true;break;
                  case "--no-menu":menu=false;break;
                  case "--uninstall":uninstall=true;break;
                  case "--dir":dest=Path.GetFullPath(args[++i]);break;
                  default:return 2;
                }
            }
            if(!silent){
                if(uninstall){
                    if(MessageBox.Show("卸载 Aurenza RC 并保留个人资料？","Aurenza",MessageBoxButtons.OKCancel)!=DialogResult.OK)return 0;
                }else{
                    using(var form=new Form{Text="Aurenza 0.7.0 RC 1 · x64",Width=540,Height=295,
                        StartPosition=FormStartPosition.CenterScreen,FormBorderStyle=FormBorderStyle.FixedDialog,MaximizeBox=false}){
                        var path=new TextBox{Left=20,Top=84,Width=388,Text=dest??Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Programs","Aurenza RC")};
                        var browse=new Button{Left=419,Top=82,Text="浏览…"};
                        browse.Click+=delegate{using(var f=new FolderBrowserDialog()){
                            if(f.ShowDialog()==DialogResult.OK)path.Text=Path.Combine(f.SelectedPath,"Aurenza RC");}};
                        var icon=new CheckBox{Left=20,Top=123,Width=220,Text="创建桌面快捷方式",Checked=desktop};
                        var start=new CheckBox{Left=20,Top=153,Width=220,Text="创建开始菜单快捷方式",Checked=menu};
                        var ok=new Button{Left=327,Top=202,Text="安装",DialogResult=DialogResult.OK};
                        var cancel=new Button{Left=419,Top=202,Text="取消",DialogResult=DialogResult.Cancel};
                        form.Controls.AddRange(new Control[]{new Label{Left=20,Top=16,Width=480,Height=62,
                            Text="仅供本地测试。未签名，无自动安全更新，请勿存放真实资产。\n请先退出浏览器。安装后可在系统设置自行选择默认应用。\n安装目录"},path,browse,icon,start,ok,cancel});
                        form.CancelButton=cancel;
                        if(form.ShowDialog()!=DialogResult.OK)return 0;
                        dest=Path.GetFullPath(path.Text);desktop=icon.Checked;menu=start.Checked;
                    }
                }
            }
            if(dest!=null){
                dest=dest.TrimEnd('\\');
                if(dest.Length<4||dest.Length>135||dest.StartsWith(@"\\")||dest.IndexOfAny(new[]{'"','\n','\r'})>=0||File.Exists(dest))return 2;
                if(!uninstall&&Directory.Exists(dest)&&Directory.GetFileSystemEntries(dest).Length!=0&&
                    !File.Exists(Path.Combine(dest,"aurenza-rc.install")))throw new IOException("请使用新目录，或选择已有的 Aurenza RC 安装目录。");
            }
            string tmp=Path.Combine(Path.GetTempPath(),"Aurenza-"+Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(tmp);
            string file=Path.Combine(tmp,"Aurenza.msi");
            try{
                using(var input=Assembly.GetExecutingAssembly().GetManifestResourceStream("payload"))
                using(var output=new FileStream(file,FileMode.CreateNew,FileAccess.ReadWrite,FileShare.Read)){
                    input.CopyTo(output);output.Flush();output.Position=0;
                    using(var hash=SHA256.Create())
                        if(BitConverter.ToString(hash.ComputeHash(output)).Replace("-","")!=Payload.Hash)throw new InvalidDataException();
                }
                string flags=(uninstall?"/x":"/i")+" \""+file+"\" /norestart "+(silent?"/qn":"/passive");
                if(!uninstall)flags+=(desktop?" ADDDESKTOP=1":"")+(menu?"":" SKIPMENU=1")+(dest==null?"":" INSTALLDIR=\""+dest+"\"");
                using(var process=Process.Start(new ProcessStartInfo(Path.Combine(Environment.SystemDirectory,"msiexec.exe"),flags){UseShellExecute=false})){
                    process.WaitForExit();
                    int code=process.ExitCode;
                    if(!silent&&code!=0)MessageBox.Show("Windows Installer 返回代码 "+code,"Aurenza");
                    return code;
                }
            }finally{File.Delete(file);Directory.Delete(tmp);}
        }catch(Exception e){
            if(!silent)MessageBox.Show(e.Message,"Aurenza",MessageBoxButtons.OK,MessageBoxIcon.Error);
            return 1;
        }
    }
}
