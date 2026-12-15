"""Run serially because each test writes the latest Gecko diagnostic log."""
import sys, subprocess, pathlib, os
root=pathlib.Path(__file__).resolve().parents[1]
import shutil
test_tools=root/'.build/wallet-tests'
test_tools.mkdir(parents=True,exist_ok=True)
spec=root/'tools/wallet-tests'
if not (test_tools/'node_modules/solc').exists() or not (test_tools/'package-lock.json').exists() or (spec/'package-lock.json').read_bytes()!=(test_tools/'package-lock.json').read_bytes():
    for name in ['package.json','package-lock.json']:shutil.copy(spec/name,test_tools)
    subprocess.run([shutil.which('npm.cmd'),'ci','--ignore-scripts','--no-audit','--no-fund'],cwd=test_tools,check=True)
for script in [
    "tools/build.py", "tests/subscriptions.py", "tests/network.py", "tests/ui.py",
    "tests/data.py", "tests/backup.py", "tests/shields.py", "tests/tabs.py",
    "tests/context.py", "tests/interaction.py", "tests/video.py",
    "tests/keys.py", "tests/center.py", "tests/sync.py", "tests/privacy.py", "tests/peer.py",
    "tests/wallet.py","tests/provider.py","tests/wallet_io.py","tests/wallet_ui.py",
    "tests/wallet_crash.py","tests/ai.py","tests/ai_ui.py","tests/ai_guard.py",
    "tests/tunnel.py","tests/routes.py","tests/routing_integration.py","tests/tor_local.py","tests/repairs.py","tests/phase062.py","tests/brand.py","tests/support.py","tests/sleep.py","tools/package.py",
]:
    print("Running",script,flush=True)
    subprocess.run([sys.executable,"-X","utf8",root/script],cwd=root,check=True)
print("All local tests completed")

