"""Explicit, read-only check for drift. No profile data or background scheduling."""
from prepare import ROOT, ENGINE
import json, re, subprocess, sys, hashlib
def get(url):
    return subprocess.check_output(["curl.exe","-fsSL","--proto","=https","--max-time","45",url])
current=json.loads(get("https://product-details.mozilla.org/1.0/firefox_versions.json"))["LATEST_FIREFOX_VERSION"]
local=re.search(r"(?m)^Version=(.+)$",(ENGINE/"application.ini").read_text())[1]
print("Firefox packaged / upstream:",local,current)
for name in ["easylist","easyprivacy"]:
    path=ROOT/"filters"/(name+".txt")
    upstream=get("https://easylist.to/easylist/"+name+".txt")
    def version(data): return re.search(rb"! Version: (\d+)",data)[1].decode()
    print(name,"packaged / upstream:",version(path.read_bytes()),version(upstream),"upstream SHA256",hashlib.sha256(upstream).hexdigest())
if current!=local:
    sys.exit("New Firefox release: review patches, update the verified artifact pin, rebuild and retest.")
