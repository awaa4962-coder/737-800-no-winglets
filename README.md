# 波音 737-800 / CFM56-7B 三维研习室

面向航线机务课堂的交互式三维模型，采用 737-800 平翼尖构型。学员可以沿机身绕机检查、开关舱门与勤务盖板、原位剖视发动机与内外涵气流，并在机坪演练接电、接气和加油管线连接。三套外观支持素色、紫孔雀 B-5701 和蓝鲸鲨 JA05RK。

| 入口 | 地址 |
| --- | --- |
| 整机研习室 | [打开整机](https://737-800.no-winglets.workers.dev/) |
| 独立发动机剖视 | [打开发动机](https://737-800.no-winglets.workers.dev/engine.html) |
| 部署版本对应源码与构建脚本 | [下载 source.zip](https://737-800.no-winglets.workers.dev/source.zip) |

## Rust 与 WebAssembly 候选版

第十七阶段在 `apps/airframe` 和 `apps/engine` 分别生成整机与发动机。Rust 持有几何、相机、交互、动画、教学状态和 WebGL2 渲染队列。浏览器端保留 WebGL2 调用绑定、DOM、输入、图片解码、异步加载和 Worker 消息通道。现有线上入口在完整验收前保持原版。

安装 Rust 稳定工具链、Python 3 和 Node.js。构建细节见 [xtask 使用说明](xtask/README.md)。

```sh
rustup target add wasm32-unknown-unknown
cargo test --workspace --locked
cargo test --locked --manifest-path qa/inspection/Cargo.toml
cargo xtask check-wasm
cargo xtask build --release --web --offline --source
cargo xtask audit --artifacts --privacy --licenses --runtime
python -m http.server 8000 --bind 127.0.0.1 --directory target/candidate/dist-web
```

在浏览器打开 [整机](http://127.0.0.1:8000/) 或 [发动机](http://127.0.0.1:8000/engine.html)。离线版可直接打开 `target/candidate/` 下的两个 HTML。分发时须提供对应的 `dist-web/source.zip`、许可证和署名。基线复测在原仓库中完成，旧运行时和历史验收材料不打入 Rust 网站。

## 上一版的本地运行与构建

在本目录执行下列命令。使用 Python 3.11 或更新版本、Pillow 及 esbuild 可执行文件。构建器使用 Pillow 检查待发布图片元数据。可执行 `python -m pip install Pillow` 安装该依赖，并将 esbuild 放在 PATH 中，或通过两个构建脚本的 `--esbuild` 参数指定。浏览器需要支持 WebGL 2 和 DecompressionStream。

```sh
python tools/build-web.py
python -m http.server 8000 --bind 127.0.0.1 --directory dist-web
```

访问 [本地整机](http://127.0.0.1:8000/) 或 [本地发动机](http://127.0.0.1:8000/engine.html)。静态服务器部署时原样上传整个 `dist-web/`，保留 `manifest.json`、`packs/`、源码与许可文件。浏览器负责解压 `packs/*.bin`，服务器须按原始二进制传输。Cloudflare Workers Static Assets 使用根目录的 `wrangler.jsonc` 和构建生成的 `_headers`，在完成账号授权后执行 `npx wrangler deploy`。

```sh
python tools/standalone.py
```

此命令会在上级目录生成 `737-800 三维研习室.html` 和 `CFM56-7B 发动机剖视.html`，均可直接在本地浏览器打开。重建两种交付件使用随源代码提供的成品 WebP；重新绘制彩绘时，可用装有 Pillow、NumPy、OpenCV 的 Python 执行 `python tools/make-livery-art.py`。

模型可切换轴测、侧视、俯视和正视。公开包与离线版使用实时三维模型；历史三视工程图、摄影参考和验收图册均不随包分发。

## 可选的 Rust 几何内核

默认构建使用 JavaScript，无需 Rust。若要比较网格简化性能，请安装 Cargo 和 `wasm32-unknown-unknown` 标准库，在运行上述两个构建脚本前设置环境变量 `AIRFRAME_RUST_LOD=1`。可先用 `python tools/build_kernel.py` 验证编译。整机首屏继续使用现有 Worker，预热完成后新建的批次才使用 WebAssembly。浏览器不支持时沿用 JavaScript。独立发动机不加载此模块。

### 验证构建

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

## 开源与资产权利

原创软件与原创程序化几何使用 **AGPL-3.0-only**。部署者应向所有通过网络使用其修改版的用户提供该版本的完整对应源码和构建脚本。当前站点使用上表的固定源码下载地址，并公开[软件许可](https://737-800.no-winglets.workers.dev/LICENSE.txt)、[项目声明](https://737-800.no-winglets.workers.dev/NOTICE.txt)与[第三方资产说明](https://737-800.no-winglets.workers.dev/THIRD_PARTY_NOTICES.md)。

这是一项非商业教学演示。航空商标、徽标及涂装属于各自权利人。Three.js、机库、环境光贴图、照片描边及工程参考的具体来源与授权范围见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。软件许可全文见 [LICENSE](LICENSE)，项目权利说明见 [NOTICE](NOTICE)。
