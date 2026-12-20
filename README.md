# GPT Responses 工具兼容

针对 **DSH 0.2.2-rc.5** 的轻量适配插件，为 GPT 的 HTTP Responses 函数工具保留可选参数语义。

它不是 GPT-6.2 → GPT-6.3 协议转换器，也不局限于这两个型号：名称包含 `gpt` 且满足下述请求条件的模型都可能匹配。

本项目通过 npm 与 GitHub Releases 分发。无需安装依赖或构建。

## 修复的问题

部分 Responses 上游在函数工具省略 `strict` 时，会把非严格 schema 自动归一化成严格结构，使原本可选的参数也被要求填写。`pwsh` 因而可能被迫携带 `sandbox_permissions`、空 `justification` 等字段，在命令执行前触发参数错误或不必要的审批。

本插件在最终 HTTP 请求中，为未显式指定 `strict` 的函数工具补上 `strict:false`。不更改 JSON Schema 的 required 列表，不篡改模型生成的命令，不删改权限申请，不绕过审批或沙箱。

## 自动匹配范围

同时满足：

1. 正在执行 DSH `llm/stream` 模型请求。
2. 模型名称包含 `gpt`，大小写不敏感，兼容带供应商前缀的模型 ID。
3. HTTP POST 路径以 `/responses` 结尾。
4. HTTP JSON 内的 model 与该模型请求相同。

Chat Completions（`/chat/completions`）、非 GPT、其他 HTTP 请求一律原样传递。用户明确的 `strict:true` 或 `strict:false` 保持不变。支持 namespace 中的函数工具及 input 中的 additional_tools；顺序保持不变。

## 安装

### 从 npm 安装

1. 打开 DSH 的「插件」→「添加插件」，输入包名 `dsh-gpt-responses-compat`（或指定版本 `dsh-gpt-responses-compat@1.0.0`）。
2. 启用「GPT Responses 工具兼容」，核对安装结果；若宿主提示需要重启，按提示操作。

npm 包页面：[dsh-gpt-responses-compat](https://www.npmjs.com/package/dsh-gpt-responses-compat)。也可以在本地运行 `npm install dsh-gpt-responses-compat@1.0.0`。

### 从 GitHub Release 安装

1. 打开 [GitHub Releases](https://github.com/QWQCZ/dsh-gpt-responses-compat/releases)，下载版本附件 `dsh-gpt-responses-compat-1.0.0.tgz`。
2. 在 DSH 的「插件」→「添加插件」中选择该 `.tgz`。
3. 启用「GPT Responses 工具兼容」，核对安装结果；若宿主提示需要重启，按提示操作。

请下载 Release 的插件附件，不要把 GitHub 自动生成的 `Source code` 压缩包当作安装包。也可将源码克隆到本地后在 GUI 中选择源码目录，安装兼容性仍由宿主检查。

不需要重新输入地址或 API 密钥，不会自动切换服务商、模型或协议。请在原服务商设置中按自己的需要选择 Responses；原来正常的 Chat 不动。

安装涉及当前 DSH profile 的持久化，由用户在 GUI 安装操作完成。此源码目录本身不会写入 C 盘配置。

## 缓存与安全

- 不要求上游支持缓存，也不增加、移除或修改缓存参数。
- 不增加历史重试，不修改存储策略、模型、地址、system prompt 或工具结果。
- 不读取凭据文件；请求头仅原样复制（重新编码 JSON 时移除旧 Content-Length）。
- 不注册任何新工具，不放宽工具白名单、审批或沙箱策略。
- 不记录提示词、请求体、URL、请求头或密钥。

## 关闭与回退

在插件页禁用或卸载即可停止修复。插件恢复它安装时的 Fetch；若其他插件随后又包装了 Fetch，则保留后者，自己的层变成透明透传，避免覆盖别的插件。

## 实现与限制

通过公开 `llm/stream` waterfall 和 AsyncLocalStorage 限定请求范围，使用可撤销的 Fetch 包装器补充传输字段。DSH 冻结的请求对象、会话历史和 profile 配置不被修改。

原安装包声明的目标为 **DSH 0.2.2-rc.5、pi-ai 1.3.0 的 Fetch/SSE 路径**，本仓库保留原有 `engines.dsh` 限制。本次发布不代表已在其他 DSH 版本或所有上游完成真实模型测试；离线回归测试不能替代宿主端到端验证。

WebSocket、自己缓存旧 Fetch 引用或自带独立 Fetch 的适配器不在本补丁覆盖范围。未修复网络、配额、命令语法、工具名幻觉或其他不相关错误。若上游忽略 `strict:false`，本插件不能保证其行为。

若你使用的 DSH/pi-ai 已通过 provider 的 `compat.supportsStrictMode` 显式发送普通工具的 `strict:false`，可能无需此插件。这个开关的语义需以所安装适配器为准，并不等于将普通工具设为 `strict:true`。

## 验证

使用 Node.js 22 或更高版本，在源码目录运行：

```sh
node --check index.js
node --check compat.js
node --test test/compat.test.mjs
```

无需 `npm install`，测试使用 Node 内置 `node:test` 和模拟 Fetch，不读取真实凭据，不调用付费模型。

测试覆盖 GPT/协议过滤、显式 strict、可选 schema、嵌套 namespace、additional_tools、并发隔离、Request 对象、headers/signal、取消和卸载。

### 源码来源与发布边界

- 运行代码直接取自提供的 1.0.0 安装包，`index.js`、`compat.js`、插件 patch、图标和本地化资源保持原样。
- 原包已包含可读 JavaScript，不涉及反编译；原包引用的测试文件没有打进包中。
- 本仓库的回归测试为本次 GitHub 发布新增，不声称恢复了原始测试。
- 本次补充仓库元数据、MIT 许可证文件和文档；打包后的运行逻辑与原包一致。
- 1.0.0 已发布到 npm（[dsh-gpt-responses-compat](https://www.npmjs.com/package/dsh-gpt-responses-compat)）；GitHub Releases 仍提供同名 `.tgz` 附件。
- 只分发这个插件，不包含账号、密钥、DSH 安装目录或个人配置。

官方依据：
- [Function calling / strict mode](https://developers.openai.com/api/docs/guides/function-calling#strict-mode)
- [GPT-6.2 migration](https://developers.openai.com/api/docs/guides/latest-model/gpt-6.2-astra.md)
- [GPT-6.3 migration](https://developers.openai.com/api/docs/guides/latest-model/gpt-6.3-astra.md)

独立原创插件，与 OpenAI 或服务商无隶属关系。图标为本插件原创 SVG。
