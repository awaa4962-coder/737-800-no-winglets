# Rust 双入口构建与复验

在仓库根运行命令。发布打包使用锁定的 esbuild 0.19.12 和 Binaryen 123。工具仅用于本地构建，浏览器运行时无需 npm。使用带 `wasm32-unknown-unknown` 标准库的稳定版 Rust、Cargo 和支持原生 WebSocket 的 Node.js 22 或更新版本。Windows 需配套的原生链接器。浏览器实测默认启动无头 Edge，可用环境变量 `NG_VERIFY_BROWSER` 指向本机的 Chromium 系浏览器。

```sh
rustup target add wasm32-unknown-unknown
npm ci --prefix xtask --ignore-scripts
cargo test --workspace --locked
cargo xtask check-wasm
cargo xtask build --release --web --offline --source
cargo xtask audit --artifacts --privacy --licenses --runtime
node qa/server17.cjs
node qa/behavior17.cjs
cargo xtask evidence --verify-hashes
```

## 发布格式

`target/candidate/` 是隔离的候选目录。构建不向云端上传文件，也不覆盖已部署版本。

- `dist-web/` 包含两个入口、清单、缓存配置、哈希命名的资源分包、许可文件及对应源码。两个离线 HTML 与这个目录同级，可直接打开。若单独传递 HTML，须同时提供同版本对应源码的获取方式。
- `SHA-256.txt` 枚举两份离线文件和整个 `dist-web/`。清单不自哈希。以候选目录为基准逐字节核验，勿改名或只替换部分资源。
- `release-id.txt` 由两页模板、加载代码、包清单、缓存策略和对应源码摘要共同决定。更新代码、测试或素材后重新生成整套签名和证据。单独的 `--web` 或 `--offline` 仅用于调试，正式审计要求完整构建。
- `*.abi.json` 为编译后读取的真实 Wasm 导入导出。审计命令另外生成 `wasm-inventory.json`、`source-inventory.json`，提供原始与压缩尺寸、公开源码清单及摘要。它们留在候选目录，不进入部署目录。
- `audit` 和 `evidence` 同步校验完整性、预算、Wasm、离线内嵌分包、服务器目录、许可与源码。两者都不能替代实际浏览器交互、视觉比对和性能验收。

## 依赖与运行时

生产模块采用原生 WebAssembly 数值 ABI。主程序分别来自 `airframe-app` 和 `engine-app`，另有独立的 `lod` Worker 模块。构建使用 Cargo.lock、release 配置、代码尺寸优化和 LTO。整机经 wasm-opt -Oz 后处理，独立发动机和 LOD 保留编译器输出。主程序与 LOD 的优化级别在根 Cargo.toml 中确定。Node 内置 zlib 采用级别 9。安装 7-Zip 后，构建再对 Wasm 试压并保留较小的 gzip 流，输出前校验解压结果并固定头部的时间戳与操作系统字段。进行可复现性比对时请固定 Rust、Node 和 zlib 版本。

浏览器脚本只保留启动、WebGL2、DOM、事件、绘图指令、位图解码与 Worker 通道。两条入口独立加载。网络版的 WebAssembly 和资源均以 gzip 原始字节存入 `packs/*.bin`。服务器应返回应用的 `_headers` 约定，禁止再设置 `Content-Encoding: gzip`。首屏按入口 HTML、清单和必需模块的真实传输字节计算，离线按最终 HTML 文件长度计算。

先校验清单哈希，再按需下载并校验分包长度和 SHA-256。首帧后根据清单对可选资源串行预热，省流模式禁用，网络慢时降速，交互和后台标签页暂停新的预热请求。前台请求复用在途任务，预热失败不会锁死后续重试。离线加载只读取 HTML 内嵌字节。主线程不复用页面上的历史应用脚本。

## 数据与证据边界

对应源码 ZIP 由白名单目录、Cargo 输入、构建脚本、许可和版本文档组成，旧工具目录仅选取 `tools/cdp-loopback.cjs` 用于本地测试。归档按稳定顺序写入并逐项对照工作区。审计会检查常见路径、账户标识和凭据模式，不能替代对最终 Git 暂存清单的人工复核。商标、资产来源与衍生轮廓的许可说明见根目录 NOTICE、THIRD_PARTY_NOTICES.md 和 assets/liveries/NOTICE.md。

`qa/server17.cjs` 在回环服务和离线入口验证资源及移动界面。`qa/behavior17.cjs` 通过真实鼠标和键盘事件驱动离线入口。绘制时间记录从点击到主线程提交 WebGL 指令，不能当成显示器实际呈现时间。两项报告写至 `第十七阶段验收/`。与旧版对照的专项另需冻结提交 `e723838`、历史资料及对应测试环境。基线存放在本地 `.stage17-qa/frozen/`，不写入公开源码包。源码 ZIP 可独立构建当前应用，旧版代码和旧验收资料仅用于复现历史对照。
