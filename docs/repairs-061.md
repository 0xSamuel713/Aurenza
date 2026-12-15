# Serein 0.6.1 · Phase 1–6 修复与复测

2026 年 12 月 15 日，Windows x64 本地开发版。分支 `codex/phase-1-6-repairs`，起点 `fd05b45`。保留 0.6.0 输出，未修改已有用户资料。未上线、未签名、未进入 Phase 7。旧报告描述各自的原始版本，冲突处以本次验证为准。

## 本轮交付和边界

| 阶段 | 这次的修复与验证 | 尚未完成或未验收 |
|---|---|---|
| 1 浏览器 | 首页支持本地 PNG/JPEG 更换、重启保留和清除背景，重编码为 JPEG，数据中心列出副本。查存档要求完整网址，去掉查询与片段，确认后才能跳转。测试了敏感输入拒绝、预览、取消和隐私窗口隐藏。 | 未验证 Wayback 远程存档可用性。完整 Mozilla 源码构建、签名自动更新、独立搜索索引、各浏览器导入、全套标签与硬解兼容性、其他平台尚待完成。 |
| 2 Shields | 同一列表保留上一份不同且校验通过的磁盘索引。测试手动回退、重复更新、更新失败、重启后修复损坏缓存、两份损坏时拒绝、重置。YouTube 新增 let、const、直接赋值、window 属性、方括号赋值及 reel 包装，校验 JSON 和分块边界。 | 首次内置列表更新没有上一个磁盘版。回退不暂停自动更新。摘要不能认证发布者。启动载入有延迟，复杂脚本规则、全量语法、CNAME 首次解析、各平台登录后广告和同流广告未解决。 |
| 3 资料 | 备份改为边读文件边压缩并通过管道交给 age。恢复在临时目录完成条目、总量、版本和 age 验证后再移入新资料。513 MiB 加真实临时 Gecko 资料逐文件比对并重启成功。兼容原 3:162 ZIP，拒绝越界路径、夹带独立敏感目录、截断、错误版本和覆盖已有资料。 | 新包上限 8 GiB 和 99,999 个文件，未实测上限。旧包仍限 512 MiB。旧程序不能读新包。断电可能留下明文临时目录。在用资料整体加密、跨机器密码迁移、后台双向同步、完整权限控制和安全擦除未完成。 |
| 4 钱包 | 可单独移除一个钱包及其所有派生账户。绑定所选组、会话及账户数，重新验证密码，确认两次，写入成功后锁库并清空授权。验证错密、过期选择、取消、重启保留其他钱包、最后一组移除。 | 共享交易历史、链上记录和旧备份保留。仅限本地 31337 测试链签名。没有主网签名、完整多链交易、WalletConnect、硬件钱包、完整域名解析、DEX、NFT 市场或独立安全审计。请勿放入真实资产。 |
| 5 助手 | 对话、知识、连接达到 80、200、16 条时拒绝新增，允许更新。保存独立对话快照，自动保存失败时保留回答和完成记录。工作线程两遍扫描，实测检索到第 5500 个片段之后的条目。Windows 子进程显式消费日志管道。 | 仍为关键词检索。词频表对非查询词设容量限制。未下载模型、未做真实生成推理、未调用商业服务。没有完整向量索引、OCR、语音、推理沙盒、多步代理或模型全生命周期管理。 |
| 6 网络 | 修复中文目录 Tor 读取配置失败，改为通过标准输入传固定配置。断网控制端认证成功，结束控制进程后回环请求仍被阻止。复现并修复解除路由锁时恢复旧 WebRTC 值的问题。Rush 根据最新隐私等级、例外和锁定状态计算权限。 | 限浏览器范围。公网 Tor、跨地区 VPN、DNS 全流量抓包未验证。无系统级防火墙或断网保护、OpenVPN、IKEv2、多跳、DoT/DoQ、Tor 桥和 Private Talk。未修改 Windows 网络配置。 |

## 验证依据

`tools/verify.py` 串行通过 28 个本地测试脚本，并验证安装包解压文件与构建目录逐个哈希相符、拒绝覆盖已有目录。另用 `Repair061` 新资料实际启动最终窗口，系统报告窗口正常响应。工作区内的[验收记录](bench/verification-0.6.1.json)列出脚本和安装包摘要，该记录在打包后生成。

- 采用项目固定的 Firefox 162.0 中文 Windows x64 二进制。校验原厂安装包 SHA-256 和 Mozilla Authenticode 签名，保留 Gecko 与 SpiderMonkey。重编 Rush 到 Wasm 并转换成静态 JS，执行 39,534 次策略及 ABI 对照。编译 C# 启动器、备份程序、安装器及 Go 网络助手，组装 Gecko 模块。没有通过 mach 从头编译 Gecko。
- [YouTube 实页原始计数](bench/watch-metadata-061.json)覆盖用户指定的 QCB3xDd8LRo。禁止自动播放、页面脚本和子资源，只读三次 HTML 的播放器初始数据。关闭过滤时有 1 个广告位和广告心跳，标准与增强模式各修改 1 次响应，广告位均为 0，心跳字段均为空。三次都保留流信息和两条字幕轨。页面响应可能变化。不能据此估算整片广告拦截率。静音本地 WebM 单独测试播放前、中、后广告请求、字幕、清晰度切换、全屏、跳转及结束。
- [请求对照](bench/controlled061.json)在不转发的本机 HTTP 代理上测量 10 个指定广告或跟踪脚本。四份新资料中的普通脚本都成功送达。没到达代理的脚本数为 Serein 10、Firefox 162.0 加 uBlock Origin 1.77.4 为 10、Firefox 162.0 原版 2、Brave 159.1.101.63 为 2。首轮 Serein 的普通脚本也未到达，已作废。复测在初始化之后仅为 Gecko 临时测试资料关闭 HTTPS-Only 与 HTTPS-First。未改变产品默认值。不同浏览器的预装列表、冷启动和内置策略不同，这项测试不能代表综合拦截率。
- [备份对比](bench/backup061.json)使用一份新 Gecko 资料加 96 MiB 随机文件，旧版然后新版各一次，其他回归测试同时运行。约每 15 毫秒采集进程树 RSS，包含 age，共享页可能重复计算。采样峰值非系统精确高水位。备份从 203.7 降到 38.4 MiB，耗时 4129 和 4053 毫秒。恢复从 256.1 降到 37.2 MiB，耗时从 572 增到 990 毫秒。不能外推日常速度。
- [网络测量](bench/network061.json)使用本地 WireGuard 对端，观察握手用时 153.75 毫秒，预热一次后串行 30 次 HTTP 请求，中位 2.33 毫秒，P95 为 5.309 毫秒。1000 条后缀规则下查询 10 万次，命中 5 万次，耗时约 77 毫秒。仅反映该机本次局部测量。另见[实际隐私等级结果](bench/privacy061.json)。
- 用真实 Windows 启动器并行打开独立隐私窗口及禁网 Tor 窗口，核对实际控制文件，关闭第一个窗口时另一个资料仍存在，全部退出后两份临时资料均清理。

## 主要改动

- 策略与路由涉及 src/shield.rush、src/privacy/Privacy.sys.mjs、src/network/NetGuard.sys.mjs 和 src/tunnel/tor_windows.go。
- 首页与过滤涉及 src/ui/home.html、home.css、home.js、wallpaper.js、shields.js、src/privacy/Data.sys.mjs、src/shields/Lists.sys.mjs 和 VideoData.sys.mjs。
- 资料与钱包涉及 src/windows/Backup.cs、Launcher.cs、Setup.cs、src/wallet/worker.mjs、Wallet.sys.mjs、src/ui/wallet.html 和 wallet.js。
- 助手涉及 src/ai/Assistant.sys.mjs、Engine.sys.mjs、Local.sys.mjs、LocalWorker.js、src/ui/ai.html 和 ai.js。
- 构建和测试涉及 tools/build.py、package.py、verify.py，以及 tests 下的策略、播放器、备份、本地路由、兼容性、基准和跨阶段回归。未新增浏览器运行时依赖。

## 在项目根目录复测

有准备好的工具链时，使用以下命令。初次准备见 [README](../README.md)。运行前退出从同一个程序目录启动的进程。手动基准使用项目已有的 .build/benchdeps，浏览器对照另需本机 Brave 与缓存的 uBO。在线 HTML 测试单独执行，未纳入日常离线回归。

```powershell
python -X utf8 tools/verify.py
.\tests\isolated.ps1
python -X utf8 tests/backup_bench.py
python -X utf8 tests/network_bench.py
python -X utf8 tests/controlled.py
python -X utf8 tests/watch_metadata.py
.\dist\Phase6.1\Serein\Serein.exe --profile Repair061
```

便携目录为 dist/Phase6.1/Serein，安装程序为 dist/Phase6.1/Serein-0.6.1-win64-Setup.exe。直接启动 Serein.exe 不指定资料会沿用已有的 Default。新旧程序不要同时打开同一资料。
