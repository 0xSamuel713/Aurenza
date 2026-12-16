# Android 规则与视频验证

2026-12-16 · Aurenza 0.7.0-rc.1 · 内置列表和视频组件各为 1.1.0

## 使用方式

菜单 → 过滤规则，或点盾牌 → 过滤规则。点列表名称启用或关闭，刷新已打开的页面。可分别手动更新和恢复内置版本。自动更新默认关闭，打开后仅在浏览器运行时检查启用的列表，成功检查间隔为 4 天，失败后允许重试。

从普通网页进入规则面板，可暂停或恢复该域名的通用规则。列表下方可以管理已保存的例外。只匹配发起请求的完整主机名，不包括其他子域名和不同域名的内嵌页面。无痕页不沿用这些例外。YouTube 页面由盾牌内的独立视频开关控制。

## 实际构建

- ARM64 调试 APK、未签名 Release APK 和未签名 AAB 位于 dist/Android-Lists。各包附 SHA-256。调试版与上一版使用相同包名和调试证书。未使用正式签名或发布。
- 三个包均通过 ZIP、15 个 ARM64 原生库的 16 KiB ELF 对齐、52 项 Maven 运行时声明、视频和规则资源一致性检查。调试 APK 通过 zipalign 和 v2 签名验证。
- Release Lint 0 个错误、3 个警告。涉及 API 33 返回属性、旧版 AndroidX Activity 依赖及 ChromeOS x86_64 支持。
- Android 14 x86_64 模拟器上分别以 720×1510 和 1366×1024 运行测试。使用相同的源码与过滤资源、不同 ABI 的 GeckoView。未在 ARM64 实体设备安装。

## 列表检查

| 列表 | 内置版本 | 内置网络规则 | 本轮下载版本 | 更新后网络规则 |
| --- | --- | ---: | --- | ---: |
| EasyList | 202612131409 | 55,663 | 202612161519 | 54,165 |
| EasyPrivacy | 202612131409 | 56,946 | 202612161509 | 56,969 |

两份列表分别在模拟器联网更新成功。手动恢复 EasyList 后重启，内置版与 EasyPrivacy 更新版均保留。平板模拟器开启飞行模式后更新失败，原有 56,969 条仍在，随后关闭飞行模式。自动更新调度经过单元测试，未等待完整的四天周期。

编译使用锁定的 Ghostery 静态引擎及共享的过滤语法校验器。常用通用选择器和按域名匹配的受支持选择器参与元素隐藏。弹窗、脚本注入、复杂选择器与不受支持的修饰符不加载。网络规则数不含元素及弹窗。只允许固定 HTTPS 地址，拒绝重定向，检查响应、大小、编码、标题、版本、索引完整性和数量下降。SHA-256 用于校验本地内容，不能代替发布者数字签名。校验、编译或写入失败时保留现用索引，损坏缓存回退到内置版。

### 设备内实测

独立 Android 测试 APK 在设备内部随机端口上运行临时回环页面。测试通过真实 GeckoView 加载资源，检查服务器收到的请求及浏览器计算出的元素样式。下表在两种尺寸均通过。

| EasyList | EasyPrivacy | 普通脚本 | /ads/cbr.js | /analytics/analytics.js | .adslot |
| --- | --- | --- | --- | --- | --- |
| 关 | 关 | 到达 | 到达 | 到达 | 可见 |
| 开 | 关 | 到达 | 拦截 | 到达 | 隐藏 |
| 关 | 开 | 到达 | 到达 | 拦截 | 可见 |
| 开 | 开 | 到达 | 拦截 | 拦截 | 隐藏 |
| 开，测试域名例外 | 开 | 到达 | 到达 | 到达 | 可见 |

## 视频验证

- 识别额外的中插请求路径、嵌套播放器响应和 Shorts 首屏转义序列。保留普通条目及续页命令。处理切换播放器、跳过按钮复用和不可见按钮。不改画质、字幕轨、进度、音量或播放速度。避免把正在播放的 Shorts 容器直接隐藏成黑屏。
- 真实网页数据检查使用两种 Android 请求头获取公开视频 QCB3xDd8LRo 的页面。两份非空广告数组计数均由 1 到 0，普通视频条目均保持 12。搜索样本分别保留 17 和 15 个普通条目。两份 Shorts 文档都包含独立序列变量，没有取得可确认的 Shorts 广告条目。此次没有取得可确认的中插和片尾时间标记。
- 模拟器实际打开 Me at the zoo 观看页，在约 5 秒和 20 秒两次检查均有播放器。该普通会话累计检查 2 个响应，取消 4 个请求并清理 1 个播放器响应。不能换算为跳过广告数量。
- 离线结构测试覆盖 MID_ROLL、POST_ROLL、独立短视频序列、混合内容、转义字符串和异常输入。在设备内 Gecko DOM 上载入正式 skip.js，使用测试按钮验证不可点状态、重复变动、再次进入广告状态和切换播放器，得到 first、first、next。此项是可控回归测试，没有播放真实广告。
- 未证实所有实际中插、片尾、Shorts、直播及登录态广告的拦截率。服务端拼接、创作者口播和新结构仍可能出现。自定义列表导入与规则编辑器、完整弹窗语法和更多选择器尚未接入 Android。

## 复查

使用 BUILD_GUIDE.md 中的依赖。以下命令使用独立的 x86_64 测试模拟器，测试会切换并恢复列表设置。最后重新构建 ARM64，避免把模拟器包误当成手机安装包。

```powershell
gradle -p android :app:assembleDebug :app:assembleDebugAndroidTest -PuiEmulator
adb -s emulator-5580 install -r android/app/build/outputs/apk/debug/app-debug.apk
adb -s emulator-5580 install -r android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
adb -s emulator-5580 shell am instrument -w org.aurenza.browser.local.debug.test/org.aurenza.browser.ListChecks
node tests/android_lists.mjs
node tests/video_data.mjs
node tests/android_video.mjs
gradle -p android :app:assembleDebug :app:assembleRelease :app:lintRelease :app:bundleRelease
```

另可运行 `node tests/android_video_live.mjs` 联网获取公开 HTML。样本内容随时间、地区和账号状态变化。
