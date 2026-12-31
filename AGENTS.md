# Dessein 维护指引

- 产品行为、开发环境和常用构建命令维护在[项目 README](README.md)。桌面界面在 `src/`，宿主调用与 macOS 系统集成在 `src-tauri/src/`。
- 修改改写逻辑时，对照[核心改写方案](design/optimizer-design.md)和[提示词技能](skills/poteto-prompt/SKILL.md)：Dessein 只改写提示词，不执行其中的任务。
- 修改前端后用 `npm run build` 检查类型和打包；修改 Rust 后在 Mac 上运行 `cargo test --manifest-path src-tauri/Cargo.toml --release --locked`。
- 已配置 Cargo 镜像且依赖已缓存时，可用 `npm run desktop:build -- -- --config /绝对路径/config.toml --offline --locked` 离线打包。
- 涉及宿主授权、复制、布局或窗口交互时，按[桌面验收 Harness 指南](scripts/verify.md)选择对应检查。验收参数与隔离约定随脚本维护在该指南中。日常回归使用模拟宿主，只有明确获准发送公开样例并使用宿主额度时才运行真实宿主验收。
