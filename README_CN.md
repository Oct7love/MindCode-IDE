# MindCode — AI 原生代码编辑器

MindCode 0.1.0 正在开发中，可用 Node.js 20 在本地运行。下文说明当前版本已接入的功能。

---

## 当前功能

- **AI 对话**支持 Claude 和 GPT，具体型号和能力见[模型目录](src/shared/models/catalog.ts)。当前版本通过 Claude 接入图片与工具调用，GPT 使用文本对话。自定义供应商管理仍在规划中。
- **编辑器**支持多标签、全局搜索、行内 AI 编辑、差异预览和代码索引。TypeScript 和 TSX 在编辑器中显示语法诊断，完整类型检查请使用项目的 TypeScript 命令。
- **文件编码**默认沿用打开时的编码。遇到乱码时，点击状态栏的编码名称，选“重新打开”再选择编码。要转换编码，选“下次保存”后保存文件。
- **设置**可调整字号、Tab 宽度、自动换行、小地图、行号、自动索引和提交前自动审查。
- **Git**支持暂存、提交和放弃工作区更改。代码审查使用本地规则检查暂存差异，不会将代码发送给模型。
- **调试**入口暂时隐藏。AI 面板中的 Debug 模式用于分析问题，不能启动调试器。

---

## 🚀 快速开始

### 安装

```bash
git clone https://github.com/Oct7love/MindCode-IDE.git
cd MindCode-IDE
npm install
```

### 启动

```bash
npm run dev
```

### 构建

```bash
# 构建并打包当前平台
npm run build && npm run dist

# 仅Windows
npm run dist:win
```

---

## ⌨️ 核心快捷键

macOS 上将下表中的 Ctrl 换成 ⌘。

### 编辑器
| 快捷键 | 功能 |
|--------|------|
| `Ctrl+P` | 快速打开文件 |
| `Ctrl+Shift+P` | 命令面板 |
| `Ctrl+Shift+F` | 全局搜索 |
| `Ctrl+S` | 保存 |
| `Ctrl+W` | 关闭文件 |

### AI
| 快捷键 | 功能 |
|--------|------|
| `Ctrl+L` | AI对话 |
| `Ctrl+K` | 内联编辑 |
| `@` | 上下文选择 |

### 其他
| 快捷键 | 功能 |
|--------|------|
| `Ctrl+\`` | 打开底部面板 |
| `Ctrl+B` | 切换侧边栏 |

---

## 🎯 当前阶段（请勿当作完成度）

编辑器核心路径（打开 / 编辑 / 切 tab / 保存）可用，并有 M5 回归。  
LSP、调试器、插件市场、GitHub、协作、SSH、崩溃恢复等界面仍有半实现或未接线部分，详见 `docs/refactor/01_BUG_AND_RISK_REGISTER.md`。

---

## 🛠️ 技术栈

| 层级 | 技术 |
|------|------|
| 桌面框架 | Electron 30.5.1 |
| 前端框架 | React 18 + TypeScript 5 |
| 编辑器 | Monaco Editor |
| 状态管理 | Zustand |
| 样式 | Tailwind CSS + CSS Variables |
| 构建工具 | Vite + electron-builder |
| AI集成 | Anthropic Messages API、OpenAI 文本对话 |
| 测试框架 | Vitest |

---

## 📁 项目结构

```
MindCode/
├── src/
│   ├── main/              # Electron主进程
│   │   ├── index.ts       # 主入口 + 所有IPC
│   │   ├── lsp-manager.ts # LSP管理器 ✨
│   │   └── preload.ts     # API暴露
│   ├── renderer/          # React渲染进程
│   │   ├── App.tsx        # 主应用
│   │   ├── components/    # 80+ UI组件
│   │   │   ├── LSP/       # LSP UI ✨ NEW
│   │   │   ├── Debugger/  # 调试器 UI ✨ NEW
│   │   │   ├── AIPanel/   # AI面板
│   │   │   ├── Git/       # Git面板
│   │   │   └── ...
│   │   ├── services/      # 服务层
│   │   ├── stores/        # Zustand状态
│   │   └── styles/        # 样式
│   └── core/              # 核心模块
│       ├── ai/            # AI服务
│       ├── lsp/           # LSP客户端 ✨
│       ├── debugger/      # 调试器 ✨
│       ├── indexing/      # 代码索引
│       ├── composer/      # Composer
│       └── plugins/       # 插件系统
└── docs/                  # 文档
```

---

## 🔧 配置

### LSP配置

编辑 `src/main/lsp-manager.ts`:

```typescript
export const LANGUAGE_SERVERS = {
  typescript: { 
    command: 'typescript-language-server', 
    args: ['--stdio'] 
  },
  python: { 
    command: 'pylsp', 
    args: [] 
  },
  // ...
};
```

### AI 密钥配置

启动后打开 **设置 → 供应商 → 添加供应商**，选择 Anthropic 官方、OpenAI 官方或中转站，填写 API Key 并勾选模型。中转站可选 Anthropic 或 OpenAI 格式，远程地址须使用 HTTPS，本机回环地址支持 HTTP。可以手动填写模型 ID，也可以主动获取列表。测试连接只读取模型清单，无法验证对话权限。

在 AI 面板按供应商选模型。Ask、Plan、Agent、Debug 分别记住选择。Git 生成提交说明和行内编辑使用 Ask 的选择。GPT 及 OpenAI 格式的中转模型当前仅支持文字。停用或删除当前来源后需要重新选择。

密钥通过系统密钥存储加密，配置保存在应用用户数据目录。首次有配置且供应商列表为空时，应用会一次性导入启动环境或应用目录 `.env` 中的 `MINDCODE_CLAUDE_API_KEY`、`MINDCODE_OPENAI_API_KEY` 和对应的 `*_BASE_URL`。导入不会修改原文件。此后请在设置中更新，项目里的文件不会覆盖供应商。系统加密不可用时无法保存新密钥，尚未导入的环境配置临时只读。

若不慎提交密钥：立即吊销，并参见 `docs/refactor/04_SECRET_REMEDIATION_PLAN.md`。

---

## 🧪 测试

```bash
# 单元测试和集成测试
npm test

# 运行 Electron 端到端测试
npm run build && npm run test:e2e

# 代码规范和类型检查
npm run lint
```

---

## 📚 文档

- [快速开始](QUICK_START.md)
- [英文 README](README.md)
- [重构路线图](docs/refactor/03_REFACTOR_ROADMAP.md)
- [风险登记](docs/refactor/01_BUG_AND_RISK_REGISTER.md)
- [架构说明](docs/ARCHITECTURE.md)（部分过时，以代码为准）

---

## 🤝 贡献

欢迎提交PR!

```bash
# Fork项目
# 创建分支
git checkout -b feature/my-feature

# 提交更改
git commit -m "feat: add my feature"

# 推送
git push origin feature/my-feature

# 创建Pull Request
```

---

## 📄 许可证

MIT License

---

## 🚀 立即开始

```bash
npm install
npm run dev
```

发行打包（`npm run dist`）当前缺少 `resources/icons`，且打包后无法按开发路径读取 `.env`。在这些修好之前，请只作本地开发使用。
