"""Current-user MSI + small Windows Installer frontend. No elevated custom actions."""
from build import ROOT,OUT,SRC,TMP,sp,zipfile
from prepare import fetch
import hashlib,uuid,xml.etree.ElementTree as ET
VERSION="0.7.0-rc.1"
NAME='Aurenza-'+VERSION+'-win64'
def build_msi(compile_exe):
    tools=TMP/'wix314'
    wix=fetch('wix314.zip','https://github.com/wixtoolset/wix3/releases/download/wix3141rtm/wix314-binaries.zip',
              '6ac824e1642d6f7277d0ed7ea09411a508f6116ba6fae0aa5f2c7daa2ff43d31')
    with zipfile.ZipFile(wix) as z:z.extractall(tools)
    # Relative paths avoid the WiX 3 code page limitation on non-ASCII workspaces.
    root=ET.Element('Wix',xmlns='http://schemas.microsoft.com/wix/2006/wi')
    tag=ET.SubElement
    product=tag(root,'Product',Name='Aurenza RC',Language='1033',Manufacturer='Aurenza',
                Version='0.7.1',Id='*',UpgradeCode='78D8EB58-E858-43F2-A812-AC93053D67D2')
    tag(product,'Package',InstallerVersion='500',Compressed='yes',InstallScope='perUser',Platform='x64')
    tag(product,'MajorUpgrade',Schedule='afterInstallInitialize',AllowSameVersionUpgrades='yes',
        DowngradeErrorMessage='A newer Aurenza RC build is installed.')
    tag(product,'Media',Id='1',Cabinet='aurenza.cab',EmbedCab='yes',CompressionLevel='mszip')
    folder=tag(product,'Property',Id='INSTALLDIR',Secure='yes')
    tag(folder,'RegistrySearch',Id='PreviousPath',Root='HKCU',Key=r'Software\Aurenza\RC',Name='InstallDir',Type='raw',Win64='yes')
    tag(product,'Property',Id='ARPNOMODIFY',Value='1')
    tag(product,'Property',Id='ARPPRODUCTICON',Value='Aurenza.ico')
    tag(product,'Icon',Id='Aurenza.ico',SourceFile='dist/Phase7/Aurenza/Aurenza.ico')
    top=tag(product,'Directory',Id='TARGETDIR',Name='SourceDir')
    local=tag(top,'Directory',Id='LocalAppDataFolder')
    programs=tag(local,'Directory',Id='UserPrograms',Name='Programs')
    install=tag(programs,'Directory',Id='INSTALLDIR',Name='Aurenza RC')
    feature=tag(product,'Feature',Id='Browser',Level='1',Title='Aurenza')
    def component(directory,key):
        c=tag(directory,'Component',Id=key,Guid=str(uuid.uuid5(uuid.NAMESPACE_URL,"aurenza-rc/"+key)),Win64='yes')
        tag(feature,'ComponentRef',Id=key)
        tag(c,'RegistryValue',Root='HKCU',Key=r'Software\Aurenza\RC\Components',Name=key,Type='integer',Value='1',KeyPath='yes')
        return c
    def key(p):return hashlib.sha256(p.relative_to(OUT).as_posix().encode()).hexdigest()[:24]
    def files(folder,parent):
        for p in sorted(folder.iterdir()):
            if p.is_symlink() or p.is_junction() or p.name in ('portable.flag','Data'):raise ValueError(p)
            k=key(p)
            if p.is_dir():
                sub=tag(parent,'Directory',Id='D'+k,Name=p.name)
                files(p,sub)
            else:
                c=component(parent,'C'+k)
                tag(c,'File',Id='Launcher' if p==OUT/'Aurenza.exe' else 'F'+k,
                    Name=p.name,Source=p.relative_to(ROOT).as_posix(),Checksum='yes' if p.suffix=='.exe' else 'no')
    files(OUT,install)
    for location,cond in [('DesktopFolder','ADDDESKTOP=1'),('ProgramMenuFolder','NOT SKIPMENU')]:
        c=component(tag(top,'Directory',Id=location),location+'Link')
        tag(c,'Condition').text=cond
        tag(c,'Shortcut',Id=location+'Shortcut',Name='Aurenza RC',Target='[#Launcher]',WorkingDirectory='INSTALLDIR',Icon='Aurenza.ico')
    c=component(install,'Shell')
    def reg(key,name,value):
        tag(c,'RegistryValue',Root='HKCU',Key='Software\\'+key,**({'Name':name} if name else {}),Value=value,Type='string')
    cap=r'Aurenza\RC\Capabilities'
    reg(r'Aurenza\RC','InstallDir','[INSTALLDIR]')
    reg('RegisteredApplications','Aurenza RC','Software\\'+cap)
    reg(cap,'ApplicationName','Aurenza RC')
    reg(cap,'ApplicationDescription','Aurenza local test browser')
    reg(cap,'ApplicationIcon','[#Launcher],0')
    for ext in ['.htm','.html','.pdf','http','https']:
        protocol=not ext.startswith('.')
        ident='AurenzaRC.'+ext.lstrip('.')
        reg(cap+('\\URLAssociations' if protocol else '\\FileAssociations'),ext,ident)
        proto='Classes\\'+ident
        reg(proto,None,'Aurenza RC '+ext)
        if protocol:reg(proto,'URL Protocol','')
        reg(proto+r'\DefaultIcon',None,'[#Launcher],0')
        reg(proto+r'\shell\open\command',None,'"[#Launcher]" --open "%1"')
    source='.build/aurenza.wxs'
    ET.ElementTree(root).write(ROOT/source,encoding='utf-8',xml_declaration=True)
    msi=OUT.parent/(NAME+'.msi')
    sp.run([tools/'candle.exe','-nologo','-arch','x64','-out','.build/aurenza.wixobj',source],cwd=ROOT,check=True)
    sp.run([tools/'light.exe','-nologo','-spdb','-sval','-out',msi.relative_to(ROOT),'.build/aurenza.wixobj'],cwd=ROOT,check=True)
    setup=msi.with_name(NAME+'-Setup.exe')
    code=TMP/'Payload.cs'
    code.write_text('static class Payload {public const string Hash="'+digest(msi).upper()+'";}')
    compile_exe('Setup.cs',setup,'/r:System.Drawing.dll','/resource:'+str(msi)+',payload',code)
    for file in [msi,setup]:checksum(file)
def digest(file):
    with file.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def checksum(file):
    file.with_name(file.name+'.sha256').write_text(digest(file)+'  '+file.name+'\n')
    print(file.name,file.stat().st_size,digest(file))
