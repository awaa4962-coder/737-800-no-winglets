# 第三方软件、资产及权利说明

## Rust 候选版的资源路径

Rust 候选版通过自有 WebGL2 绑定绘制。对应源代码包中的 `assets/hangar/` 与 `assets/liveries/` 沿用下列机库、HDR、标志及涂装的权利说明。轮廓文件与署名见 [彩绘资产说明](assets/liveries/NOTICE.md)。旧版的 Three.js 与 Earcut 许可保留在下文便于核对旧版本。Cargo 工作区只使用本项目本地 crate 和 Rust 标准库。

## 渲染软件

- **Three.js r180**。本地的 `dist/vendor/three.core.js`、`three.module.js` 与同目录 Three.js 附加模块使用 MIT License，版权归 2010–2025 three.js authors。再分发源码、压缩版或嵌入 HTML 的副本时须保留原版权和许可声明。见 [本地完整 MIT 许可](dist/vendor/THREE-LICENSE.txt) 及 [Three.js 项目](https://github.com/mrdoob/three.js)。
- **Mapbox Earcut 3.0.1**。Three.js 的 `three.core.js` 内含此多边形三角剖分实现，许可为 ISC。下列通知随包含该实现的版本保留。[上游版本与许可](https://github.com/mapbox/earcut/blob/v3.0.1/LICENSE)

```text
ISC License

Copyright (c) 2024, Mapbox

Permission to use, copy, modify, and/or distribute this software for any purpose
with or without fee is hereby granted, provided that the above copyright notice
and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND
FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS
OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER
TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF
THIS SOFTWARE.
```

## 机库模型与环境光

| 文件 | 作品、作者与使用方式 | 许可 |
| --- | --- | --- |
| `dist/hangar/aircraft-hangar.glb` | tevy.dev 的 **Aircraft Hangar**，含模型及内嵌材质。GLB 的 `asset.copyright` 与发布页均标注 CC0。 | [资产页](https://tevy.dev/models/aircraft-hangar) · [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `dist/hangar/hangar-interior.hdr` | Poly Haven 的 **Hangar Interior**，Dimitrios Savva 摄影，Jarod Guest 处理。使用 1K Radiance HDR 版进行面积采样缩小至 256 × 128 并重编码 RGBE。重建文件与仓库版本逐字节相同。 | [资产与署名](https://polyhaven.com/a/hangar_interior) · [Poly Haven 许可](https://polyhaven.com/license) |

## 照片描边与涂装

**`dist/livery-marks.js` 是单独依 CC BY-SA 2.0 分发的衍生轮廓文件。** `tools/trace-livery-marks.py` 从照片裁取徽标和题字，分离色彩、提取并简化轮廓，再按机身左右侧定位。该声明也适用于随网页、离线 HTML 或缓存分包分发的同一组轮廓。保留署名、来源、变更说明及相同方式共享条款。[CC BY-SA 2.0 许可](https://creativecommons.org/licenses/by-sa/2.0/)

| 照片作者 | 照片及所用内容 | 许可 |
| --- | --- | --- |
| byeangel | B-5701 紫孔雀，仁川。徽标与机身题字轮廓。[原图与署名](https://commons.wikimedia.org/wiki/File:B-5701_-_China_Eastern_Airlines_-_Boeing_737-89P%28WL%29_-_Purple_Peacock_Livery_-_ICN_%2817124230620%29.jpg) | CC BY-SA 2.0 |
| byeangel | B-5701 紫孔雀，广州。另一侧题字等轮廓。[原图与署名](https://commons.wikimedia.org/wiki/File:B-5701_-_China_Eastern_Airlines_-_Boeing_737-89P%28WL%29_-_Purple_Peacock_Livery_-_CAN_%289682381409%29.jpg) | CC BY-SA 2.0 |
| Steven Byles | JA05RK，东京羽田，2022-12-01。垂尾鹤丸徽标轮廓。[原图与署名](https://commons.wikimedia.org/wiki/File:JAPAN_TRANSOCEAN_AIR_B737-800_JA05RK_HND_RJTT_01-DEC-2022_%2852544462238%29.jpg) | CC BY-SA 2.0 |

`dist/liveries/peacock-body.webp`、`peacock-fin.webp`、`jinbei-body.webp` 为本项目根据实机彩绘绘制的透明贴图。两侧的字样与徽标另由矢量层叠加。项目仅能许可自身原创的生成程序；航空公司徽标、书法字样、鲸鲨和紫孔雀彩绘美术的权利归原权利人。摄影作者授予的 CC 许可仅涵盖其有权许可的部分。再利用相关图形时请分别核对底层美术与商标权。[项目声明](NOTICE) · [CC 对商标权的说明](https://creativecommons.org/faq/#does-a-creative-commons-license-applied-to-a-work-provide-trademark-protection)

## 工程图及数据

早期内部建模以 Boeing 的 **737-800 平翼尖机场规划三视图** 校核外形和尺寸。其图纸受 Boeing 网站条款约束。公开版本、对应源码和离线版均不分发原始 DXF、压缩包、三视图线稿或其图片；整机放样使用量测尺寸、截面站位和机身截面修正系数。发动机短舱外缘和进气喉口由各自的宽度、高度与下缘曲率参数生成。摄影参考及验收图册保留在本地资料范围，未纳入公开源码许可。[Boeing 机场规划三视图](https://www.boeing.com/commercial/airports/3-view) · [Boeing 网站条款](https://www.boeing.com/terms-of-submission-and-privacy-policy/site-terms)

## 字体和构建工具

网页使用操作系统提供的字体栈，发布包不内嵌字体文件。Python、esbuild、Pillow、NumPy、OpenCV 等是开发或资产生成工具，按其各自项目许可获取；工具的安装包不随本站交付。
