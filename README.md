# 波音 737-800 / CFM56-7B 三维研习室

**[v1.1.0 · Rust / WebAssembly](https://github.com/awaa4962-coder/737-800-no-winglets/releases/tag/v1.1.0)** 是当前正式版。在线整机、发动机和离线版均使用 Rust 运行时。

面向航线机务课堂的交互式三维模型，采用 737-800 平翼尖构型。学员可以沿机身绕机检查、开关舱门与勤务盖板、原位剖视发动机与内外涵气流，并在机坪演练接电、接气和加油管线连接。三套外观支持素色、紫孔雀 B-5701 和蓝鲸鲨 JA05RK。

| 入口 | 地址 |
| --- | --- |
| 整机研习室 | [打开整机](https://737-800.no-winglets.workers.dev/) |
| 独立发动机剖视 | [打开发动机](https://737-800.no-winglets.workers.dev/engine.html) |
| 完整离线包 | [下载 v1.1.0](https://github.com/awaa4962-coder/737-800-no-winglets/releases/download/v1.1.0/737-800-v1.1.0-offline.zip) · [校验值](https://github.com/awaa4962-coder/737-800-no-winglets/releases/download/v1.1.0/SHA-256.txt) |
| 部署版本对应源码与构建脚本 | [下载 source.zip](https://737-800.no-winglets.workers.dev/source.zip) |

完整解压离线包，保留两个 HTML 的原文件名和目录结构，即可离线切换整机与发动机。部署或离线运行均需浏览器支持 WebGL2 和 DecompressionStream。

v1.1.0 的 36 组迁移检查中，13 组完整通过，23 组仅覆盖部分操作。舱内细节、剖视和地勤操作与旧版仍有差异。本项目仅供教学演示，不能作为实际维修或放行依据。

## 构建当前版本

`apps/airframe` 和 `apps/engine` 分别生成整机与发动机。Rust 负责几何、相机、交互、动画、教学状态和 WebGL2 渲染队列。浏览器端处理 WebGL2 调用、DOM、输入、图片解码、异步加载和 Worker 消息。

安装 Rust 稳定工具链、Python 3 和 Node.js 22 或更新版本。构建细节见 [xtask 使用说明](xtask/README.md)。

```sh
rustup target add wasm32-unknown-unknown
cargo test --workspace --locked
cargo test --locked --manifest-path qa/inspection/Cargo.toml
cargo xtask check-wasm
npm ci --prefix xtask --ignore-scripts
cargo xtask build --release --web --offline --source
cargo xtask audit --artifacts --privacy --licenses --runtime
python -m http.server 8000 --bind 127.0.0.1 --directory target/candidate/dist-web
```

在浏览器打开 [整机](http://127.0.0.1:8000/) 或 [发动机](http://127.0.0.1:8000/engine.html)。离线版可直接打开 `target/candidate/` 下的两个 HTML。分发时须提供对应的 `dist-web/source.zip`、许可证和署名。基线复测在原仓库中完成，旧运行时和历史验收材料不打入 Rust 网站。

### 静态部署

将 `target/candidate/dist-web/` 的完整内容发布到站点根目录，保留 `_headers`。请按原始字节传输 `packs/*.bin`，浏览器会校验并解压分包。Cloudflare Workers Static Assets 默认读取这个目录。执行构建与审计后，在已授权的账号下预检并部署。

```sh
npx wrangler deploy --dry-run
npx wrangler deploy
```

从 v1.1.0 标签或其源码包复现部署时，请显式执行 `npx wrangler deploy --assets ./target/candidate/dist-web`。该标签保留了发布当时的配置。

<details>
<summary>旧版 JavaScript / Three.js 构建和对照测试</summary>

旧版保留在 `dist/`，仅供历史复测。以下命令不会生成当前版本的交付件。

在本目录执行下列命令。使用 Python 3.11 或更新版本、Pillow 及 esbuild 可执行文件。构建器使用 Pillow 检查待发布图片元数据。可执行 `python -m pip install Pillow` 安装该依赖，并将 esbuild 放在 PATH 中，或通过两个构建脚本的 `--esbuild` 参数指定。浏览器需要支持 WebGL 2 和 DecompressionStream。

```sh
python tools/build-web.py
python -m http.server 8000 --bind 127.0.0.1 --directory dist-web
```

浏览器打开 [本地整机](http://127.0.0.1:8000/) 或 [本地发动机](http://127.0.0.1:8000/engine.html)。生成旧版离线文件时，执行下列命令。

```sh
python tools/standalone.py
```

此命令会在上级目录生成 `737-800 三维研习室.html` 和 `CFM56-7B 发动机剖视.html`，均可直接在本地浏览器打开。重建两种交付件使用随源代码提供的成品 WebP；重新绘制彩绘时，可用装有 Pillow、NumPy、OpenCV 的 Python 执行 `python tools/make-livery-art.py`。

模型可切换轴测、侧视、俯视和正视。公开包与离线版使用实时三维模型；历史三视工程图、摄影参考和验收图册均不随包分发。

### 旧版可选的 Rust 几何内核

旧版默认使用 JavaScript，无需 Rust。若要比较网格简化性能，请安装 Cargo 和 `wasm32-unknown-unknown` 标准库，在运行上述两个构建脚本前设置环境变量 `AIRFRAME_RUST_LOD=1`。可先用 `python tools/build_kernel.py` 验证编译。整机首屏继续使用现有 Worker，预热完成后新建的批次才使用 WebAssembly。浏览器不支持时沿用 JavaScript。独立发动机不加载此模块。

### 旧版对照测试

在有 Chromium 或 Edge 的测试机上，生成默认的两种交付件后运行 `python tools/phase16-acceptance.py --record --all --resume --assemble`。原生显卡验收使用 Windows ANGLE / D3D11，软件测试使用 SwiftShader。将 Rust 构建另存到 `.stage16-qa/candidate`，可按下列方式在 PowerShell 比较同一批几何和真实交互。测试不会改动线上站点。

```powershell
$env:AIRFRAME_RUST_LOD = '1'
python tools/standalone.py --output-dir .stage16-qa/candidate
python tools/build-web.py --output-dir .stage16-qa/candidate/dist-web
node rust/geometry-kernel/tests/differential.cjs .phase16-kernel/target/wasm32-unknown-unknown/release/geometry_kernel.wasm
$env:NG_VERIFY_RELEASE = (Resolve-Path '.stage16-qa/candidate').Path
$env:NG_VERIFY_WEB = (Resolve-Path '.stage16-qa/candidate/dist-web').Path
$env:NG_JS_CONTROL = (Resolve-Path '../737-800 三维研习室.html').Path
$env:NG_VERIFY_ANGLE = 'd3d11'
node tools/verify.cjs --kernel16 .stage16-qa/kernel
node tools/verify.cjs --pilot16 .stage16-qa/pilot
node tools/verify.cjs --server .stage16-qa/server
```

如需第三组基线，在运行 `--kernel16` 前将 `NG_LOD_BASELINE` 指向第十五阶段的 `dist/workers/batch-lod.js`。上述环境变量只需用于当前测试进程，切回默认构建时请使用新的终端。

</details>

## 开源与资产权利

原创软件与原创程序化几何使用 **AGPL-3.0-only**。部署者应向所有通过网络使用其修改版的用户提供该版本的完整对应源码和构建脚本。当前站点使用上表的固定源码下载地址，并公开[软件许可](https://737-800.no-winglets.workers.dev/LICENSE.txt)、[项目声明](https://737-800.no-winglets.workers.dev/NOTICE.txt)与[第三方资产说明](https://737-800.no-winglets.workers.dev/THIRD_PARTY_NOTICES.md)。

这是一项非商业教学演示。航空商标、徽标及涂装属于各自权利人。Three.js、机库、环境光贴图、照片描边及工程参考的具体来源与授权范围见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。软件许可全文见 [LICENSE](LICENSE)，项目权利说明见 [NOTICE](NOTICE)。
