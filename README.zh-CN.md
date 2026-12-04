<div align="center">

# Topia（桃源）

**100% 本地优先、跨平台的个人知识库、多视图数据库与 AI 原生工作空间。**

[English](README.md) | 简体中文

[![Latest Release](https://img.shields.io/github/v/release/topia-official/topia?style=flat-square&color=1f6f54)](https://github.com/topia-official/topia/releases/latest)
[![License](https://img.shields.io/badge/License-AGPL--3.0%20%2B%20Commercial-blue?style=flat-square)](LICENSE)
[![Platforms](https://img.shields.io/badge/Platform-macOS%20%7C%20Windows%20%7C%20Linux-555?style=flat-square)](https://github.com/topia-official/topia/releases/latest)
[![GitHub Stars](https://img.shields.io/github/stars/topia-official/topia?style=flat-square)](https://github.com/topia-official/topia/stargazers)

[**下载最新版本**](https://github.com/topia-official/topia/releases/latest) · [**问题反馈与建议**](https://github.com/topia-official/topia/issues) · [**商业授权说明**](LICENSE-COMMERCIAL.md)

</div>

---

## 下载与安装

前往 [**GitHub Releases**](https://github.com/topia-official/topia/releases/latest) 下载对应系统的安装包：

| 平台 | 架构 | 安装包 |
| :--- | :--- | :--- |
| **macOS** | Apple Silicon (M1–M4) | `Topia-*-arm64.dmg` / `.zip` |
| **macOS** | Intel (x64) | `Topia-*-x64.dmg` / `.zip` |
| **Windows** | x64 | `Topia-Setup-*-x64.exe` |
| **Linux** | x86_64 | `Topia-*-x86_64.AppImage` / `Topia-*-amd64.deb` |

> **macOS 首次打开提示「无法验证开发者 / 可能危害安全」？**
> 开源社区版目前采用免费 ad-hoc 签名（暂未购买 Apple 公证）。将 `Topia.app` 拖入「应用程序」后，任选一种方式即可正常打开：
> 1. **图形界面（推荐）**：尝试双击打开 → 点「完成」→ 打开 **系统设置 → 隐私与安全性** → 滑到底部点击 **「仍要打开」**。
> 2. **终端命令**：执行一次：
>    ```bash
>    xattr -cr /Applications/Topia.app
>    ```
> **Windows SmartScreen 提示**：首次运行如弹出安全提示，点击 **更多信息 → 仍要运行** 即可。

---

## 界面预览

### 沉浸式本地工作区
![Topia 本地工作区](docs/screenshots/topia-workspace.png)

### 内置 Topia AI 侧边栏
![Topia 主界面与内置 AI 侧边栏](docs/screenshots/topia-ai-workspace.jpg)

### 本地多视图数据库
![Topia 本地多视图数据库](docs/screenshots/topia-database.png)

### 第三方插件与安全模式
![Topia 第三方插件管理](docs/screenshots/topia-plugins.png)

---

## 为什么选择 Topia？

| 维度 | Topia（桃源） | 传统云端知识库 | 纯 Markdown 笔记 |
| :--- | :--- | :--- | :--- |
| **数据主权** | 100% 本地 SQLite + 去重附件库 | 云端托管 | 本地 `.md` 文件 |
| **使用额度** | 零限制（不限块数、条数与附件大小） | 免费版常限块数 / 5MB 上传 | 无限制 |
| **多视图数据库** | 原生 8 种视图 + 双向关联 + Formula 2.0 | 原生支持 | 需依赖社区插件拼接 |
| **内置 AI** | 自带 Key（DeepSeek / OpenAI / Ollama / 中转） | 需付费订阅、云端处理 | 需安装第三方插件 |
| **AI Agent 读写（MCP）** | 内置本地 MCP Server（支持安全读写） | 云端 API / 有频控 | 需外部工具桥接 |
| **离线体验** | 完整离线可用 | 离线缓存受限 | 完整离线可用 |

---

## 核心特性

### 块级富文本编辑器
- **流畅编辑体验**：自研 Block Tree + 块内轻量 ProseMirror，完整中文 IME 保护、Markdown 快捷输入、`/` 斜杠命令、划词 Bubble Menu、块操作菜单（`Search actions...` / Turn into / Move to / 字数统计）。
- **灵活排版布局**：四区拖拽自动多列分栏、KaTeX 数学公式、同步块、右侧悬浮大纲以及全局页面排版偏好。

### 8 种本地多视图数据库
- **多视图切换**：支持 Table、Board、Timeline（甘特图）、Calendar、List、Gallery、Chart（柱状 / 折线 / 环形图）和 Form（本地表单与响应记录）。
- **强关联能力**：支持双向 Relation 同步、Rollup 汇总、Formula 2.0 求值、链接视图与 Side Peek 记录抽屉。

### 内置 Topia AI（BYOK）与内外互通 MCP
- **自带 API Key**：支持 DeepSeek、OpenAI、硅基流动、本地 Ollama 及任意 OpenAI 兼容中转接口，按服务商独立保存密钥并支持搜索挑选模型。
- **多标签 Agent 侧边栏**：支持最多 3 个并发对话窗口与持久化历史记录、内联可跳转页面引用、推理强度切换，并直接调用本地 MCP 工具（修改正文、建多维表格、留审稿批注、调全局排版、写 CSS 样式片段）。

### 第三方插件、云同步与数据主权
- **插件与 CSS Snippets**：支持安全模式、本地 `plugins/` 扩展引擎（顶栏按钮、右侧面板、专属插件设置页）以及 `snippets/` 自定义 CSS 实时生效。
- **自由同步**：支持多工作区热切换、安全云盘同步（OneDrive / iCloud Drive / Dropbox，基于不可变快照与去重附件，不损坏 SQLite）以及 WebDAV / NAS / 自建 HTTP 服务同步。
- **迁移与恢复**：支持导入 Markdown 与 CSV 目录、干净 Markdown 导出、本地快照、回收站恢复以及页面版本历史（支持正文预览与一键恢复）。

<details>
<summary><strong>底层技术架构</strong></summary>

- **核心内核（`@topia/core`）**：统一 Block Graph + Collection + CollectionView + 原子 Transaction 事务引擎，支持全局 Undo/Redo。
- **本地存储**：基于运行时内置 `node:sqlite`（WAL 模式 + FTS5 中英文全文检索）与 SHA-256 内容寻址去重附件库。
- **Monorepo 结构**：包含 `packages/core`、`packages/editor`、`packages/database`、`apps/mcp` 与 `apps/desktop` 五个包。

</details>

---

## 插件开发

Topia 会自动扫描 `<workspace>/plugins/<plugin-id>/` 下的第三方插件，并随应用附带示例插件 `pomodoro-focus` 与接口文档 `PLUGIN_API.md`。

在应用内打开 **Settings → Community Plugins** 即可切换安全模式、配置插件参数或打开插件目录。

---

## 接入外部 AI 客户端（MCP Server）

Topia 内置本地 MCP Server（`topia-mcp`），支持 **Claude Desktop / Cursor / Codex / Antigravity** 直接读写当前工作区。

推荐方式：在应用内打开 **Settings → AI → External AI (MCP)**，按客户端一键复制配置即可。

如果是源码运行，先执行 `npm run build`，再在客户端 MCP 配置中添加：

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

将 `TOPIA_MCP_READONLY` 设为 `"1"` 后仅暴露只读工具。

- **核对工作区**：调用 `get_workspace_info` 查看当前绑定的目录、空间与可用工具。
- **安全修改正文**：先用 `read_page`（`format: "json"`）取得块 ID 和版本，再用 `edit_blocks` 传入 `expectedVersion` 执行原子修改，任一步失败自动回滚。
- **查询数据库**：用 `get_database` 获取属性和视图 ID，再用 `query_database` 指定筛选、排序与 `nextCursor` 分页。
- **审阅与恢复**：支持 `list_comments`、`add_comment`、`resolve_comment`、`get_page_history`、`list_trash` 与 `restore_from_trash`。

---

## 从源码构建与开发

**环境要求**：Node.js **22+**（底层依赖内置 `node:sqlite`）与 `npm`。

```bash
git clone https://github.com/topia-official/topia.git
cd topia
npm install
npm run dev
```

新安装默认使用 `~/.topia/default`，可通过 `TOPIA_WORKSPACE_DIR` 指定目录，也可在应用内创建和切换工作区。

### 常用命令

```bash
npm run build      # 构建 core / editor / database / mcp / desktop 全部 5 个包
npm run typecheck  # 全仓 TypeScript 严格检查
npm run test       # 运行 core / editor / database / mcp 全部单元测试
```

### 本地打包安装包

```bash
npm run build
npx --workspace=@topia/desktop electron-builder --config apps/desktop/electron-builder.yml
```

产物位于 `apps/desktop/release/`。推送 `v*` 标签（例如 `git tag v0.2.0 && git push origin v0.2.0`）会自动触发 GitHub Actions 构建 macOS / Windows / Linux 三端安装包并生成 Draft Release。

---

## 路线图与参与贡献

- [x] 本地块图谱内核（`node:sqlite` + FTS5）与 8 视图数据库
- [x] 内置 BYOK AI 侧边栏与统一本地 MCP Server
- [x] 第三方插件运行时、安全模式与 CSS Snippets
- [x] GitHub Actions 三端自动打包与内置版本更新检查
- [ ] 更丰富的插件 SDK（编辑器扩展、自定义斜杠命令、数据库钩子）
- [ ] 应用内社区插件市场与一键安装
- [ ] macOS / Windows 代码签名与无感自动更新

欢迎通过 [GitHub Issues](https://github.com/topia-official/topia/issues) 提交 Bug、功能建议或 Pull Request。

---

## 开源协议 · License

Topia（桃源）采用 **GNU AGPL-3.0 + 商业授权** 双协议：

- **个人与开源使用**：遵循 [GNU AGPL-3.0](LICENSE) 协议免费使用与二次开发（衍生版本须同等以 AGPL-3.0 开源）。
- **企业与商业闭源授权**：如需闭源定制、白标分发或商业嵌入式集成，请参阅 [商业授权说明（LICENSE-COMMERCIAL.md）](LICENSE-COMMERCIAL.md)。
