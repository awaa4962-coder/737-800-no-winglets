# 波音 737-800 / CFM56-7B 三维研习室

面向航线机务课堂的交互式三维模型，采用 737-800 平翼尖构型。学员可以沿机身绕机检查、开关舱门与勤务盖板、原位剖视发动机与内外涵气流，并在机坪演练接电、接气和加油管线连接。三套外观支持素色、紫孔雀 B-5701 和蓝鲸鲨 JA05RK。

| 入口 | 地址 |
| --- | --- |
| 整机研习室 | [打开整机](https://737-800.no-winglets.workers.dev/) |
| 独立发动机剖视 | [打开发动机](https://737-800.no-winglets.workers.dev/engine.html) |
| 部署版本对应源码与构建脚本 | [下载 source.zip](https://737-800.no-winglets.workers.dev/source.zip) |

## 本地运行与构建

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

## 开源与资产权利

原创软件与原创程序化几何使用 **AGPL-3.0-only**。部署者应向所有通过网络使用其修改版的用户提供该版本的完整对应源码和构建脚本。当前站点使用上表的固定源码下载地址，并公开[软件许可](https://737-800.no-winglets.workers.dev/LICENSE.txt)、[项目声明](https://737-800.no-winglets.workers.dev/NOTICE.txt)与[第三方资产说明](https://737-800.no-winglets.workers.dev/THIRD_PARTY_NOTICES.md)。

这是一项非商业教学演示。航空商标、徽标及涂装属于各自权利人。Three.js、机库、环境光贴图、照片描边及工程参考的具体来源与授权范围见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。软件许可全文见 [LICENSE](LICENSE)，项目权利说明见 [NOTICE](NOTICE)。
