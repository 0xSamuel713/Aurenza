# Serein 0.2 · Phase 2 Development Report

2026-12-13，在 Windows 10 Home x64 10.0.19045、Ryzen 5 4600H、12 个逻辑处理器上验证。分支 `phase-2/native-shields` 基于 `546e12c`。此版本可以在本机运行，仍有未验收项。没有发布、部署服务或接入 Phase 3。

## 1. 已实现的功能

- **请求阶段**。父进程在 Gecko 的 `http-on-modify-request` 处理有网页上下文的 HTTP(S) 通道，结合来源站点、请求类型、同站关系、弹窗和重定向链决定是否取消下载。保留 Gecko 的防跟踪、Cookie 分区与阻断、URL 参数清理和安全浏览。Serein 的站点暂停不会关闭这些全局保护。
- **网页阶段**。通过 JSWindowActor 和用户样式表处理常见横幅、浮层、推广容器、特定平台广告位及部分空白占位。动态插入的节点自动匹配 CSS。强力模式在 YouTube 使用隔离的固定助手，监听播放器和按钮变化，仅尝试点击已显示且可用的跳过按钮。不执行订阅提供的代码，不修改视频流或播放器时钟。
- **原生入口**。HTTP(S) 地址栏右侧盾牌提供开关、标准、强力、自定义、按站策略、白名单、统计、与域名相关的部分手写规则、设置及刷新。故障报告仅复制本地模板。通过右键或盾牌选择顶层元素，预览、取消、保存、修改或撤销。规则保存后刷新原页面。
- **列表与语法**。安装包预编译 EasyList 和 EasyPrivacy，共 115,359 条网络规则，含 2,750 条独立弹窗规则。另有 24,150 条域名与选择器组合，仍会按保护等级和安全限制筛选。上述为各索引条目之和。支持部分 ABP 路径、域名、资源类型、第三方、域限制、例外、hosts、弹窗和元素语法。手写规则限 32,000 个 ASCII 字符，可导入、导出和去重。支持额外本地列表文件，最多 24 MiB。界面语言按钮可配置中文列表。
- **更新**。手动更新和自愿开启的每日更新使用固定 HTTPS 地址、不携带凭据、拒绝跳转，检查大小、编码、标题或来源标识、有效规则下限及规则数骤降，部分来源比较版本。ChromeWorker 编译后校验并原子替换本地缓存。更新失败保留有效版本。SHA-256 用于记录来源内容和检测缓存损坏，无法代替发布者签名。首次使用内置索引无需联网。
- **本地统计**。首页和设置提供今天、近 7 天、近 30 天、累计和各网站累计。广告和追踪按命中来源分类，脚本为交叉统计。被取消的重试可重复计数，纯样式隐藏不计数。每种资源最少 5 个、最多 200 个本次会话成功传输样本，按平均传输字节和请求耗时估算，包含非广告样本，有偏差，耗时相加不能视为页面实际提速。默认保存最多 93 个日期和 1,500 个网站的累计信息。请求审计按需开启，仅内存保存最近 150 条，不保存路径、查询或正文。隐私窗口不写入拦截统计与请求记录。
- **数据隔离**。Phase 2 的默认资料目录为 `%LOCALAPPDATA%\SereinPhase2\Profiles\Default`。原安装目录、个人资料和 Phase 1 工作区版本保留，不自动迁移。可用独立备份工具在关闭浏览器后操作可信备份。

## 2. 源码和文件

| 类别 | 文件 |
| --- | --- |
| 修改运行时 | `src/shield.rush`、`src/Serein.sys.mjs`、`src/SereinElementsChild.sys.mjs`、`src/SereinElementsParent.sys.mjs`、`src/defaults.json` |
| 新增引擎 | `src/shields/` 下的 `filters.mjs`、`worker.js`、`Lists.sys.mjs`、`Aliases.sys.mjs`、`Statistics.sys.mjs`、`ShieldsPanel.sys.mjs` |
| 界面 | 修改 `src/ui/home.html`、`home.js`、`home.css`，新增 `shields.js`、`shield.svg` |
| Windows | 修改 `src/windows/` 下的 `Launcher.cs`、`Setup.cs`、`Backup.cs` |
| 构建 | 修改 `tools/build.py`、`package.py`、`verify.py`，新增 `tools/shields/build.mjs`、`package.json`、`package-lock.json` |
| 测试 | 修改 `tests/driver.py`、`backup.py`、`policy.mjs`，新增 `shields.py`、`tabs.py`、`context.py`、`interaction.py`、`video.py`、`updates.py`、`dns.py`、`benchmark.py`、`controlled.py`、`paired.py`、`youtube.py`、`playback.py` |
| 说明和测量 | `README.md`、`NOTICE.md`、本报告及 [原始记录](bench/) |

## 3. Rush、Gecko 与依赖

沿用项目已固定的 Firefox 162.0 中文 x64 预编译运行时，在本地重建应用资源、启动入口、设置页和原生浏览器模块。保留 Gecko 和 SpiderMonkey，未使用 mach 从源码重编 xul.dll。Rush 0.1.0 的导出补丁、Wasm 和 Binaryen wasm2js 路径沿用第一阶段。新增 `api_features`、`api_network` 和 `api_alias` 决定模式位、放行与阻断优先级、第三方资源策略及 CNAME 查询条件。原生适配层只向 Rush 传整数和布尔值。Wasm 与静态 JS 的 ABI 和策略校验共通过 35,302 项。

Gecko 观察器、JSWindowActor、界面、缓存与后台编译使用特权 JS，索引匹配采用 [Ghostery adblocker](https://github.com/ghostery/adblocker) 2.20.3 的本地静态库，未安装其扩展或接入其服务。esbuild 0.27.4 用于打包。上游和规则条款见 [NOTICE](../NOTICE.md) 及应用内 Shields-LICENSES.txt。未做完整传递依赖安全审计。

## 4. 拦截和兼容性实测

- 回环服务器和不转发的代理核对真实请求。启用时广告与追踪目标均未到达代理，正常脚本到达。关闭后两个目标均到达。横幅、手动元素与正常内容显示符合开关状态。9 个标签同时打开，9 个正常脚本到达，目标脚本均未到达。测试还覆盖动态 iframe、弹窗专用条件、302 跨站跳转及移除 utm_source、fbclid 并保留 keep 参数。
- 地址栏面板、原生右键、隐藏预览、取消、保存、撤销、编辑、重启、白名单、恢复默认、隐私窗口、书签、Cookie、备份恢复、资料锁和安装包解压校验通过。强力模式下，本地表单 POST 后通过 303 和 HttpOnly Cookie 返回，下载文件与原文件逐字节一致。
- [更新实测](bench/updates.json) 中七个在线源全部成功，重启后七个缓存与下载内容摘要一致。手动触发到期检查后，两份默认列表自动更新成功。没有连续等待 24 小时。无效本地列表导入被拒绝，保留原缓存。Gecko DNS 缓存预热后，Wikipedia 和 Twitch 的规范名称均在第二次缓存查询读到。未验证真实伪装追踪端点。
- [YouTube 页面检查](bench/youtube.json) 覆盖首页、搜索、观看和 Shorts，强力模式分别记录 5、5、7、6 次网络阻断。采样时没有可见的指定广告容器或反拦截提示，不能推断广告原本存在。首次脚本直接播放被自动播放策略拒绝。改用真实浏览器点击后，[观看页测试](bench/playback.json) 中的公开短片 Me at the zoo 从头播放至 19.013 秒结束，播放器报告 284 帧。没有观察到广告状态、解码错误或持续卡住。仅一次未登录的短片样本。
- 本地 FFmpeg 无声 WebM 在播放前、中、后分别发起独立媒体请求，三次均由明确的自定义媒体规则阻断，关闭后对照媒体正常到达。验证了播放进度、暂停、320 到 640 像素宽度切换、字幕活动、全屏进出、跳转和播放结束。这项测试不验证 YouTube 实际插播。

[最终构建的三档实站对照](bench/paired.json) 使用独立临时资料，每次导航约 6 秒后读取目标域名的累计拦截。27 次导航均取得 HTTP 200，未记录引擎异常。页面内容和请求随时间变化，脚本可能重试。计数不等于广告个数，零次也无法证明网页没有广告。关闭时保留 Gecko 内置保护。

| 页面 | 关闭 | 标准 | 强力 |
| --- | ---: | ---: | ---: |
| YouTube 首页 | 0 | 4 | 5 |
| YouTube 搜索 | 0 | 4 | 5 |
| YouTube 观看 | 0 | 4 | 7 |
| The Guardian | 0 | 0 | 1 |
| Facebook | 0 | 0 | 5 |
| Instagram | 0 | 0 | 4 |
| TikTok | 0 | 9 | 7 |
| Twitch | 0 | 7 | 8 |
| Dailymotion | 0 | 11 | 10 |
| 合计 | 0 | 39 | 52 |

## 5. 性能与浏览器对照

使用临时资料、无头窗口、禁用自动播放，逐个打开 11 个公开页面。Firefox 加 uBlock Origin 在 Facebook 未取得 HTTP 页面结果。以下中位数仅取四组共同取得 HTTP 200 且 loadEventEnd 大于零的 10 个页面。原始数据分别见各行链接。该单轮对照在开发过程中测量，之后增加了弹窗专用索引和跨列表例外处理。最终构建另测了三档站点请求。

| 浏览器 | 加载中位数 ms | 进程树 RSS MiB | CPU 秒 | 估算整机 CPU 占比 | 受控目标未达代理 |
| --- | ---: | ---: | ---: | ---: | ---: |
| [Firefox 162.0](bench/firefox.json) | 1055 | 1281.85 | 2.843 | 12.5% | 2/10 |
| [Firefox 加 uBO 1.77.4](bench/ubo.json) | 1135.5 | 1505.1 | 4.656 | 16.0% | 10/10 |
| [Brave 159.1.101.63](bench/brave.json) | 1404.5 | 1439.9 | 2.648 | 11.0% | 2/10 |
| [Serein 标准](bench/serein.json) | 1159.5 | 1099.8 | 2.992 | 12.0% | 10/10 |

测量读取 Navigation Timing 的 loadEventEnd，采样完成后再等约 1 秒读取进程树。RSS 相加可能重复计算共享页。CPU 秒按进程树用户态和内核态累计差计算，进程退出会导致偏低。CPU 占比按每页 CPU 秒除以观察秒数和 12 个逻辑处理器计算再取中位数。网络、后台组件启动、站点差异和首次访问会影响结果。部分页面采样时正文尚未加载。无法凭这次结果排序或证明提速。

[受控对照](bench/controlled.json) 使用 10 个已知广告或跟踪域名的脚本 URL 和 1 个正常脚本。代理只返回本地内容，四组正常脚本均到达。Serein 记录 6 次广告和 4 次追踪决策。其他组的请求缺失无法唯一归因于拦截器。Brave 使用全新临时资料，未确认其组件列表下载就绪。此列仅适用于这组输入，不能外推为真实网站广告拦截率。

## 6. 已知限制

- 网络观察器仅覆盖带网页上下文的 HTTP(S) 请求。Gecko 内部、无浏览上下文的后台请求以及其他传输方式可能绕过。站点暂停后，之前加载的样式需刷新才能解除。弹窗请求取消后可能留下空白标签。
- 域名加路径锚点可能无法匹配含显式非默认端口的网址。可使用路径加类型和域条件。未完整支持复杂正则、程序化选择器、脚本库、重写、复合弹窗条件或所有例外语义。重复项在各列表内部清理，跨列表仍可能有重复索引。统计按一次取消计数。
- 仅检查 Gecko 已有 DNS 缓存，初次请求、没有规范名称的记录及隐私窗口均可能漏检。以隔离为优先，不主动发出额外 DNS 请求。元素选择器限顶层文档，动态 ID 或页面结构变化会使规则失效。
- 请求判断、索引反序列化和部分缓存处理仍在父进程主线程。大型列表可能带来内存和启动成本，独立订阅恢复完成前有过滤空窗。自定义脚本和框架全拦截可能影响登录、验证码及正常内容。站点统计会在本机留下域名记录。

## 7. 尚未验收

未证明 YouTube 真实前贴、中插、后贴、Shorts 广告或反拦截提示能够稳定消除。无法可靠分离同流服务端拼接广告。真实长视频、清晰度自适应、字幕、全屏和不同账号、地区、A/B 测试分支仍需验证。Facebook、Instagram、TikTok、Twitch、Dailymotion 只做公开页面观察，未验证登录后信息流和直播广告。没有以真实身份登录、付款或操作第三方验证码。未支持任意远端自定义 URL、完整地区映射或无条件自动更新。Windows 11、长时间压力、正式安全审计、软件签名与独立安全更新均未验收。

## 8. 本地运行与复现

打开项目的 `dist\Phase2\Serein\Serein.exe`。保持 runtime 与相邻文件完整。也可使用未签名的 `dist\Phase2\Serein-0.2-win64-Setup.exe`。该安装包已执行临时目录解压、逐文件 SHA-256 对比和拒绝覆盖测试。未改动系统默认浏览器。已通过桌面启动器打开窗口并核实首页、标准防护、遥测关闭和数据中心。此轮安装包 SHA-256 为 `f31d23ea44de19f2611246d0d903f57ab0db812a881a03ee079e1809dfb3d55e`。

编译前关闭此版本，使用 [README](../README.md) 中的 Windows 依赖，包括 FFmpeg 和带 Pillow 的 Python 3.12。先准备工具链，再运行编译、回归和打包。已经准备好依赖时可跳过第一条。

```powershell
python -X utf8 tools/prepare.py
python -X utf8 tools/verify.py
```

只生成运行目录使用 `python -X utf8 tools/build.py`。以下为可选联网验证，会访问公开页面、规则源和 Mozilla 扩展下载服务，写入或覆盖对应测量 JSON。对照测试需本机装有 Brave。所有浏览器自动化使用临时资料。

```powershell
python -m pip install --target .build/benchdeps psutil==7.2.2 websocket-client==1.9.2
python -X utf8 tests/updates.py
python -X utf8 tests/dns.py
python -X utf8 tests/benchmark.py firefox ubo brave serein
python -X utf8 tests/controlled.py
python -X utf8 tests/paired.py
python -X utf8 tests/youtube.py
python -X utf8 tests/playback.py
```
