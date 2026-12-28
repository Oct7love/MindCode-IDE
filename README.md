# MindCode IDE

> 🧠 AI-Powered Code Editor - 智能代码编辑器

[![CI](https://github.com/Oct7love/MindCode-IDE/actions/workflows/ci.yml/badge.svg)](https://github.com/Oct7love/MindCode-IDE/actions)
[![License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

## ✨ 特性

### 编辑器
- 🎨 Monaco Editor 内核 - VS Code 同款编辑体验
- 📁 文件树 + 多标签 + 分屏
- 🔍 全局搜索 + 符号跳转
- 📝 代码片段 + 书签管理
- 🎯 Outline 大纲视图
- 🔗 **LSP 语言服务器** - 定义跳转/类型提示/自动导入 ✨ **NEW**
- 🐛 **完整调试器** - 断点/变量/调用栈/单步执行 ✨ **NEW**

### AI 能力（开发中）
- 💬 多模型对话（Claude、GPT、DeepSeek、Gemini），内置 **14 个模型**
- ✨ 智能代码补全 (Ghost Text) - 多级缓存+预取+<100ms响应
- 🔧 代码解释/修复/重构
- 🤖 Agent 工具调用 + 自主执行
- 📊 思考过程可视化
- 💬 **Ctrl+I 内联对话** - 光标位置直接与 AI 对话
- 🔍 **@符号上下文** - @file @folder @codebase @web @docs @git
- 🧠 **智能学习** - 记忆用户编码习惯和项目术语
- 🔎 **AI代码审查** - 安全/性能/规范检查+一键修复
- 🎯 **四种AI模式** - Chat/Plan/Agent/Debug

### 开发工具（部分可用 / 部分未接线）
- 🔀 Git 集成 (分支/提交/暂存/冲突解决)
- 🐙 GitHub 集成 (PR/Issue/CI)
- 🔌 插件系统
- 🏪 **扩展市场** - 浏览/搜索/安装扩展
- 🖥️ 终端管理
- 📦 任务运行器
- 📊 **代码索引** - AST+语义双索引+实时更新
- ✨ **Composer** - 项目级重构+依赖图可视化
- ⚡ **性能优化** - 懒加载+请求管道+启动优化 ✨ **NEW**
- 🐛 **Bug修复** - 循环检测+超时保护+内存清理 ✨ **NEW**

### 体验
- 🌙 6+ 主题 (深色/浅色)
- ⌨️ 快捷键自定义
- 🌍 国际化 (中/英)
- ⚡ 性能优化
- 🔄 崩溃恢复

## 🚀 快速开始

```bash
# 克隆项目
git clone https://github.com/Oct7love/MindCode-IDE.git
cd MindCode-IDE

# 安装依赖
npm install

# 开发模式
npm run dev

# 构建
npm run build
```

## 🔑 配置 AI 密钥（本地）

启动后打开 **设置 → 供应商 → 添加供应商**，选择 Anthropic、OpenAI、DeepSeek、Gemini 的官方接口或中转站，填写 API Key 并勾选模型。中转站可选 Anthropic 或 OpenAI 格式，远程地址须使用 HTTPS，本机回环地址支持 HTTP。可以手动填写模型 ID，也可以主动获取列表。“测试模型列表”只读取模型清单，无法验证对话权限。

在 AI 面板按供应商选模型。Ask、Plan、Agent、Debug 分别记住选择。Git 生成提交说明和行内编辑使用 Ask 的选择。DeepSeek 和 Gemini 使用各自官方的 OpenAI 兼容接口。四家内置型号均支持 Agent。除 DeepSeek V4 Pro 外，其余内置型号均可读图。中转站需要匹配接口格式，Claude 用 Anthropic 格式，其他三家用 OpenAI 格式。GPT 和 DeepSeek 的工具请求需要支持 `/responses`，普通对话和 Gemini 工具请求走 `/chat/completions`。停用或删除当前来源后需要重新选择。

密钥通过系统密钥存储加密，配置保存在应用用户数据目录。首次有配置且供应商列表为空时，应用会一次性导入启动环境或应用目录 `.env` 中的 `MINDCODE_CLAUDE_API_KEY`、`MINDCODE_OPENAI_API_KEY` 和对应的 `*_BASE_URL`。导入不会修改原文件。此后请在设置中更新，项目里的文件不会覆盖供应商。系统加密不可用时无法保存新密钥，尚未导入的环境配置临时只读。

- **禁止**把真实 Key 写进任何源码、测试、快照或文档；`.env`、`*.pem`、`*.key` 等已被 `.gitignore` 忽略。
- 仓库启用了 gitleaks（`.gitleaks.toml`）：pre-commit 会扫描暂存区、CI 会扫描新提交，含密钥的提交会被拦截。
  本地建议安装：`brew install gitleaks`。
- 若不慎提交了密钥：立即到对应控制台**吊销/轮换**，并参见 `docs/refactor/04_SECRET_REMEDIATION_PLAN.md`。

## 📁 项目结构

```
src/
├── main/           # Electron 主进程
├── renderer/       # React 渲染进程
│   ├── components/ # UI 组件 (50+)
│   ├── hooks/      # 自定义 Hooks (20+)
│   ├── services/   # 服务层
│   ├── stores/     # Zustand 状态
│   ├── styles/     # CSS 变量/动画
│   ├── contexts/   # React Context
│   ├── constants/  # 常量配置
│   ├── utils/      # 工具函数
│   └── i18n/       # 国际化
├── core/           # 核心模块
│   ├── ai/         # AI 服务 (多模型/补全/对话)
│   ├── agent/      # Agent/Composer
│   ├── indexing/   # 代码索引 (AST/语义)
│   ├── lsp/        # LSP 客户端
│   ├── review/     # AI 代码审查
│   ├── learning/   # 智能学习系统
│   ├── remote/     # 远程开发 (SSH)
│   ├── collab/     # 实时协作
│   ├── github/     # GitHub API
│   ├── plugins/    # 插件系统
│   ├── logger/     # 日志系统
│   └── recovery/   # 崩溃恢复
├── types/          # 类型定义 (50+)
└── test/           # 测试
```

## ⌨️ 快捷键

| 快捷键 | 功能 |
|--------|------|
| `Ctrl+P` | 快速打开文件 |
| `Ctrl+Shift+P` | 命令面板 |
| `Ctrl+B` | 切换侧边栏 |
| `Ctrl+J` | 切换终端 |
| `Ctrl+L` | 打开 AI 对话 |
| `Ctrl+K` | AI 内联编辑 |
| `Ctrl+I` | 内联对话 (光标位置) |
| `Ctrl+Shift+I` | Composer |
| `@` | 触发上下文选择器 |
| `F12` | 跳转定义 (LSP) |
| `Tab` | 接受补全 |
| `Esc` | 取消补全 |
| `Ctrl+S` | 保存 |
| `Ctrl+Z` | 撤销 |
| `Ctrl+Shift+Z` | 重做 |

## 🔌 插件开发

```javascript
// plugins/my-plugin/manifest.json
{
  "id": "my-plugin",
  "name": "My Plugin",
  "version": "1.0.0",
  "main": "index.js",
  "permissions": ["editor"],
  "contributes": {
    "commands": [{ "id": "myPlugin.hello", "title": "Hello" }]
  }
}

// plugins/my-plugin/index.js
export function activate(api) {
  api.commands.register('myPlugin.hello', () => {
    api.window.showMessage('Hello from plugin!');
  });
}
```

## 🛠️ 技术栈

- **框架**: Electron 30.5.1 + React 18 + TypeScript 5
- **编辑器**: Monaco Editor
- **状态**: Zustand + React Context
- **样式**: Tailwind CSS + CSS Variables
- **AI**: Anthropic/OpenAI/Google AI SDK
- **构建**: Vite + electron-builder
- **测试**: Vitest + Testing Library

## 📊 当前状态

- **阶段**: 开发中。可本地 `npm run dev` / `npm run build`；**不是生产就绪**。
- **发行**: `npm run dist` 因缺少 `resources/icons` 且打包后读不到 `.env`，尚不能当作安装包。
- **已知风险**: 见 [docs/refactor/01_BUG_AND_RISK_REGISTER.md](docs/refactor/01_BUG_AND_RISK_REGISTER.md)。
- 仓库暂无 `LICENSE` 文件。

## 📄 许可

拟采用 MIT。正式 LICENSE 文件尚未入库。

## 🤝 贡献

欢迎 PR！请阅读 [CONTRIBUTING.md](CONTRIBUTING.md)
