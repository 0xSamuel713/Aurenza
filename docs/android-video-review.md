# Aurenza Android 手机与平板检查

本文记录早期版本。后续规则管理、站点例外和视频过滤进展见 [Android 规则与视频验证](android-lists-review.md)。

2026-12-16 · 0.7.0-rc.1 · 内置过滤组件 1.0.1 · Android 14 x86_64 模拟器

## 已接入

- 在地址栏点盾牌进入隐私防护。YouTube 广告过滤默认启用，开关作用于整个浏览器。更改后刷新已打开的 YouTube 页面。关闭这项过滤时 Gecko 跟踪保护仍然生效。
- GeckoView 通过内置 WebExtension 加载随 APK 安装的脚本和样式，无需安装外部插件。网络处理仅面向列出的 YouTube 域名、指定播放器接口和来自 YouTube 页面的广告请求。未对 googlevideo.com 视频流进行重写。
- Android 和桌面共用 VideoData.sys.mjs。新解析分支支持移动版单引号十六进制转义的 JSON 数据，保留脚本长度，遇到不支持的格式原样放行。只检查指定类型、HTTP 200 的响应。解析器以 3 MiB 为单个脚本或 JSON 的上限。
- CSS 隐藏已识别的广告卡片，页面脚本监听播放器与单页导航，仅对显示广告且可用的跳过按钮执行点击。不设置播放速度，不静音，不跳动进度条。
- 普通会话统计只在内存中累计。原生接口接收分类和数值，不传送网页内容或网址。广告请求、清理过的播放器响应、删除的卡片分开统计，不能相加当作跳过的视频广告数。隐藏的元素和按钮点击不计入统计。
- 长按 HTTP 或 HTTPS 链接可复制、在新标签页或无痕页打开。无痕页不提供转到普通标签页的操作，主动复制时给剪贴板数据加敏感标记。
- 打包脚本检查五份过滤资源与源文件是否一致，包括 Gradle 从共享模块生成的 parser.js。更新内置资源时需同步提升 manifest.json 版本，确保已有配置重新加载。

## 测试记录

| 实测场景 | 已检查响应 | 取消广告请求 | 清理播放器响应 | 删除广告卡片 |
| --- | ---: | ---: | ---: | ---: |
| 手机 720×1510，首页及 Me at the zoo，退出全屏后 | 2 | 4 | 1 | 0 |
| 平板 1366×1024，首页长按打开 Me at the zoo 后首次读数 | 2 | 6 | 1 | 0 |
| 新进程仅在无痕标签页访问 YouTube，回到普通页看统计 | 0 | 0 | 0 | 0 |

读数是当时会话累计快照，后续请求可能继续增加。搜索测试中，关闭过滤后强制结束、重新启动仍为关闭，打开 YouTube 并搜索 laptop 计数为零。重新开启并刷新后读到 1 个响应和 2 次取消。离线测试覆盖分片、UTF-8、错误输入、来源判断、无痕计数、按钮不可用及重复点击防护。手机另观察到实际播放进度与字幕，进入全屏并通过系统返回恢复工具栏。平板验证长按菜单、普通和无痕新标签。

第一次运行时模拟器的 SwiftShader 图形服务卡住，随后以主机 GPU、关闭 Vulkan 的模式重启，通过主页快捷方式与站内搜索完成上述设备测试。

### 公开测试视频 QCB3xDd8LRo

使用 Mobile 和 Tablet 两种请求头从 m.youtube.com 获取公开 HTML，用共享流解析器逐块处理。两份观看页均保留了目标视频 ID，非空播放器广告数组由 1 变成 0，普通视频条目均为 12 → 12。同期 laptop 搜索页的普通条目分别为 18 → 18 和 12 → 12。结果取决于地区、时间和登录状态。没有在模拟器完整观看这部视频，也没有从搜索样本观察到可删除的广告卡片。

## 待完善与未验证

- 未验证长视频中插、片尾、登录状态、直播、Shorts、画质切换、画中画及所有地区的反广告拦截提示。服务端拼接广告及创作者口播仍可能出现。
- Android 还缺少桌面版完整过滤列表管理、分站策略和元素选择器。当前是全局 YouTube 开关，修改后需要刷新页面。内置规则随包更新。
- Android 原生界面仍缺少完整书签和历史管理、进程退出后的普通标签恢复、下载管理、站点权限面板及完整的多语言资源。现有首页快捷方式只负责本地快速访问。
- 未做实体 ARM64 手机或平板测试，也未做耗电或竞品性能对比。Release Lint 为 0 错误、3 警告，涉及 API 33 返回回调属性、AndroidX Activity 固定旧版及 ChromeOS 缺少 x86_64。
- 仅本地测试，debug APK 使用调试签名。Release APK 和 AAB 均未签名。未上传 GitHub。

## 本地复查

在项目根目录运行以下命令。Gradle 需要已配置的 Android SDK、JDK 17 和 Gradle 9.4.1。最后一条 Node 测试会访问公开 YouTube 页面，仅读取文档。

```powershell
node tests/video_data.mjs
node tests/android_video.mjs
node tests/android_video_live.mjs
gradle --offline -p android :app:assembleDebug -PuiEmulator
gradle --offline -p android :app:assembleDebug :app:assembleRelease :app:lintRelease :app:bundleRelease
```

x86_64 模拟器与 ARM64 调试构建使用同一个输出文件名，安装模拟器版后再运行最后一行生成 ARM64。已保存的 ARM64 成品位于 dist/Android-Shields，每个包都有同名 SHA-256 文件。
