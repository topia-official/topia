<div align="center">

# Topia (桃源)

**A local-first, cross-platform knowledge base, multi-view database, and AI-native workspace.**

English | [简体中文](README.zh-CN.md)

[![Latest Release](https://img.shields.io/github/v/release/topia-official/topia?style=flat-square&color=1f6f54)](https://github.com/topia-official/topia/releases/latest)
[![License](https://img.shields.io/badge/License-AGPL--3.0%20%2B%20Commercial-blue?style=flat-square)](LICENSE)
[![Platforms](https://img.shields.io/badge/Platform-macOS%20%7C%20Windows%20%7C%20Linux-555?style=flat-square)](https://github.com/topia-official/topia/releases/latest)
[![GitHub Stars](https://img.shields.io/github/stars/topia-official/topia?style=flat-square)](https://github.com/topia-official/topia/stargazers)

[**Download Latest Release**](https://github.com/topia-official/topia/releases/latest) · [**Report Bug / Request Feature**](https://github.com/topia-official/topia/issues) · [**Commercial Licensing**](LICENSE-COMMERCIAL.md)

</div>

---

## Download & Install

Download the latest prebuilt installer from [**GitHub Releases**](https://github.com/topia-official/topia/releases/latest):

| Platform | Architecture | Installer |
| :--- | :--- | :--- |
| **macOS** | Apple Silicon (M1–M4) | `Topia-*-arm64.dmg` / `.zip` |
| **macOS** | Intel (x64) | `Topia-*-x64.dmg` / `.zip` |
| **Windows** | x64 | `Topia-Setup-*-x64.exe` |
| **Linux** | x86_64 | `Topia-*-x86_64.AppImage` / `Topia-*-amd64.deb` |

> **macOS first-launch note:** Community builds use ad-hoc signing (not yet Apple-notarized). After dragging `Topia.app` to Applications, choose either option:
> 1. **GUI**: Try opening Topia → click **Done** → open **System Settings → Privacy & Security** → click **Open Anyway**.
> 2. **Terminal**: Run once:
>    ```bash
>    xattr -cr /Applications/Topia.app
>    ```
> **Windows SmartScreen:** If Windows Defender SmartScreen prompts on first launch, click **More info → Run anyway**.

---

## Preview

### Clean Local-First Workspace
![Topia Workspace](docs/screenshots/topia-workspace.png)

### Built-in Topia AI Sidebar
![Topia Workspace and Built-in AI Sidebar](docs/screenshots/topia-ai-workspace.jpg)

### Local Multi-View Databases
![Topia Local Multi-View Database](docs/screenshots/topia-database.png)

### Third-Party Plugins & Safe Mode
![Topia Third-Party Plugins](docs/screenshots/topia-plugins.png)

---

## Why Topia?

| Capability | Topia | Typical Cloud Workspaces | Plain Markdown Vaults |
| :--- | :--- | :--- | :--- |
| **Data Ownership** | 100% local SQLite + deduplicated attachments | Cloud-hosted | Local `.md` files |
| **Usage Limits** | Zero limits (blocks, pages, DB rows, file size) | Block / 5 MB upload limits on free tiers | No limits |
| **Multi-View Databases** | Native 8 views + Relations + Rollups + Formula 2.0 | Native | Requires community plugins |
| **Built-in AI** | BYOK (OpenAI, DeepSeek, Ollama, custom endpoints) | Paid add-on, cloud-only | Requires community plugins |
| **AI Agent Access (MCP)** | Built-in local MCP server (read & write) | Cloud API / rate-limited | Third-party tooling |
| **Offline First** | Full functionality offline | Limited offline cache | Full functionality offline |

---

## Key Features

### Block-Based Rich Editor
- **Fluid Editing**: Custom Block Tree paired with lightweight inline ProseMirror, full CJK IME protection, Markdown shortcuts, `/` slash commands, selection Bubble Menu, and block action menus (`Search actions...`, Turn into, Move to, word count).
- **Rich Layouts**: Four-zone drag-and-drop multi-column layouts, KaTeX math equations, synced blocks, floating page outline, and global page typography settings.

### 8-View Local Databases
- **Views**: Table, Board, Timeline (Gantt), Calendar, List, Gallery, Chart (Bar / Line / Donut), and Form (local forms with response tracking).
- **Relational Power**: Bidirectional Relations, Rollups, Formula 2.0 evaluator, linked database views, and Side Peek record drawers.

### Built-in Topia AI (BYOK) & Unified MCP
- **Bring Your Own Key**: Supports DeepSeek, OpenAI, SiliconFlow, local Ollama, and any OpenAI-compatible endpoint with per-provider isolated credentials and model pickers.
- **Multi-Tab Agent Sidebar**: Up to 3 concurrent conversations with persistent history, inline clickable page citations, reasoning effort controls, and direct access to Topia's local MCP tools (edit blocks, create databases, add comments, adjust typography, write CSS snippets).

### Plugins, Sync & Data Sovereignty
- **Third-Party Plugins & CSS Snippets**: Local `plugins/` extension host with Safe Mode, dedicated plugin detail/settings views, topbar/panel/settings APIs, plus live `snippets/` CSS customization.
- **Flexible Sync**: Multi-workspace hot switching, cloud-drive-safe sync (OneDrive / iCloud Drive / Dropbox via immutable snapshots without corrupting SQLite), and custom WebDAV / NAS / HTTP sync.
- **Portability & Recovery**: Import Markdown/CSV folders, export clean Markdown, local snapshots, Trash recovery, and full page version history with diff preview and one-click restore.

<details>
<summary><strong>Under the Hood Architecture</strong></summary>

- **Core Engine (`@topia/core`)**: Unified Block Graph + Collection + CollectionView + atomic Transaction engine with global Undo/Redo.
- **Storage**: Built-in runtime `node:sqlite` (WAL mode + FTS5 full-text search for English & CJK) with SHA-256 content-addressed local attachment storage.
- **Monorepo Packages**: `packages/core`, `packages/editor`, `packages/database`, `apps/mcp`, and `apps/desktop`.

</details>

---

## Plugin Development

Topia loads community plugins directly from `<workspace>/plugins/<plugin-id>/` and ships with a built-in starter plugin (`pomodoro-focus`) plus an API reference (`PLUGIN_API.md`) in your workspace plugins folder.

Open **Settings → Community Plugins** inside Topia to toggle Safe Mode, configure individual plugins, or reveal your plugins folder.

---

## External AI Integration (MCP Server)

Topia ships with a local MCP server (`topia-mcp`) so external agents like **Claude Desktop**, **Cursor**, **Codex**, and **Antigravity** can read and edit your workspace directly.

The easiest way is to open **Settings → AI → External AI (MCP)** inside Topia and click **Copy Config** for your client.

If you are running from a local source checkout, build first (`npm run build`) and add:

```json
{
  "mcpServers": {
    "topia": {
      "command": "node",
      "args": ["/absolute/path/to/topia/apps/mcp/dist/index.js"],
      "env": {
        "TOPIA_WORKSPACE_DIR": "/absolute/path/to/workspace",
        "TOPIA_MCP_READONLY": "0"
      }
    }
  }
}
```

Set `TOPIA_MCP_READONLY` to `"1"` to expose read-only tools.

- **Inspect workspace**: Call `get_workspace_info` to check the bound workspace path, spaces, and available tools.
- **Edit content safely**: Call `read_page` with `format: "json"` to obtain block IDs and versions, then call `edit_blocks` with `expectedVersion` for atomic, rollback-safe updates.
- **Query databases**: Call `get_database` to inspect property and view IDs, then `query_database` with filters, sorts, and `nextCursor` pagination.
- **Review & recover**: Use `list_comments`, `add_comment`, `resolve_comment`, `get_page_history`, `list_trash`, and `restore_from_trash`.

---

## Build from Source

**Prerequisites**: Node.js **22+** (required for built-in `node:sqlite`) and `npm`.

```bash
git clone https://github.com/topia-official/topia.git
cd topia
npm install
npm run dev
```

New installations default to `~/.topia/default`. You can override the workspace directory via `TOPIA_WORKSPACE_DIR` or create/switch workspaces inside the app.

### Scripts

```bash
npm run build      # Build all 5 workspaces (core, editor, database, mcp, desktop)
npm run typecheck  # Strict TypeScript typechecking across the monorepo
npm run test       # Run unit tests for core, editor, database, and mcp
```

### Package Desktop Installers Locally

```bash
npm run build
npx --workspace=@topia/desktop electron-builder --config apps/desktop/electron-builder.yml
```

Artifacts are written to `apps/desktop/release/`. Pushing a `v*` tag (e.g., `git tag v0.2.0 && git push origin v0.2.0`) automatically triggers GitHub Actions to build macOS, Windows, and Linux installers and create a Draft Release.

---

## Roadmap & Contributing

- [x] Local block-graph engine (`node:sqlite` + FTS5) & 8-view databases
- [x] Built-in BYOK AI sidebar + unified local MCP server
- [x] Community plugin runtime, Safe Mode, and CSS snippets
- [x] Cross-platform GitHub Releases CI (macOS / Windows / Linux) & in-app update checker
- [ ] Expanded plugin SDK (editor extensions, custom slash commands, database hooks)
- [ ] In-app community plugin directory & one-click installs
- [ ] Signed/notarized macOS & Windows builds with seamless auto-updates

Bug reports, feature requests, and pull requests are welcome via [GitHub Issues](https://github.com/topia-official/topia/issues).

---

## License

Topia is dual-licensed under **GNU AGPL-3.0** and a **Commercial License**:

- **Personal & Open-Source Use**: Free to use, modify, and redistribute under the terms of [GNU AGPL-3.0](LICENSE) (derivative works must also be released under AGPL-3.0).
- **Commercial / Closed-Source Licensing**: For proprietary customization, white-label distribution, or closed-source embedding, see [LICENSE-COMMERCIAL.md](LICENSE-COMMERCIAL.md).
