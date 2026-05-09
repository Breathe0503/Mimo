# Mimo（Expo）

小米 MiMo OpenAI 兼容 Chat API 的跨平台示例（Android / iOS / Web）。

## 本地配置

1. 复制环境变量模板：`cp .env.example .env`（Windows 可复制 `.env.example` 为 `.env`）。
2. 在 `.env` 中填写：
   - `EXPO_PUBLIC_MIMO_API_KEY`：控制台 API Key
   - `EXPO_PUBLIC_MIMO_BASE_URL`：OpenAI 兼容 Base URL（以 [官方文档](https://platform.xiaomimimo.com/docs/zh-CN/api/chat/openai-api) 为准）
  - `EXPO_PUBLIC_MIMO_MODEL`（可选）：默认选中的模型，须为应用内列表之一；留空则默认 `mimo-v2.5-pro`

**安全提示**：`EXPO_PUBLIC_*` 会打进前端包内，密钥可能被逆向；正式产品请通过后端转发请求。

## 运行

```bash
npm install
npm run start
```

然后在终端按 `a`（Android）、`i`（iOS，需 macOS 或 Expo Go）、`w`（Web）。

## 常见问题

| 现象 | 排查 |
|------|------|
| 提示未配置 Key / Base URL | 确认 `.env` 存在且变量名以 `EXPO_PUBLIC_` 开头；修改后需**重启** Metro（`npx expo start -c`） |
| 401 / 鉴权失败 | 检查 Key 是否过期、是否复制完整 |
| Web 端跨域 / CORS | 浏览器直连第三方 API 可能被拦截，需代理或后端中转 |
| 模型报错或空回复 | 在聊天页顶部切换模型；确认名称与控制台一致 |
| 请求超时 | 默认约 60s，弱网可调 `src/api/mimo.ts` 中 `DEFAULT_TIMEOUT_MS` |

## 冒烟建议

- 配置正确时应能收到助手回复。
- 故意填错 Key 应出现错误横幅（鉴权失败）。
- 断网或错误 Base URL 应出现网络或 HTTP 错误提示。
