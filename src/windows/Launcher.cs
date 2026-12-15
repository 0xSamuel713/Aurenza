// SPDX-License-Identifier: MPL-2.0
using System;
using System.IO;
using System.Diagnostics;
using System.Windows.Forms;
using System.Reflection;
[assembly:AssemblyTitle("Aurenza")]
[assembly:AssemblyProduct("Aurenza")]
[assembly:AssemblyVersion("0.7.0.1")]
static class Launcher {
    [STAThread]
    static int Main(string[] args) {
        try {
            string name="Default";
            bool tor=args.Length==1 && args[0]=="--tor";
            bool isolated=tor || (args.Length==1 && args[0]=="--private");
            bool safe=args.Length==1 && args[0]=="--safe-mode";
            bool external=args.Length>0 && args[0]=="--open";
            string url=null;
            if(external){
                Uri u;
                if(args.Length!=2 || args[1].IndexOfAny(new[]{'"','\r','\n','\0'})>=0) return 2;
                if(Uri.TryCreate(args[1],UriKind.Absolute,out u) && (u.Scheme=="https" || u.Scheme=="http") && u.UserInfo.Length==0)
                    url=u.AbsoluteUri;
                else if(System.Text.RegularExpressions.Regex.IsMatch(args[1],@"\A[A-Za-z]:\\.+\.(?:html?|pdf)\z",System.Text.RegularExpressions.RegexOptions.IgnoreCase)
                        && File.Exists(args[1]))url=new Uri(Path.GetFullPath(args[1])).AbsoluteUri;
                else return 2;
            }
            if(!safe && !external && !isolated && args.Length!=0) {
                if(args.Length!=2 || args[0]!="--profile" ||
                   !System.Text.RegularExpressions.Regex.IsMatch(args[1],@"\A[A-Za-z0-9][A-Za-z0-9_-]{0,47}\z"))
                    throw new ArgumentException("Aurenza.exe --profile Name");
                name=args[1];
            }
            string runtime = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "runtime");
            string ini = Path.Combine(runtime,"browser","application.ini");
            string profile = Path.Combine(Storage.ProfileRoot,name);
            if(isolated)profile=Path.Combine(Path.GetDirectoryName(Path.GetDirectoryName(profile)),"Isolated",Guid.NewGuid().ToString("N"));
            if(!File.Exists(ini)) throw new FileNotFoundException(ini);
            Directory.CreateDirectory(profile);
            var start = new ProcessStartInfo(Path.Combine(runtime,"firefox.exe"),
                "-app \"" + ini + "\""+(isolated || name!="Default" || Storage.Portable ? " -no-remote" : "")+" -profile \"" + profile + "\"");
            if(safe)start.Arguments+=" -safe-mode";
            if(external)start.Arguments+=" -url \""+url+"\"";
            if(isolated){
                File.WriteAllText(Path.Combine(profile,"user.js"),"user_pref(\"browser.privatebrowsing.autostart\",true);\nuser_pref(\"browser.cache.disk.enable\",false);\nuser_pref(\"serein.isolated\",true);\nuser_pref(\"serein.statistics\",false);\n");
                if(tor)File.AppendAllText(Path.Combine(profile,"user.js"),
                    "user_pref(\"serein.tor\",true);\nuser_pref(\"serein.net.armed\",true);\nuser_pref(\"network.proxy.type\",1);\nuser_pref(\"network.proxy.socks\",\"127.0.0.1\");\nuser_pref(\"network.proxy.socks_port\",1);\nuser_pref(\"network.proxy.socks_remote_dns\",true);\nuser_pref(\"network.proxy.failover_direct\",false);\nuser_pref(\"network.proxy.no_proxies_on\",\"\");\nuser_pref(\"network.proxy.allow_hijacking_localhost\",true);\nuser_pref(\"network.http.http3.enable\",false);\nuser_pref(\"media.peerconnection.enabled\",false);\nuser_pref(\"serein.level\",3);\nuser_pref(\"extensions.enabledScopes\",0);\nuser_pref(\"browser.discovery.enabled\",false);\nuser_pref(\"network.captive-portal-service.enabled\",false);\nuser_pref(\"network.connectivity-service.enabled\",false);\n");
                start.Arguments+=" -wait-for-browser -private";
            }
            start.UseShellExecute=false;
            start.WorkingDirectory=runtime;
            start.EnvironmentVariables.Remove("MOZ_REMOTE_ALLOW_SYSTEM_ACCESS");
            start.EnvironmentVariables.Remove("MOZ_MARIONETTE");
            start.EnvironmentVariables["MOZ_CRASHREPORTER_DISABLE"]="1";
            using(var client=Process.Start(start)){
                if(isolated){
                    client.WaitForExit();
                    string ready=Path.Combine(profile,"serein-isolated.ready");
                    for(int i=0;i<120 && !File.Exists(ready);i++) System.Threading.Thread.Sleep(250);
                    if(!File.Exists(ready))throw new IOException("未确认独立会话启动，请在退出后检查 "+profile);
                    string guard=Path.Combine(profile,"parent.lock");
                    while(File.Exists(guard)){
                        try{using(File.Open(guard,FileMode.Open,FileAccess.ReadWrite,FileShare.None)){} break;}
                        catch(FileNotFoundException){break;}
                        catch(IOException){System.Threading.Thread.Sleep(500);}
                    }
                    for(int i=0;i<10;i++){
                        try{Directory.Delete(profile,true);return 0;}
                        catch(IOException){System.Threading.Thread.Sleep(500);}
                        catch(UnauthorizedAccessException){System.Threading.Thread.Sleep(500);}
                    }
                    throw new IOException("独立会话未完全移除，请在浏览器退出后检查 "+profile);
                }
            }
            return 0;
        } catch(Exception e) {
            MessageBox.Show(e.Message,"Aurenza",MessageBoxButtons.OK,MessageBoxIcon.Error);
            return 1;
        }
    }
}
