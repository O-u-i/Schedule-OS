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

`public/logo.svg`, its UI/README aliases and `src-tauri/icon-source.svg` preserve the owner-supplied original SVG byte-for-byte. The SVG embeds a PNG; it is not a vector tracing. The original embedded image is bundled unchanged, and Windows PNG/ICO assets are rendered at required sizes from that image. Original authorship and artwork licensing have not been independently established; the source-code MIT license does not assert ownership of, or relicense, the artwork. Redistribution rights must be assessed separately from the code license.

`public/logo.svg`、界面与 README 别名及 `src-tauri/icon-source.svg` 逐字节保留项目所有者提供的原始 SVG。原件内嵌 PNG，并非矢量描摹；内嵌原图未经改动随源码保存，Windows PNG/ICO 按系统所需尺寸从同一原图生成。图稿原始作者与许可尚未独立核实；源码 MIT 许可不代表对图稿主张所有权或重新授权，图稿再分发权利须与代码许可分开判断。
