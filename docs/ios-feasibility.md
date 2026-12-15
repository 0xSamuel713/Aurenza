# iPhone 与 iPad 可行性 · 2026-12-15

按马来西亚为首要评估地区，保留 Gecko 要求。[Apple 审核指南 2.5.6](https://developer.apple.com/app-store/review/guidelines/) 和目前查到的替代引擎申请范围没有提供本项目在马来西亚直接使用 Gecko 上架的依据。暂不生成 iOS 安装包，亦不换内核。

- [欧盟](https://developer.apple.com/support/alternative-browser-engines/) 有 iOS 和 iPadOS 的申请路径。
- [日本](https://developer.apple.com/support/alternative-browser-engines-jp/) 的独立浏览器申请适用于 iOS 26.2 起，不能据此假定 iPadOS 也获准。
- 上述途径需要具备 Apple 开发者资格、默认浏览器权限、相应 Web Browser Engine Entitlement、区域分发控制及审核。还需完成 Web Platform Tests、Test262、无 JIT 模式、进程隔离、隐私与安全响应要求。未申请、未获批，也未验证 Gecko 移植。
- 仍需 BrowserEngineKit 平台接入、独立沙盒、无障碍、应用生命周期和钥匙串适配。Windows 进程服务、驱动、桌面扩展、原生安装及更新程序不可直接移用。网络扩展需另行评估系统权限。此项不阻塞 Windows 本地测试。
