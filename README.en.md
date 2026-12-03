# Schedule OS

<p align="center"><a href="README.zh.md"><kbd>简体中文</kbd></a> · <strong>English</strong></p>

<p align="center"><img src="public/logo-160.svg" srcset="public/logo-320.svg 2x" alt="" width="128" height="128" /></p>

Schedule OS is a Windows desktop app for personal planning. Break a long project into steps, put the next one on the calendar, and record what you actually got done. You don't need an account, and your projects and records stay on your computer.

## Download and install

Open [GitHub Releases](https://github.com/O-u-i/Schedule-OS/releases/latest). Under `Assets`, download the Windows installer ending in `_x64-setup.exe`.

The published installer is **v2.3.0**; the source in this repository is **2.6.1**. This guide describes the source. Run it from source to use the Markdown goal outline, weekly routine reference, or local plan exchange. The current app defaults to Simplified Chinese. You can switch to English in the app.

## Start with one project

Say you want to organize your photos:

1. Open **Projects & canvas** and create a project. Add nodes for sorting the photos, making albums, and backing them up. Drag between node handles to connect steps that depend on one another.
2. Open **Calendar & check-ins** and drag the project onto a date. Add one-off events separately; they don't need a project. Leave an event in the pending list if you haven't picked a date.
3. Update a node or submit progress after doing the work. Recurring projects support check-ins, and the desktop widget lets you see and update today's schedules.

![Project library and work tree canvas](docs/screenshots/workspace-zh.png)

*An earlier development build in a browser, using synthetic data. The current layout may differ.*

## Weekly reference and goal outline

**Weekly routine reference** shows fixed times separately from the routines you can adjust. Editing a routine template does not create recurring schedules or check you in. The weekly reference and calendar share the same one-off events. Leave the start time blank if you don't know it yet.

If you keep plans in Markdown, open **Goal outline** and choose a local `index.md`. The app reads only the files listed in the index and displays their themes, projects, and stages. **Upcoming priorities** and **Timeline** read a separate `reference-schedule.json` file. When the outline changes, those views keep the outline version used by the schedule and flag the mismatch. Reference views don't change your actual progress. See the [Markdown outline guide](docs/reference-outline.md) for file formats and build steps.

## Data, backups, and plan exchange

The app stores adopted plans, schedules, and actual records in local SQLite. There is no cloud sync, team collaboration, or built-in planning model.

- To back up or move to another computer, open **Data migration & restore** in **Settings** to export or restore a ZIP. Back up before upgrading. Back up your Markdown reference files separately, and set up your weekly routine template again after moving; the ZIP doesn't include either.
- To exchange plans, open **Exchange with Athena** in **Settings**, select a local directory outside Git worktrees, and export `snapshot.json`. An external planner can use it to prepare a `*.plan.json` package. Review the changes in the app and confirm before they are written to the database. If the database changed in the meantime, export a fresh snapshot and preview a new package. See the [plan exchange protocol](docs/planning-bridge.md).

Keep real plans, health information, databases, exchange files, and backups outside Git worktrees. Don't attach them to issue reports.

## Run from source

On Windows, install Node.js 22 (at least 22.12), Rust stable with the MSVC toolchain, and the [Tauri Windows prerequisites](https://v2.tauri.app/start/prerequisites/#windows), including Visual Studio C++ Build Tools, the Windows SDK, and WebView2.

```powershell
git clone https://github.com/O-u-i/Schedule-OS.git
cd Schedule-OS
npm.cmd ci
npm.cmd run tauri dev
```

Before submitting changes, run these checks:

```powershell
node scripts/verify-brand.mjs
npm.cmd test
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run build
cargo test --manifest-path src-tauri/Cargo.toml
```

Run `npm.cmd run tauri -- build --bundles nsis` to build a per-user Windows installer. The tray, widget, and database upgrades still need separate checks on Windows after building.

The interface uses React and TypeScript. The desktop app uses Tauri 2 and Rust. See the [work tree design](docs/worktree-architecture.md) and [changelog](CHANGELOG.md) for details.

## Feedback and license

Report bugs in [GitHub Issues](https://github.com/O-u-i/Schedule-OS/issues). Include the app version, steps to reproduce, and sanitized logs. Use fictional data in examples.

The source code is licensed under [MIT](LICENSE). See the [third-party notices](THIRD_PARTY_NOTICES.md) for dependency licenses. The logo artwork is outside the MIT license. [Separate permission](THIRD_PARTY_NOTICES.md#sorenst) covers public display on the Sorenst blog and distribution with that site.
