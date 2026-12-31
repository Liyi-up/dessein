<p align="center">
  <img src="art/dessein.svg" width="112" height="112" alt="一条纸带折成的字母 D">
</p>

<h1 align="center">Dessein</h1>

<p align="center">法语 <em>dessein</em> 意为「意图」。改的是提示词，不是你的本意。</p>

这款 Mac 提示词编辑器借鉴 [Lauren Tan（@poteto）的公开方法](skills/poteto-prompt/references/methods.md)，只改写提示词，不执行其中的任务。

| 原稿 | 改写示例 |
| --- | --- |
| 把这周的访谈整理成给产品组的一页周报，重点写用户卡在哪；没证据别下结论。 | 给产品组写一页本周访谈周报，按用户卡住的步骤归类。每个卡点附一句访谈原话或记录位置；证据不足就标为「未确认」。 |

## 怎么用

- **选连接**：打开 `Dessein.app`，选择已登录的 Codex、Claude Code，或自己的 API 网关（支持本机 Magpie）。
- **改写并复制**：在任意应用按 `⌃⌘P` 唤出浮窗，写下想法，按 `Return` 改写。复制正文回原应用即可；想看某句话为什么改，可以展开「依据」。
- **引用对话（可选）**：比如想写「把第二个方案拆成步骤」，可以引用那条本机对话。先核对摘录和发送目的地，确认后摘录才随草稿发送。

Dessein 不保存草稿历史。即使从本机发起改写，所选服务也可能联网、计费或留存请求。

[看浮窗的离线演示](design/Motion.html)（仅用示例数据） · [了解改写与对话引用](design/optimizer-design.md)

## 本机开发与验证

在 Mac 上安装 Xcode Command Line Tools、Node.js 22.12+ 和 Rust 1.90+，然后从项目根目录启动桌面端：

```sh
npm ci
npm run tauri -- dev
```

`npm run desktop:build` 生成 `src-tauri/target/release/bundle/macos/Dessein.app`（临时签名，未经公证）。

[维护与常规测试](AGENTS.md) · [桌面验收 Harness 指南](scripts/verify.md)
