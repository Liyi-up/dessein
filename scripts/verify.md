# 桌面验收 Harness

在 Mac 上从项目根目录执行以下命令。先按 [README 的本机开发说明](../README.md#本机开发与验证)安装依赖，再构建验收程序：

```sh
npm run build
cargo build --manifest-path src-tauri/Cargo.toml --release --locked \
  --features verify,tauri/custom-protocol
```

`verify` 是验收专用的 Cargo 特性，生产构建不含验收入口。[原生验收入口](../src-tauri/src/verify.rs)在编译时嵌入各模式的 WebView（原生网页视图）脚本。修改这些脚本后要重新构建验收程序；修改前端后要先重新运行 `npm run build`。

## 宿主与网关

日常回归用[模拟宿主](verify-hosts.mjs)，无需登录或调用模型：

```sh
node scripts/verify-hosts.mjs src-tauri/target/release/dessein
```

脚本以临时命令行程序代替真实宿主，在原生 WebView 和回环网关上运行[验收用例](verify-webview.js)，覆盖快捷键、发送授权、改写结果、引用来源和纯文本复制，不验证模型质量。

这组用例使用独立偏好目录和测试剪贴板。回环网关使用测试密钥和独立钥匙串条目，不读写日常网关凭据。验收会临时注册 `⌃⌘P`、`⌃⇧Y` 来制造快捷键冲突，并测试 `⌥9` 和 `⌃⇧U` 的注册与保存；运行前应确保这些组合可用，进程退出后释放。

**真实宿主验收会消耗额度。** 仅在确认可以发送公开样例，且本机 Codex、Claude Code 都已登录并兼容时，直接运行：

```sh
cargo run --manifest-path src-tauri/Cargo.toml --release --locked \
  --features verify,tauri/custom-protocol -- --verify-webview
```

同时设置 `DESSEIN_VERIFY_ENDPOINT` 和 `DESSEIN_VERIFY_MODEL`，还可测试你授权的、无需额外密钥的 Chat Completions 网关：先发送固定的连通性测试消息，再发送公开改写样例。模拟宿主脚本忽略这两个变量。

## 布局对齐

```sh
src-tauri/target/release/dessein --verify-layout
src-tauri/target/release/dessein --verify-layout --compact
```

[布局检查](verify-layout.js)分别在默认宽度和 420 点窄窗输出标题、表单和底栏到窗边的实际距离。两种宽度都不发模型请求、不写钥匙串。

## 编辑器与窗口交互

```sh
src-tauri/target/release/dessein --verify-interactions
```

在已解锁的 Mac 上，[交互检查](verify-interactions.js)向测试浮窗发送原生 `Return` 和 `Shift + Return`，采样窗口高度，并检查点窗外后保持可见、显式隐藏后仍可唤回。它使用测试底板和独立剪贴板，不占用日常快捷键，也不调用模型。

验收用[临时对话记录](../src-tauri/src/verify_fixtures.rs)模拟追加回复、记录未写完和手选范围失效，并逐字核对回环网关收到的草稿和摘录。

- 要留存画面，将 `DESSEIN_VERIFY_CAPTURE` 设为目标 PNG 路径；[窗口采样代码](../src-tauri/src/verify_motion.rs)会截取聚焦后的测试浮窗。
- 只查 WebView 编辑与数据链路时，在命令末尾加 `--hidden`；此模式不验证桌面焦点、可见动效或阴影。
