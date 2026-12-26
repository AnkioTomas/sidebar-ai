# Sidebar AI

<img src="static/logo.png" width="96" alt="Sidebar AI" />

Chrome 侧边栏 AI 扩展:选中文本即时翻译/总结/提问,整页翻译,提问会话按标签页隔离。接入任意 OpenAI 兼容网关(Ollama、OpenClaw、LM Studio 等)。

- UI:mdui 2(Material You Web Components)
- Markdown 渲染:penna-markdown Renderer(增量流式渲染)
- 图标:Google Material Icons(本地字体)

## 功能

- **划词气泡**:选中网页文本 → 浮动气泡 → 翻译 / 提问,交给侧边栏流式渲染
- **整页翻译**:可见文本逐段翻译(含行内 UI 文本),SPA 重渲染自动补翻,可一键恢复原文
- **侧边栏面板**:翻译 / 总结 / 提问(多轮对话)/ 设置四个标签页
- **流式输出**:SSE 增量渲染,可随时停止
- **按标签页会话**:提问对话按 tab + URL 隔离,面板生命周期内保留(内存会话,不持久化、无历史标签页)
- **深色模式**:跟随系统 / 浅色 / 深色,Markdown 渲染区同步切换
- **中英界面**:跟随浏览器语言或手动指定

## 开发

```bash
npm install
npm run build     # 输出到 extension/
npm run watch     # 监听重建
npm run typecheck
npm test
npm run smoke     # 无头 Chrome 冒烟测试(面板 + 气泡截图)
```

加载扩展:Chrome → `chrome://extensions/` → 开发者模式 → **加载已解压的扩展程序** → 选择 `extension/`。

## 打包与浏览器支持

```bash
npm run pack      # 产出 dist/sidebar-ai-<version>.zip
```

一份 MV3 包通吃主流浏览器:

| 浏览器 | 安装方式 |
| --- | --- |
| Chrome / Edge / Opera / Brave | 商店上传 zip,或开发者模式加载 `extension/` |
| Firefox | 同一个 zip(manifest 内置 `browser_specific_settings.gecko`,id `sidebar-ai@ankio.net`) |

Firefox 适配点:`chrome.storage.session` 缺失时回落 `local`(`src/shared/storage.ts`);`chrome.sidePanel` 缺失时侧边栏改为独立窗口打开。

## 网关配置

设置里填 **OpenAI chat API 接口地址**,三种写法都认:

- 完整接口:`http://127.0.0.1:18789/v1/chat/completions`
- 基地址:`http://127.0.0.1:18789/v1`
- 裸地址:`http://127.0.0.1:11434`(自动补 `/v1`)

`/v1/models` 从 chat 地址派生,用于「刷新模型列表」。启用 Token 认证时填入 Token。

Ollama 示例:`http://127.0.0.1:11434`;OpenAI 官方:`https://api.openai.com/v1/chat/completions`。

## 目录结构

```
src/
  background.ts      # Service worker:唯一的网关出口,提示词组装 + SSE 流转发
  sidepanel/         # 侧边栏 UI(mdui + penna-markdown)
  content/           # 划词气泡、整页翻译、页面上下文提供
  shared/            # 类型、设置、提示词、i18n、网关客户端、流协议
  styles/            # Material Icons 字体
static/              # manifest、sidepanel.html、图标(不打包,直接拷贝)
tests/               # 纯逻辑单测(vitest)
build.mjs            # esbuild 打包脚本
```
