# Aurenza 0.7.0-rc.1 · 本机开发构建

本项目 SVG 图标由 tools/branding 下锁定的 @resvg/resvg-js 2.6.2（MPL-2.0）在构建时渲染，安装包不含该渲染器。

仅在本机评估。没有公开发布授权审查，没有产品签名、可信更新通道或完整安全审计。请勿用于生产环境、金融交易或保管敏感凭据。Mozilla 没有为本项目背书。

## 网络组件

- 浏览器附带独立 AurenzaTunnel.exe。使用项目固定的 [WireGuard Go 实现](https://git.zx2c4.com/wireguard-go/tree/?id=b3bc704ef0ee21a36298601a9e1e5ff90377ac52)、gVisor 用户态网络栈和 Go 1.27.5。模块和校验值见 src/tunnel/go.mod、go.sum，构建提取许可证至 Network-LICENSES.txt。没有安装 Wintun 驱动。
- 独立 Tor 程序来自 [Tor Expert Bundle 16.0.4 Windows x64](https://dist.torproject.org/torbrowser/16.0.4/tor-expert-bundle-windows-x86_64-16.0.4.tar.gz)。使用 Tor 0.4.9.18 原始可执行文件，随附 tor 目录中的许可证。该二进制自报 GPL 3.0，未做公开分发所需的源码提供与许可证审查。没有分发 Tor Browser，也未包含桥接传输程序。本机构建时用 OpenPGP.js 验证上游签名，构建脚本校验固定包哈希。
- 本地验证使用独立程序和临时密钥。测试对端、测试配置与密钥不打包。

## Android 运行时

Android 的「开源许可 → 过滤规则与匹配引擎」列出 EasyList、EasyPrivacy 来源、版本、原文 SHA-256、匹配器及其运行时依赖的许可文本。随包索引由 filters 中的两份原文经 tools/shields/android.mjs 编译，使用下文列明的规则许可。移动端未加载弹窗规则，仅应用受支持的网络规则及部分元素选择器。

Android 客户端使用 GeckoView 162.0.20261214154921。其 Maven 元数据中的源码修订为 fdd738b6e67272b321ff9d63b5fe032badd32d90，与下文 Firefox 源码版本一致。应用的「选项 → 开源许可」提供运行时组件清单、MPL 2.0、Apache 2.0、Google Play 服务依赖声明及 Gecko 许可入口。Google Play 服务 SDK 本身另受[相关条款](https://developers.google.com/android/guides/terms)约束。公开分发前还须提供与实际构建匹配的 Aurenza 源码。

## AI 组件

本机摘录使用项目的 TF-IDF 实现。加密记录复用项目已有的 TweetNaCl 和 Firefox OSKeyStore。没有随包分发语言模型、LM Studio、Ollama、llama.cpp 或云端 SDK。外部程序及模型需遵守其各自许可证，登记时的 SHA-256 只能检查文件是否变化。测试使用 Python 的 ReportLab、python-docx、openpyxl、python-pptx 和 Pillow 生成临时文档，均不进入运行包。

## 运行时与修改

- Firefox 162.0.1 中文版 Windows x64，Build ID 20261214154921，源码标识 fdd738b6e67272b321ff9d63b5fe032badd32d90。[对应上游源码包](https://archive.mozilla.org/pub/firefox/releases/162.0.1/source/firefox-162.0.1.source.tar.xz)。原始安装程序 SHA-256 为 66e1f620d479ee041eb9a2e5764695fb0a091abe513109dcc0d208a8b8d98bb2。原始程序经 Authenticode 校验。其签名不覆盖修改后的资源、启动器或本地安装包。
- Firefox 中 MPL 2.0 覆盖的文件保留该许可证，副本见 LICENSE。随包库、字体、媒体组件等另有条款。完整上游许可入口为 about:license。修改集中于工具生成的两个 omni.ja、browser/application.ini 和 distribution/policies.json。对应本地源码位于项目 src 和 tools。Firefox 商标与部分图标仍存在于上游二进制和资源，发布前必须另行处理。参阅 [Mozilla 分发政策](https://www.mozilla.org/en-US/foundation/trademarks/distribution-policy/)。
- 规则来源为 [The EasyList authors](https://easylist.to/)，EasyList 和 EasyPrivacy 原文在 filters 目录。版本与哈希见 subscriptions.json。内置索引包含受支持的网络规则、弹窗和元素选择器子集。原列表及其派生规则数据采用 [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/)，另见[原许可说明](https://easylist.to/pages/licence.html)。其他在线订阅由用户选择下载，不随安装包分发。
- [Ghostery adblocker](https://github.com/ghostery/adblocker) 2.20.3 使用 MPL 2.0，仅引入静态匹配组件。传递依赖版本和许可文本见安装目录 Shields-LICENSES.txt，构建版本和完整性哈希见 tools/shields/package-lock.json。
- [age 1.4.0](https://github.com/FiloSottile/age/releases/tag/v1.4.0) 与 age-keygen 是独立加密程序。上游 BSD 条款及 Go 声明见 age/LICENSE。Windows .NET Framework 由操作系统提供。恢复时请仅使用自己信任的备份，公钥加密无法证明创建者身份。
- 本地新增源码当前使用 MPL 2.0 文件级许可。上游和第三方文件遵循各自许可。工具中的 Rush 编译器导出补丁跟随编译器 GPL-3.0-only。没有对项目整体进行法律审查。

- [TweetNaCl.js 1.0.3](https://github.com/dchest/tweetnacl-js) 用于设备认证加密与本机文件的 secretbox，Unlicense。二维码生成沿用 Gecko 内置模块，PNG 解析使用 [jsQR 1.4.0](https://github.com/cozmo/jsQR)，Apache-2.0。许可文件随包置于 Shields-LICENSES.txt。没有引入外部扫码、同步、密钥托管或分析服务。

## 可选原生钱包

加密、密钥派生和交易编解码使用固定的 @noble、@scure、micro-eth-signer、micro-key-producer 与 micro-packed。锁文件见 tools/wallet/package-lock.json，许可随包置于 Wallet-LICENSES.txt。二维码使用 Firefox 自带模块。主动查询的行情由 [CoinGecko](https://www.coingecko.com/) 提供。没有提供生产资金安全保证。

## 仅构建或测试时使用

Anvil 和 solc 仅用于回环测试，不随安装包分发。测试锁文件见 tools/wallet-tests/package-lock.json。

- esbuild 0.27.4（MIT）打包静态引擎。FFmpeg 仅用于无声测试图生成。性能对照用到 psutil、websocket-client、Brave、Firefox 和 uBlock Origin。uBlock Origin 只装在临时 Firefox 测试资料中。

- [rush-rs/rush](https://github.com/rush-rs/rush/tree/dbcbfa8177fb3529bbf709d6c8452941b71305d5) 为 GPL-3.0-only，rush-compiler-wasm 0.1.0，rush-parser 和 rush-analyzer 0.1.2。构建依赖 either 1.8.1 与 leb128 0.2.5 为 MIT 或 Apache-2.0。编译器和 Cargo 依赖不随应用分发。
- Rust/Cargo 1.100.1 使用上游 Windows GNU 组件，Rust 主要为 MIT 或 Apache-2.0，GNU/MinGW 组件各有许可。Binaryen 132.0.0 采用 Apache-2.0，见 Binaryen-LICENSE.txt。只打包转换结果。Node.js、npm、Python 3.12、Pillow、系统 C# 编译器、Git、curl、tar 和 7-Zip 仅用于本地构建。Python 采用 PSF 许可，Pillow 采用 MIT-CMU，7-Zip 涉及 LGPL、BSD 和 unRAR 限制。这些工具不打入安装包。
- 上述为实际接入组件和上游许可入口，未逐项审计 Gecko、工具链和 Go 的完整传递依赖。
