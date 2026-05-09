---
name: 跨平台接入MiMo API
overview: 基于 React Native + Expo + TypeScript 创建跨平台项目骨架，并按 OpenAI 兼容方式接入 MiMo Chat API，包含可运行的聊天示例与环境变量配置。
todos:
  - id: init-expo-ts
    content: 初始化 Expo TypeScript 跨平台项目并安装请求依赖
    status: completed
  - id: setup-env
    content: 配置 .env.example 与运行时环境读取
    status: completed
  - id: build-mimo-client
    content: 封装 MiMo OpenAI 兼容 chat 接口调用
    status: completed
  - id: build-chat-ui
    content: 实现最小可用聊天页面（发送、加载、错误、展示）
    status: completed
  - id: verify-multi-platform
    content: 完成 Android/iOS/Web 冒烟验证并补充 README 排障说明
    status: completed
isProject: false
---

# 跨平台项目接入 MiMo API（Expo 默认方案）

## 目标与默认前提
- 默认技术栈：`React Native + Expo + TypeScript`
- 默认平台：`Android / iOS / Web`
- API 形态：按 OpenAI 兼容接口接入 MiMo（可配置 `baseURL`、`model`、`apiKey`）
- 若你后续选择 Flutter 或桌面优先方案，我会切换为对应计划

## 实施步骤
1. **初始化项目与依赖**
   - 使用 Expo 创建 TS 项目骨架（含多端运行脚本）。
   - 安装请求层依赖（`openai` SDK 或 `fetch` 封装二选一；默认优先 `openai` 兼容调用方式）。

2. **配置安全环境变量**
   - 新增 `.env.example`：`MIMO_API_KEY`、`MIMO_BASE_URL`、`MIMO_MODEL`。
   - 通过 Expo 配置将变量注入运行时，并避免把密钥硬编码在源码中。
   - 增加 `README` 的本地配置说明与密钥安全提示。

3. **封装 MiMo 客户端**
   - 新建 API 模块（如 `[src/api/mimo.ts](src/api/mimo.ts)`），封装 `chat.completions` 调用。
   - 统一处理：超时、网络异常、非 2xx 响应、空响应体。
   - 对外暴露类型安全方法（如 `sendChat(messages)`）。

4. **实现最小可用聊天页面**
   - 在 `[src/screens/ChatScreen.tsx](src/screens/ChatScreen.tsx)` 或 `[App.tsx](App.tsx)` 实现输入框、发送按钮、消息列表。
   - 发送后展示加载态、错误态与模型回复。
   - 保证 Web 与移动端交互一致（键盘提交、滚动到底部、禁用重复发送）。

5. **联调与验收**
   - 本地运行三端（Android/iOS/Web）验证请求链路。
   - 提供基础冒烟用例：成功回复、鉴权失败、网络超时。
   - 输出一份“常见问题排查”清单（`baseURL`、模型名、密钥、CORS/代理）。

## 关键目录规划
- `[app.json](app.json)` / Expo 配置
- `[.env.example](.env.example)` 环境变量模板
- `[src/config/env.ts](src/config/env.ts)` 运行时配置读取
- `[src/api/mimo.ts](src/api/mimo.ts)` MiMo API 调用封装
- `[src/screens/ChatScreen.tsx](src/screens/ChatScreen.tsx)` 聊天 UI（若项目规模小可暂放 `[App.tsx](App.tsx)`）
- `[README.md](README.md)` 启动、配置、排障说明

## 数据流（简图）
```mermaid
flowchart LR
  userInput[UserInput] --> chatScreen[ChatScreen]
  chatScreen --> mimoClient[MimoClient]
  mimoClient --> openaiCompat[OpenAICompatEndpoint]
  openaiCompat --> mimoService[MiMoService]
  mimoService --> openaiCompat
  openaiCompat --> mimoClient
  mimoClient --> chatScreen
  chatScreen --> uiRender[MessageRender]
```

## 风险与默认决策
- 移动端前端直连第三方 API 存在密钥泄露风险；默认先跑通 Demo，下一步建议加后端中转。
- 文档页面正文当前无法直接抓取到细节字段，实施时会把 `baseURL/model` 设计为可配置项并按你提供的官方参数落地。