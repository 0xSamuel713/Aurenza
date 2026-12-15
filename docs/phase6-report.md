# Serein 0.6.0 · Phase 6 开发与测试报告

2026 年 12 月 15 日，Windows x64 本地测试版。分支 `codex/phase-6-network`，从 `9526afe` 继续开发。交付状态为浏览器范围的首个可运行版本。未部署公网服务、未购买 VPN、未改系统路由、DNS 或防火墙，未进入 Phase 7。

**使用边界**　WireGuard 已在两个真实本地对端之间传输浏览器请求。保护范围是支持代理及请求观察的 Gecko 通道。没有 Windows 系统级强制断网保护。Tor 按用户要求只进行了禁止联网的本地测试。没有运行公网 Tor 连接、外部 IP 查询或洋葱站点测试。

## 1　已完成的功能

| 阶段 | 本次交付 |
| --- | --- |
| 6.1 | Windows 非特权原生子进程、单对端 WireGuard、加密导入、移除和收藏，显示握手、双向字节、隧道速率和活动 TCP 数 |
| 6.2 | 浏览器路由锁、崩溃恢复、自动重试开关、按请求主机分流、出站规则和临时拒绝 |
| 6.3 | 独立临时资料、Tor 官方守护进程、控制认证、默认禁止联网、进程退出阻断与清理 |
| 6.4 | 系统 DNS、严格 DoH、缓存清理、代理列表、路由判定、手动授权外部 IP 检查代码 |
| 6.5 | 资料级网络配置、限时元数据记录、搜索筛选、四档出站策略。多跳未开放 |
| 6.6 | 工具栏、首页、设置与数据中心入口，钱包及 AI 本地回环集成。会议功能未交付 |
| 6.7 | Windows 本机编译、完整旧版回归、阶段网络路径和故障测试、性能测量、安装包解包比对 |

## 2　新增及修改文件

- 网络核心为 `src/network/NetGuard.sys.mjs`、`src/network/Routes.sys.mjs`、`src/shield.rush`、`src/Serein.sys.mjs`。
- 原生进程和对端为 `src/tunnel/main.go`、`tor_windows.go`、`peer_test.go`、`go.mod` 和 `go.sum`。
- 界面为 `src/ui/net.html`、`net.css`、`net.js`、`net.svg`、`home.html`。资料整合涉及 `src/privacy/Data.sys.mjs`、`Privacy.sys.mjs`、`src/defaults.json`。
- Windows 与构建为 `src/windows/{Launcher,Backup,Setup}.cs`、`tools/{build,package,network_build,verify}.py`、`README.md`、`NOTICE.md`。
- 测试为 `tests/{tunnel,routes,routing_integration,tor_local,network_bench,backup,driver,privacy,watch_compare}.py`、`tests/policy.mjs`、`tests/isolated.ps1`。原始记录见 [网络基准](bench/network6.json) 和 [隐私回归](bench/privacy6.json)。

## 3　Rush 模块

新增 `api_firewall`、`api_net_path`、`api_net_state`、`api_net_log`。分别判断防火墙优先级、分流与阻断、握手和心跳时效、日志权限。沿用 rush-rs 编译到 Wasm、Binaryen 转换及整型 ABI。共 39,438 项策略和 ABI 断言，含既有模块。Rush 处理策略判定，复杂字符串、网络接口和 UI 使用 Gecko JS，原生协议桥使用 Go。按新增行数，JS 和 Go 占主要部分。

## 4　网络架构

沿用 Firefox 162.0、Gecko、SpiderMonkey、多进程和现有 Shields。通过 [Gecko 通道代理过滤器](https://github.com/mozilla-firefox/firefox/blob/main/netwerk/base/nsIProtocolProxyFilter.idl) 选择实际代理，另在 HTTP 请求和结束事件判断拦截与记录。切换时取消跟踪中的通道、通知连接池、清理 DNS 缓存。默认关闭自动门户探测与连通性探测，可能需要手动打开公共 Wi-Fi 登录页。

WireGuard 路径为 Gecko → 本机随机端口的认证 SOCKS5 CONNECT → 独立进程内的 gVisor IP 栈 → [wireguard-go](https://www.wireguard.com/embedding/) → 指定 UDP 对端。SOCKS5 用于浏览器与隧道的本机接入。实际加密由 WireGuard 完成。隧道 DNS 经 [netstack](https://pkg.go.dev/golang.zx2c4.com/wireguard/tun/netstack) 的解析器传输，域名端点被拒绝以免在建链前进行系统解析。

连接配置经继承的标准输入管道传入。输出只接受限定的统计字段。程序路径固定，启动前检查 SHA-256。没有开放远程管理端口。未注册系统服务、加载驱动或提升浏览器权限。不同浏览器资料使用各自配置。

## 5　VPN 和代理

仅 WireGuard 完成受控端到端验证。导入单个 Interface 和 Peer，要求私钥、公钥、IP 地址形式的 Endpoint、DNS、Address、AllowedIPs，支持预共享密钥、MTU 1280–1500 和 Keepalive。拒绝重复字段、脚本和未知指令。未覆盖的目标无法通过该对端路由。没有预设服务器，位置和公网出口不做猜测。

HTTP 代理以独立回环代理和直连服务器验证。SOCKS5 带认证路径用于浏览器到 WireGuard 进程。另有 HTTPS 代理与 SOCKS4 的 Gecko 配置接口，未完成独立服务验证。SOCKS4 可能在本地解析。未支持 PAC、自定义 HTTP 认证保存、代理链和自动选优。手动选择代理后界面不声称已经连通。

## 6　防火墙

拒绝项高于允许项。支持域名后缀、字面 IP、目标端口、临时封禁和撤销。标准与自定义使用显式规则，加强额外拦截第三方及检测到的 HTTPS 降级，最高要求显式允许。重定向和跨站分类受 Gecko 可用的上下文限制。域名对应的解析后 IP 不在字面 IP 规则的匹配范围。正常窗口可导出或预览导入规则，明文文件不含服务器密钥。

分流支持所有目标、仅列表内走选定连接、列表内直接连接。按每个请求主机匹配，子资源不继承顶层域名选择。隐私窗口不使用直连分流列表。默认允许 127.0.0.1 与 ::1 访问本机服务，可关闭。没有应用级、容器级、入站或系统范围控制。

## 7　Tor

通过 [官方签名核验说明](https://support.torproject.org/tor-browser/getting-started/verifying-tor-browser/) 的 Tor Browser Developers 公钥指纹 `EF6E286DDA85EA2A4BA7DE684E2C6E8793298290`，使用 OpenPGP.js 6.3.3 核验 [Windows Expert Bundle 16.0.4](https://dist.torproject.org/torbrowser/16.0.4/tor-expert-bundle-windows-x86_64-16.0.4.tar.gz) 的分离签名。固定包哈希，打包 Tor 0.4.9.18 及相关许可。

`--tor` 创建单独的临时私密资料，启动 Tor 时强制 DisableNetwork=1。经回环控制端和随机认证 Cookie 建立 [控制连接](https://spec.torproject.org/control-spec/commands.html)，核对实际 DisableNetwork 设置，读取引导进度、线路与监听端口。允许本次联网须在独立窗口再次确认。本轮从未确认、启用或测试公网 Tor。未就绪时阻止网页请求，包括回环直连。关闭 WebRTC 和 HTTP/3，使用私密资料限制钱包、AI 及设备同步。进程退出后锁定，正常关闭由启动器删除本次资料。强制结束整个启动器、系统崩溃或文件被占用可能留下临时目录。

界面有在控制端确认建立线路后请求 NEWNYM 的代码。此请求不保证立即更换出口，也不会自动清除 Cookies。全新会话需关闭该窗口并重开。未实现桥、Snowflake、obfs4、逐站点线路隔离或 Tor Browser 的完整抗指纹机制。严禁据本测试推断匿名性。

## 8　DNS、IP 与 WebRTC 测试

- IPv4 和 IPv6 的真实 HTTP 请求分别到达隧道内服务器，对端读取到客户端地址 10.66.0.2 与 fd00:66::2。只有隧道内 DNS 知道的 tunnel.test 能访问该 IPv4 服务。测试用的 HTTP 服务仅存在于临时资料，未关闭产品 TLS 校验。
- 严格 DoH 使用不可达的本机解析端点，Gecko 返回解析失败且 TRR 模式仍为 3。界面可选 Cloudflare、Google、Quad9、AdGuard 及自定义 HTTPS 端点。本轮没有检查真实外部服务。Gecko 内部引导解析、系统例外和其他进程 DNS 未做全面抓包。
- 连接时核对 WebRTC 和 HTTP/3 偏好已关闭。未验证仍在运行的媒体连接、ICE 候选、系统级 IPv6 或 QUIC 包。未向外部 IP 服务披露地址。检查按钮须单次授权，结果只能代表该请求。

## 9　断线保护

测试先确认本机独立直连服务器可达，再观察握手前、连接期间、原生进程被结束、重新连接及恢复原网络等阶段。保护期间直连服务器未收到意外请求。终止 WireGuard 对端后隧道请求失败。启用自动重试时，杀掉本次测试进程后可再次握手并请求成功。手动断开后跨浏览器重启仍保持锁定，明确解除后恢复初始偏好。代理停机测试同样未收到直连请求。

状态采用最近握手与进程心跳。握手有效期至多 180 秒，状态可能滞后，不能视作实时出口探测。阻断依赖 Gecko 的通道及代理接口，不具备 WFP 的系统强制性。直连例外、扩展冲突、已存在连接、浏览器启动早期和原生组件自行联网是额外风险。

## 10　安全与回归

服务器与规则以随机密钥和 nonce 经 TweetNaCl secretbox 加密，Firefox OSKeyStore 保护密钥。路径为资料下的 `serein-network/routes.json`。临时密钥未以明文出现在保存的文件中。普通备份排除网络、Tor、钱包与 AI 目录。记录默认关闭，开启后仅内存保留最多 300 条、15 分钟，私密窗口跳过。测试验证查询字符串不进入该记录。域名仍可能敏感。同一账户中的恶意软件、内存转储、历史数据物理擦除、第三方零日志均不作保证。

前五阶段 23 个脚本通过，另通过 WireGuard、代理与规则、Tor 离线、跨阶段路由测试。钱包用本地 Anvil 链 31337 检查只读连接。AI 通过受控回环 HTTP 503 确认请求到达预期端点，未模拟推理结果、未使用付费服务。完整回归后修复了 Windows 图形启动时的子进程管道，并复测网络模块。启动器测试验证普通和 Tor 临时资料分别退出清理。以上为工程测试，未经独立审计。

## 11　网络性能

[原始测量](bench/network6.json) 来自同机独立 WireGuard 对端，一次预热加 30 次连续短 HTTP 请求。浏览器观察到握手用时 1,142.53 ms，包含进程启动和状态轮询。请求耗时中位数 2.065 ms，P95 为 2.631 ms。1,000 条域名规则执行 100,000 次匹配耗时约 103.82 ms，命中 50,000 次。该数据无法预测真实互联网延迟、商业 VPN 速度或视频性能。

## 12　CPU 与 RAM

实测请求批次经过 71.63 ms，浏览器及其子进程累计 CPU 时间增加 0.0625 秒，RSS 汇总由 754.8 MiB 变为 756.4 MiB。统计含浏览器和隧道子进程，可能重复计算共享内存，未计入独立测试对端。运行期间有其他回归任务。未做长期电池、后台消耗、持续吞吐、跨地区和大文件上传下载比较。

## 13　已知问题

- 启动器和安装程序未签名。Tor 在包含非 ASCII 字符的资料路径可能无法加载其配置，失败时仍保持锁定。后台系统进程异常终止后的清理需进一步验证。
- 断线状态可滞后，服务器配置导入仅支持有限字段。连接切换可能中断网页、下载或视频。不要在进行中的交易、同步或上传时切换网络。
- 第三方分类不覆盖所有后台通道。监控里的路由指决策，不能证明外部出口。临时封禁在重启后消失。代理认证仅限 SOCKS5。用户关闭回环访问会影响本地服务。
- 路由锁保存在当前资料，切换浏览器版本或配置可能影响恢复。请在恢复原网络后再用旧版打开同一资料。

## 14　技术边界

本次使用非管理员原生子进程和回环接入。没有授权改动系统网络，未安装 Windows 服务、适配器或 WFP 规则，无法保护其他程序、处理入站包或阻断所有系统网络泄露。未实际执行 Wi-Fi 断开、休眠恢复、系统服务崩溃或系统网络回滚。未独立验证外部服务器的日志政策。

## 15　尚未完成

OpenVPN、IKEv2、系统级 VPN 和 Kill Switch、Always-On 系统服务、多跳和 VPN/Tor 串联、透明全协议代理、应用与容器分流、完整 Tor 在线验收、DoT、DoQ、DNSSEC、DNS 广告过滤、自动测速选优与地区识别、操作系统 TCP/UDP 监控、完整预设网络方案、Private Talk 和 E2EE 会议尚未交付。未加入自制证书、TLS 解密、无条件信任或局域网扫描。

## 16　本机使用与编译

- 在项目根目录运行 `dist\Phase6\Serein\Serein.exe --profile Phase6LocalCheck`。点地球图标或「网络防护」。导入自己信任的单对端配置后点击「使用」。没有服务器时不会假装已连接。「断开并锁定」保留阻断，「恢复原有网络」才会解除。
- 运行 `dist\Phase6\Serein\Serein.exe --tor` 进入独立离线 Tor 窗口。此次不需要点允许联网。
- Windows 构建要求见 [README](../README.md)。新增 Go 工具链和 Tor Expert Bundle 在 .build 下按哈希准备，模块版本锁定。基准另需 psutil 和 websocket-client。测试前退出同目录的测试版本。

```powershell
python -X utf8 tools/prepare.py
python -X utf8 tools/build.py
python -X utf8 tools/verify.py
python -X utf8 tests/network_bench.py
.\tests\isolated.ps1
```

生成位置为 `dist\Phase6\Serein` 和 `dist\Phase6\Serein-0.6.0-win64-Setup.exe`。安装包测试仅执行临时目录解包、文件哈希比对及防覆盖校验。没有改变默认浏览器或替用户安装。
