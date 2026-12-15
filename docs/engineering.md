# Serein 0.1 工程记录

2026 年 12 月 13 日，Windows 10 Home x64 19045，12 个逻辑处理器，约 32 GiB 内存。本次验证仅代表这台机器。

## 技术边界

工作区起初为空。系统没有预装 Rush、rustc、Cargo、MozillaBuild、Visual Studio C++ 工具链或 Firefox 源码树。实际使用 [rush-rs/rush 的固定提交](https://github.com/rush-rs/rush/tree/dbcbfa8177fb3529bbf709d6c8452941b71305d5)。该仓库将其定位为研究语言。没有把名称理解为 Rust 或 Rush.js。Rust 1.100.1、Cargo 1.100.1、Windows GNU 链接工具只在 .build 内用于构建 Rush 编译器。Windows GNU ld 无法直接处理本机中文工作路径，构建脚本使用临时 ASCII 路径编译，保留工作区源文件。

原始编译器的语言语法不提供 Gecko/XPCOM 绑定和通用 extern 声明。其 Wasm 后端导出 _start 与内存，无法直接作为多函数策略库。tools/prepare.py 在副本上添加仅面向 api_ 前缀的导出，保持上游检出不变。没有验证原生 Rush DLL ABI，也没有宣称 Rush 可单独编译 Firefox。

1. src/shield.rush 定义优先级、分类、保护等级、Cookie 模式、隐私记录许可及元素过滤组。
2. Rush 0.1.0 编译到 WebAssembly。实测父进程 CSP 拒绝 WebAssembly.Module 动态编译。保留此限制，构建时用固定版本 Binaryen wasm2js 转成静态 ES 模块，由 SpiderMonkey 加载。数值参数采用 i64 低高双字，布尔量为 i32，非零结果高字抛错。构建时对照原 Wasm 和独立预期执行 32,838 个检查。
3. Gecko 接口模块 src/Serein.sys.mjs 处理请求、域名归一化及后缀索引、偏好和观察者。src/SereinElementsParent.sys.mjs 和 Child 通过 JSWindowActor 消息传递当前顶层站点的有限 CSS 选择器。域名取自父进程窗口，不能由网页消息指定。主页采用不对网页开放的 chrome 包和限制性 CSP。外部导航仅接收 HTTP(S)，用空主体发起。
4. Windows 的 .NET Framework 适配层负责进程、启动参数、文件系统、安装和调用 age。Python 负责编译编排与资源组装。Rush 是策略源码，浏览器 UI 和桥接仍有大量 JavaScript 与 C#，目前未达整个产品以 Rush 为主的目标。
5. 使用已验证的 Mozilla Firefox 162.0 二进制引擎和可修改资源。构建脚本修改 BrowserGlue、DesktopActorRegistry、AboutNewTab、语言资源、品牌、默认偏好及浏览器 chrome 清单，写入独立应用目录。保留 Firefox 的兼容 ID，因为更改后实测上游 BrowserGlue 注册和 Marionette 浏览上下文识别会失败。自有程序名、RemotingName 与用户资料独立。没有运行 mach build，也没有从源码重编 xul.dll、Gecko、SpiderMonkey 或 Firefox 主程序。上游原生进程在任务管理器仍为 firefox.exe。

完整源码构建仍需按 [Mozilla Windows 构建文档](https://source.firefox.dev/docs/setup/windows_build.html) 搭建独立构建树、执行引导、移植现有资源修改，并分别验证新增 ID 对所有组件、扩展、升级、默认浏览器注册和自动化协议的影响。当前版本禁止用上游更新直接覆盖资源，需针对新版本重新构建。安全更新与发行资格仍是生产阻断项。

## 验证范围

| 检查 | 证据与限制 |
| --- | --- |
| 真实启动 | 普通 Windows 窗口标题 Serein · 新标签页 — Serein。启动参数显式指定 browser/application.ini 和单独资料。测试用远程控制参数不传给产品启动器。 |
| 策略 | tests/policy.mjs 枚举 4 种有效等级、1024 种规则掩码和 8 种请求上下文，另测参数、隐私及过滤组。 |
| 内置规则 | tests/subscriptions.py 使用不转发的回环代理，取两张真实列表中各一条规则。暂停时两条均到达代理，开启后均未到达，正常资源继续加载。检查 Banner、自定义 ID 与普通元素的实际可见性。 |
| 请求和隔离 | tests/network.py 覆盖第三方、站点暂停、自定义放行、最高级脚本阻断、重启恢复、审计去除 URL 路径与查询参数、隐私窗口不增加计数和清空统计。 |
| 交互 | tests/ui.py 关闭 Marionette 自动覆盖的推荐偏好，检查遥测、HTTPS-Only、反跟踪和搜索建议，操作等级、网站例外、规则、搜索框、标签页、权限撤销、站点存储和深色主题。 |
| 数据 | tests/data.py 对本地 HTTP 站点执行删除，Cookie 数量从 1 变为 0。通过 Firefox HTML 书签 API 导出、删除、合并导入后核对标题。没有自动操作 Windows 原生文件选择器。 |
| 备份 | tests/backup.py 在独立临时资料上用 age 生成临时密钥、加密、恢复、逐文件比对，并重新启动验证设置。检查运行中锁、截断密文、已存在密钥、文件及目标目录。 |
| 安装包 | tools/package.py 生成 x64 .NET 安装程序，调用同一解包路径在临时目录验证文件名及全部 SHA-256，再检查重复目标拒绝。未执行永久安装、创建用户快捷方式或更改默认浏览器。 |
| 仍待验证 | Windows 11、签名、跨机器恢复、完整 UI/无障碍、长时间内存与电池、真实 GPU 解码、第三方扩展兼容性、实际网站及完整网络外发。无头模式日志曾出现软件合成、任务栏快捷方式匹配和上游本地化警告，不据此断言 GPU 或系统集成已经通过。 |

## 项目范围与未完成项

- 广告与防护仍需完整 EasyList 语法、自动更新与回滚、元素选择器工具、Cookie 同意弹窗、恶意重定向、弹窗和视频插播专项、YouTube 回归、CNAME 追踪、指纹和跨站隔离深入测试、DNS/WebRTC 泄漏验证、Tor、逐站脚本与网络权限。估算节省时间和流量需要可复现的测量方法。
- 数据自主权仍需全量结构化导入导出、跨设备密钥恢复、自托管 E2EE 同步、数据生命周期和永久删除、文件访问和实际出站数据审计。当前资料备份有容量、缓存和平台限制。
- 现代浏览器特性保持 Firefox 基础。仍需逐个验收垂直标签、分组与分屏、休眠、多用户与容器、翻译、阅读、截图、PiP、硬解、PDF、快捷键、迁移、扩展与开发者工具。Wayback Machine、独立搜索索引、定制主页背景、侧栏和设备适配保留在范围内。
- Web3 保留非托管多链钱包、硬件钱包、RPC、WalletConnect、DApp、NFT、ENS、IPFS 与签名风险检测。未交付私钥或交易功能。AI 保留本地模型、Ollama、可选云端、PDF 与网页问答。系统网络模块保留 WireGuard、自建 VPN、代理、防火墙、Kill Switch、分流及防泄漏。均没有用空按钮表示已完成。
- 新闻源、媒体列表、隐私会议、快速阅读、自愿创作者支持、真实跨浏览器基准、完整依赖与漏洞扫描、上游安全补丁管道、签名更新、macOS、Linux、Android GeckoView 和 iOS 可行性评估继续保留。没有生成任何跑分或声称达到 Brave 全功能等价。
