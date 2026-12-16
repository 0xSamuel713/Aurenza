# 本地构建

## Windows x64

依赖和固定版本见 README、tools/prepare.py 和 NOTICE.md。在项目根目录运行。首次准备需要网络访问、Git、7-Zip、Node.js、Python 3.12 和 .NET Framework 编译器。工具缓存位于 .build。使用全新工作区或已核对的构建缓存，避免把个人文件放入 dist。

```powershell
python -X utf8 tools/prepare.py
python -X utf8 tools/build.py
python -X utf8 tests/sleep.py
node tests/update_manifest.mjs
python -X utf8 tools/package.py
```

完整本地测试用 tools/verify.py 替代单项构建及打包。仅在没有既有 Aurenza RC 注册的独立测试账户运行 tests/install_rc.py，脚本会真实安装、比对文件和卸载。WiX 3.14.1 仅供本地构建，现阶段打包跳过 MSI ICE 校验。原版 Gecko 的签名不覆盖修改后的资源。

在 dist/Phase7 下运行 Aurenza/Aurenza.exe --profile Phase7Test。EXE 可选 --silent --dir "C:\Apps\Aurenza RC" --desktop，--no-menu 可省略开始菜单。卸载用系统已安装应用或同一 EXE 的 --silent --uninstall。MSI 可用 msiexec /i 文件名 /qn。升级和卸载前请先退出浏览器。便携包请完整解压到新目录，资料在 Data，仍可能依赖系统密钥库。--safe-mode 启动 Gecko 故障排除模式。

## Android

使用 JDK 17、Android SDK Platform 37.2、Build Tools 36.0.0 和 Gradle 9.4.1。Android Gradle Plugin 9.2.1 的版本组合见 [Android 编译工具文档](https://developer.android.com/build/releases/agp-9-2-0-release-notes)。设置 JAVA_HOME 和 ANDROID_HOME。Windows 工具链若无法读取中文路径，请从指向项目的 ASCII 联接目录运行。首次构建需访问 Google、Maven Central 和 Mozilla Maven。

使用 Node.js 22 或更高版本。Android 构建从仓库中的两份列表原文生成本地索引。首次安装匹配器依赖需要 npm，已有匹配版本的 .build/phase2 依赖时可跳过安装。

```powershell
npm ci --prefix tools/shields --ignore-scripts --no-fund --no-audit
gradle -p android :app:assembleDebug :app:assembleRelease :app:bundleRelease :app:lintRelease
node tests/android_lists.mjs
node tests/android_video.mjs
node tests/video_data.mjs
```

模拟器测试见 [Android 规则与视频验证](docs/android-lists-review.md)。修改内置过滤脚本或生成内容时请同步提升对应 WebExtension 的版本。

产物位于 android/app/build/outputs。调试 APK 只用于本地测试。Release AAB 未配置正式签名，不可作为上架包。禁止将生产密钥或个人资料放入项目。

Android 执行 `gradle -p android :app:assembleRelease :app:bundleRelease :app:assembleDebug` 后运行 `python -X utf8 tools/android_artifacts.py --review`。构建核对 android/app/runtime.sha256 中的 Maven 坐标与 SHA-256，依赖变更需重新核对 POM、许可和原始文件。审查输出的 APK、AAB 未签名，不能分发。

## 其他平台

macOS、Linux 尚无原生构建。请勿把 Windows 程序重命名为其他格式。本地站点直接打开 website/index.html，正文链接指向同一工作区文档。
