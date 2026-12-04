# chatluna-plugin-puppeteer

ChatLuna 的 Puppeteer 浏览器服务，提供 HTML / SVG / Canvas 渲染能力。

基于上游 `koishi-plugin-puppeteer-without-canvas`（MIT，Copyright (c) 2020-present Shigma）重构为 Cordis 4 / ChatLuna v2 插件。

## 服务

| 服务            | 说明                                                                                                       |
| --------------- | ---------------------------------------------------------------------------------------------------------- |
| `ctx.puppeteer` | 浏览器会话：`page()`、`render()`、`screenshot()`、`svg()`、`start()` / `stop()` / `restart()` / `health()` |
| `ctx.canvas`    | Canvas 服务：`createCanvas()`、`loadImage()`、`render()`，需开启 `enableCanvas`                            |

可选依赖服务：`http`、`timer`、`satori`、`koishi`、`glyph`、`tools`、`computer`、`chatluna_storage`。

## 特性

- **本地或远程浏览器**：`remote` 为 `true` 时通过 `endpoint`（HTTP 或 WebSocket）与 `headers` 连接远程实例，否则使用 `executablePath` 或自动查找本地浏览器。
- **断线重连与保活**：`enableReconnect` / `reconnectInterval` / `maxReconnectRetries` 控制重连，`enableKeepAlive` / `keepAliveInterval` 定期健康检查。
- **字体注入**：`enableFont` 配合 `fontName`（来自 `glyph.fonts`）与 `fontInjectMode`（`smart` / `force`）在 `setContent` 后注入字体。
- **HTML 组件**：`registerHtmlComponent` 注册 `html` 组件，把元素树或 URL 渲染为图片（需要 `satori`）。
- **渲染工具**：注册 `puppeteer_render` 工具，支持 HTML 字符串或文件路径、选择器截图（需要 `tools`、`computer`、`chatluna_storage`）。
- **重启指令**：`enableRestartCommand` 注册 `puppeteer.restart`（权限 4，需要 `koishi` 与 `i18n`）。
- **SVG 构造器**：`SVG` / `Tag` 不依赖浏览器即可拼接 SVG，文本与属性均做转义。

## 配置

| 配置项                  | 默认                           | 说明                                                 |
| ----------------------- | ------------------------------ | ---------------------------------------------------- |
| `remote`                | `false`                        | 是否连接远程浏览器                                   |
| `endpoint`              | —                              | `remote` 为 `true` 时必填，`http(s)` 或 `ws(s)` 地址 |
| `headers`               | `{}`                           | 远程连接的请求头                                     |
| `executablePath`        | —                              | 本地浏览器可执行文件路径，留空则自动查找             |
| `headless`              | `true`                         | 是否无头启动                                         |
| `args`                  | `[]`                           | 浏览器启动参数                                       |
| `enablePuppeteer`       | `true`                         | 是否启用浏览器服务                                   |
| `enableCanvas`          | `false`                        | 是否启用 Canvas 服务                                 |
| `registerHtmlComponent` | `true`                         | 是否注册 `html` 组件                                 |
| `enableRestartCommand`  | `false`                        | 是否注册 `puppeteer.restart` 指令                    |
| `immediateClose`        | `false`                        | 使用后立即关闭页面所属会话                           |
| `enableReconnect`       | `true`                         | 断线后是否自动重连                                   |
| `reconnectInterval`     | `1000`                         | 重连间隔（毫秒）                                     |
| `maxReconnectRetries`   | `3`                            | 最大重连次数                                         |
| `enableKeepAlive`       | `false`                        | 是否定期执行健康检查                                 |
| `keepAliveInterval`     | `30000`                        | 健康检查间隔（毫秒，最小 5000）                      |
| `defaultTimeout`        | `30000`                        | 页面默认超时（毫秒）                                 |
| `defaultViewport`       | `1280 × 768 @2x`               | 默认视口与 `deviceScaleFactor`                       |
| `ignoreHTTPSErrors`     | `false`                        | 是否忽略 HTTPS 证书错误                              |
| `enableTempUserDataDir` | `false`                        | 是否使用临时用户目录                                 |
| `TempUserDataDir`       | —                              | 临时用户目录路径                                     |
| `enableFont`            | `false`                        | 是否注入字体                                         |
| `fontName`              | —                              | 字体名称，取自 `glyph.fonts`                         |
| `fontInjectMode`        | `smart`                        | 字体注入模式：`smart` 或 `force`                     |
| `render`                | `{ type: 'png', quality: 80 }` | 截图格式（`png` / `jpeg` / `webp`）与质量            |

## 启用

在 `chatluna.yml` 的扩展分组中加入：

```yaml
- id: chatluna-puppeteer
  name: chatluna-plugin-puppeteer
```

## 开发

```bash
yarn typecheck
yarn lint
yarn format
yarn test
```

`yarn test` 中的浏览器用例会在本机存在 `/Applications/Google Chrome.app` 时运行，否则跳过。

## 许可

MIT，详见 [LICENSE](./LICENSE)。
