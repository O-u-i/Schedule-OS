# Third-party dependencies

This project license does not replace the licenses of dependencies. No private website code, fonts, images or components were copied for the planning UI. It uses repository-native React/CSS and installed dependencies; it is not a reusable distribution of a private design system.

## Direct JavaScript runtime dependencies

| Dependency | Locked version | Declared license |
| --- | --- | --- |
| @tauri-apps/api | 2.11.1 | Apache-2.0 OR MIT |
| @tauri-apps/plugin-autostart | 2.5.1 | MIT OR Apache-2.0 |
| @tauri-apps/plugin-dialog | 2.7.2 | MIT OR Apache-2.0 |
| @tauri-apps/plugin-process | 2.3.1 | MIT OR Apache-2.0 |
| @tauri-apps/plugin-sql | 2.4.0 | MIT OR Apache-2.0 |
| @xyflow/react | 12.11.2 | MIT |
| react | 19.2.8 | MIT |
| react-dom | 19.2.8 | MIT |
| react-markdown | 10.1.0 | MIT |
| react-router-dom | 7.18.1 | MIT |
| remark-gfm | 4.0.1 | MIT |

## Direct Rust dependencies (including build tooling)

| Dependency | Locked version | Declared license |
| --- | --- | --- |
| chrono | 0.4.45 | MIT OR Apache-2.0 |
| pulldown-cmark | 0.13.5 | MIT |
| rusqlite | 0.32.1 | MIT |
| serde | 1.0.229 | MIT OR Apache-2.0 |
| serde_json | 1.0.151 | MIT OR Apache-2.0 |
| sha2 | 0.10.9 | MIT OR Apache-2.0 |
| tauri | 2.11.5 | Apache-2.0 OR MIT |
| tauri-build | 2.6.3 | Apache-2.0 OR MIT |
| tauri-plugin-autostart | 2.5.1 | Apache-2.0 OR MIT |
| tauri-plugin-dialog | 2.7.2 | Apache-2.0 OR MIT |
| tauri-plugin-process | 2.3.1 | Apache-2.0 OR MIT |
| tauri-plugin-single-instance | 2.4.3 | Apache-2.0 OR MIT |
| tauri-plugin-sql | 2.4.0 | Apache-2.0 OR MIT |
| zip | 8.6.0 | MIT |

## Distribution boundary

The tables are direct-dependency metadata, not a complete transitive license audit. Exact versions and dependency trees are in package-lock.json and src-tauri/Cargo.lock. Before distributing binaries, preserve applicable copyright/license files for bundled dependencies, transitive libraries and platform components (including SQLite/WebView2). Development tools retain their own licenses as recorded in their packages. This reset adds the MIT-licensed `react-markdown` and `remark-gfm` packages for safe Markdown rendering.

## Logo artwork / 标志图稿

`public/logo.svg`、界面与 README 别名及 `src-tauri/icon-source.svg` 逐字节保留项目所有者提供的 SVG。SVG 内嵌原始 PNG，Windows PNG/ICO 也由这张图生成。图稿不在源码 MIT 许可范围内；下方的专项许可不改变图稿权属，也不向公众授予通用使用许可。

`public/logo.svg`, its UI and README aliases, and `src-tauri/icon-source.svg` preserve the SVG supplied by the project owner byte-for-byte. It embeds the original PNG, which is also the source for the Windows PNG and ICO assets. The source code's MIT license does not cover the artwork. The permission below does not change its ownership or grant a general license to the public.

### Sorenst

Schedule OS 项目维护者授权 Sorenst 博客运营方复制、托管和公开展示下方指定版本的标志，并随 Sorenst 网站构建产物分发，用于在该站介绍 Schedule OS。许可涵盖 [`public/logo.svg`](public/logo.svg) 及其内嵌 PNG。为适配网页，可以等比缩放、制作缩略图或转换文件格式，图案须保持不变。许可仅限 Sorenst 的上述用途，不授予访客或其他第三方独立使用或再分发的权利；既有版权或署名要求不变。

The Schedule OS maintainer grants the Sorenst blog operator permission to copy, host, and publicly display the version of the logo identified below and to distribute it as part of the Sorenst site build, for the purpose of presenting Schedule OS on that site. This permission covers [`public/logo.svg`](public/logo.svg) and its embedded PNG. The operator may resize it proportionally, make thumbnails, or convert file formats for the site without changing the artwork. This grant is limited to that use by Sorenst. It does not grant visitors or other third parties permission to reuse or redistribute the artwork independently. Existing copyright and attribution requirements still apply.

原件 / Source SHA-256 (`public/logo.svg`): `c78a2db5f89e9bd9e55c44f28d87aed251cc8769478ef12a74544381f565741b`
