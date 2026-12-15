# Serein 0.4.0 · Phase 4 开发报告

2026-12-14 · Windows x64 本地测试构建。基线为 0.3.1 的 `a0333cf`，独立分支为 `phase-4/native-wallet`。这是部分实现。请仅使用临时新建的钱包，切勿录入真实资产的助记词、密码或密钥。未部署任何线上服务。

## 1. 使用入口与已完成能力

关闭使用同一资料的旧版后打开 [Serein.exe](../dist/Phase4/Serein/Serein.exe)。若要并行试用，请使用独立资料，如 `.\Serein.exe --profile Web3Test`。浏览器默认沿用 SereinPhase3 资料根目录。安装包使用新的安装目录。无需钱包扩展。

1. 打开「数据中心 → 隐私与安全」，启用 Web3 和原生钱包。网页 Provider 有单独的开关。默认全部关闭。
2. 从工具栏右侧钱包打开独立管理页。设置至少 12 个字符的密码，添加钱包。支持创建英文 24 词 HD 钱包、BIP39 英文恢复、EVM 私钥和观察地址。支持改名、多个钱包和派生多个账户。每个资料限 16 个钱包，每个 HD 钱包限 20 个账户。
3. 进入「安全与备份」，将密文存到新的离线文件，重新输入密码验证。同一钱包库可在没有钱包库的独立资料中恢复。显示助记词或账户 EVM 私钥前须确认并重新验证密码，显示 20 秒或失焦后隐藏。密码没有重置入口。助记词只恢复对应 HD 密钥，无法恢复单独导入的密钥、节点和本地历史。
4. 收款支持显示地址、复制、二维码。网络页手动设置主、备 RPC，校验链 ID 和区块高度。查询需主动点击。合约页可核对资产、授权或预填撤销。撤销需要付费并单独签名。断开网站只清除本地会话授权。
5. 包含资产与收款、交易、合约与 NFT、兑换报价、活动、已连接网站、网络、钱包管理、IPFS、安全与备份十个分区。沿用浅色、深色与系统主题。当前界面为简体中文。
6. 停用会终止密钥工作线程、清除内存授权、中止查询并隐藏钱包入口。已注入的只读接口会尝试移除，网站之前持有的引用无法继续访问地址。切换后请刷新旧网页。停用保留密文。删除需重新输入密码、确认并输入 DELETE。不能擦除外部备份或删除链上记录。

## 2. 代码和构建改动

| 范围 | 文件 |
| --- | --- |
| Rush 策略、请求路径与窗口 | [shield.rush](../src/shield.rush)、[Serein.sys.mjs](../src/Serein.sys.mjs)、[Data.sys.mjs](../src/privacy/Data.sys.mjs) |
| 密钥、网络与浏览器集成 | [worker.mjs](../src/wallet/worker.mjs)、[codec.mjs](../src/wallet/codec.mjs)、[Wallet.sys.mjs](../src/wallet/Wallet.sys.mjs)、[Network.sys.mjs](../src/wallet/Network.sys.mjs) |
| 网页边界 | [父进程 Actor](../src/SereinWalletParent.sys.mjs)、[子进程 Actor](../src/SereinWalletChild.sys.mjs) |
| 界面 | src/ui 下的 wallet.html、wallet.css、wallet.js、wallet.svg、home.html、home.js、center.js |
| Windows | src/windows 下的 Launcher.cs、Backup.cs、Setup.cs |
| 依赖与打包 | tools/wallet、tools/wallet-tests、tools/build.py、tools/verify.py、tools/package.py、tools/wallet_review.py、README.md、NOTICE.md |
| 测试 | tests 下的 wallet.py、wallet_ui.py、wallet_io.py、wallet_crash.py、wallet_bench.py、provider.py、chain.cjs、policy.mjs、backup.py、driver.py、isolated.ps1、privacy.py、playback.py、watch_compare.py、watch_regression.py |

## 3. Rush 与 Gecko

Rush 新增 api_wallet、api_rpc、api_release、api_risk，负责状态开关、网页读取授权、签名准入和风险分级。沿用 Rush → Wasm → 静态 JS 适配，比较两种实现的输出。共通过 37,794 项 ABI 和策略检查，包含上阶段用例。Rush 工具链没有直接的 Gecko Actor、持久化或这些密码库绑定。实际的钱包状态、界面、网络和密钥操作主要在 Gecko JavaScript 与库中完成，没有在 Rush 中重写密码学。沿用 Firefox 162.0、Gecko、SpiderMonkey 及现有打包方式，未从完整 Firefox 源码重新构建。

## 4. 密钥与边界

- 系统随机源通过 Gecko 的 crypto.getRandomValues 产生熵。使用固定版本的 @scure/bip39、@scure/bip32、@scure/btc-signer、@scure/base、@noble 系列、micro-key-producer 和 micro-eth-signer。scrypt 参数 N=131072、r=8、p=1，随机盐 16 字节。采用 XChaCha20-Poly1305，写入使用新的 24 字节随机 nonce。参数选择参考 [OWASP 密码存储指南](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)。
- 每个资料的 serein-wallet/vault.json 保存认证密文，临时文件写入并替换。保存钱包、代币、节点和最近 100 条本地签名记录。普通 age 资料备份跳过整个目录，普通结构化迁移与设备同步没有钱包字段。备份工具不应手动用于存放另行导出的秘密。
- 密钥操作使用父进程的专用 ChromeWorker。网页 Actor 只接受限定长度的方法名，来源取自当前顶层文档主体。未提供网页任意调用 Worker、读取密钥或请求签名接口。普通网站和扩展不应具有浏览器系统主体权限。密钥线程与浏览器父进程共享操作系统进程，不能保证抵御被攻陷的父进程、系统管理员、本机恶意软件或调试器。
- 1、5 或 15 分钟超时，系统休眠、关闭钱包页或停用时终止线程。部分敏感字节数组主动清零。JS 字符串、跨线程复制和 GC 内存无法保证完全擦除。输入及重新验证后的展示会经过特权 UI。未对崩溃转储、交换文件和所有扩展做取证验证。保留之前禁用崩溃上传和遥测的设置。
- 用户选定 RPC 会看到地址、查询和提交内容。服务商能误报余额和模拟结果。公共链可追踪，浏览器隐私保护不能使交易匿名。没有注入佣金、代扣或开发者收款地址。

## 5. 网络和资产支持矩阵

| 网络 | 已交付 | 边界 |
| --- | --- | --- |
| EVM 31337 | 原生资产、ERC-20、ERC-721、授权、回执、模拟、EIP-1559 本机交易 | 仅回环 IP，实际使用 Anvil 测试 |
| Ethereum、BNB、Polygon、Avalanche、Arbitrum、Optimism、Base、Sepolia、BNB Testnet | 用户 RPC、链识别、地址、原生与 ERC-20 兼容资产查询 | 公有链只读，未逐链验收。不能把相同 ID 当作节点可信证明 |
| BTC | 主网与测试网原生隔离见证地址，BIP84，币种索引 0 和 1 | 未实现 UTXO、余额和签名 |
| Solana | SLIP-0010 Ed25519 路径 m/44'/501'/i'/0' 和 Base58 地址 | 无 SPL 余额、转账或钱包标准接入 |
| TRON | m/44'/195'/0'/0/i，Base58Check 地址 | 无 TRC-20 查询或转账 |
| Filecoin | 未实现 | 不映射至 EVM 地址 |

EVM 使用 m/44'/60'/0'/0/i。无 BIP39 附加口令支持。手动查询 [CoinGecko Simple Price](https://docs.coingecko.com/reference/simple-price) 显示来源时间，提供 USD、MYR、CNY、JPY、EUR 选项。在线测试收到七个币种的 MYR 行情，未将历史测试价格写进 UI。无跨链法币总值。IPFS 仅读取指定网关的 [CIDv1](https://docs.ipfs.tech/concepts/content-addressing/) raw、SHA-256、UTF-8 内容，最大 256 KiB，校验后以文本展示。首页和请求处理拦截部分不支持的去中心化后缀，不能保证所有系统 DNS 路径均无泄漏。

## 6. 签名、授权与 DApp 测试

预览执行 eth_call、eth_estimateGas、余额与 nonce 查询。显示对象、合约、数额、Gas 上限及最高费用。冻结预览并绑定账户、节点和 90 秒有效期。拒绝未确认、观察账户、公网或非 31337 签名。对相似地址、无限额度、NFT 操作者和部分合约交互增加确认。模拟只核对调用是否回退和部分返回值，不能证明实际资产变化安全。

临时 Anvil 上部署本地 Solidity 测试合约，链上核验收款方增加 1 个测试 ETH、1.25 个测试代币、ERC-721 所有人改变、ERC-20 授权 5 后撤销为 0、NFT 操作者由允许改为禁止。拒绝确认后 nonce 仍为零，缺少二次确认时高风险操作被拒绝。另一次从 Gecko 钱包界面预览并确认 0.5 个测试 ETH，验证接收余额。测试资产没有真实资金价值。

网页接口是 [EIP-1193](https://eips.ethereum.org/EIPS/eip-1193) 的只读子集和 [EIP-6963](https://eips.ethereum.org/EIPS/eip-6963) 发现入口，仅本机链身份，支持 eth_chainId、eth_accounts、eth_requestAccounts。通过两个不同端口的回环来源检查未授权为空、点击触发原生确认、授权互不继承、断开与停用。personal_sign、eth_sign、类型化签名、发送和读取私钥均拒绝。未声称完整兼容这些标准。

## 7. 安全验证与供应链

- 实测创建、助记词和私钥重建、密文备份和恢复、错误密码、损坏密文、超时、重启、观察账户、RPC 故障切换和链 ID 不匹配。强制结束一次测试 Gecko 进程，在已完成写入后重启，成功恢复同一地址。没有证明写入中断电也一定安全。
- 用本机网关测试实际文件的原始 CID，原文件通过，追加一个字节被拒绝。没有验证公共 IPFS 网络。具名 Ledger/Trezor 设备检测为零，测试 Gecko 页面没有可用的 navigator.hid 或 navigator.usb，未完成硬件桥接。
- 运行时 20 个依赖的注册表签名和来源证明通过。测试依赖 9 个注册表签名、2 个来源证明通过。首次发现测试工具 solc 依赖的 tmp 有安全通告，已固定覆盖为 0.2.7，重跑 npm audit 两组均报告 0。锁文件和脚本见 tools/wallet、tools/wallet-tests 和 [检查脚本](../tools/wallet_review.py)。这不能替代独立审计。尚无第三方审计结论。

## 回归与交付物

全部 20 个本地 Python 测试脚本通过，包括前 3 阶段的 15 项回归和 5 个新增脚本。另测用户之前报告的 YouTube 页面，首次自动导航未在 16 秒内换片。补充等待站点组件就绪后复测，同页换片和初始广告字段检查均通过。此项禁用自动播放，未观看整段视频。见[复测记录](bench/watch-fix-040.json)及[隐私回归](bench/privacy4.json)。

[本机安装程序](../dist/Phase4/Serein-0.4.0-win64-Setup.exe) 为 159,311,360 字节，SHA-256 为 8d72f82e819494d85b66b333c796764cc7eb89a207451a57a03218fc608ab883。解压后逐文件校验通过，拒绝覆盖已有目标。没有执行永久安装。启动器使用独立资料 Phase4LocalCheck 验证了桌面启动，窗口响应正常，标准防护开启，遥测上传与 Web3 默认关闭。

## 8. 性能

[三次独立测量](bench/wallet4.json)使用临时资料和无头 Gecko。浏览器回归同时运行，数字包含 Marionette 调用耗时，受宿主机负载影响。中位数如下。

| 创建加密库 | 生成钱包 | 再派生 | 锁定 | 解锁 | 操作期间进程树 CPU 秒 |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 500 ms | 125 ms | 47 ms | 16 ms | 563 ms | 1.531 |

起始与结束进程树 RSS 中位数分别为 726.7 和 872.6 MiB。共享页可能重复计入，不代表钱包独占或峰值内存。

## 9–11. 已知问题、限制和剩余工作

- 本地已签名记录不代表广播成功，状态需手动查询。同一资料中关闭任一个钱包页会锁定其他钱包页。切换 Provider 后旧网站可能需要重载。无自动账户扫描、账户单独删除、Windows Hello 或密码重置。
- 未实现主网发送、BTC/Solana/TRON/Filecoin 完整交易、WalletConnect、DApp 交易与消息签名、Permit/Permit2 解码、完整防钓鱼/恶意代币情报、自动授权扫描、链上授权时间索引和全面状态差异模拟。
- 报价页仅对用户指定的兼容 Uniswap V2 合约查询直接路径并计算最低接收量，未验证真实 DEX 路由，不执行兑换。无流动性、价格冲击、聚合交易或跨链桥。NFT 仅支持合约查询、ERC-721 本机转移及操作者管理，未完成图集、外部元数据、市场和 Solana NFT。
- 未实现完整 IPFS 网页、IPNS、ENS、SNS、Unstoppable Domains、硬件钱包、完整多语言、区块浏览器、自动行情刷新、独立签名进程和软件签名更新。未进入 Phase 5，未发布。

## 12. 编译和重现

使用 [README](../README.md) 所列工具链。已准备过依赖的工作区可跳过 prepare。请先退出从 Phase4 目录运行的进程。verify 会按锁文件准备仅测试用的 Anvil 与 solc。在线命令会联系注册表或行情提供商。

```powershell
python -X utf8 tools/prepare.py
python -X utf8 tools/verify.py
python -X utf8 tools/wallet_review.py
python -X utf8 tests/wallet_bench.py
python -X utf8 tests/wallet_io.py --online
.\dist\Phase4\Serein\Serein.exe --profile Web3Test
```

只构建使用 `python -X utf8 tools/build.py`。开发测试均使用一次性资料，本机链随测试退出，浏览器不会自动启动链或配置公共 RPC。
