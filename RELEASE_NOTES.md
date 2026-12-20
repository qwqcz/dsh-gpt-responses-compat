# v1.0.0 — GPT Responses 工具兼容

为 DSH 中的 GPT HTTP Responses 请求补上缺失的 `strict:false`，保留函数工具的可选参数，避免空 `justification` 或无关沙箱升级字段导致工具调用失败。

## 安装

1. 在 DSH「插件」→「添加插件」中输入 npm 包名 `dsh-gpt-responses-compat`（或 `dsh-gpt-responses-compat@1.0.0`）。
2. 也可以下载本 Release 的 `dsh-gpt-responses-compat-1.0.0.tgz` 附件，在「添加插件」中选择该文件。
3. 启用「GPT Responses 工具兼容」；如宿主提示需要重启，按提示操作；无需重新填写上游地址或密钥。

npm 包页面：https://www.npmjs.com/package/dsh-gpt-responses-compat 。GitHub 自动生成的 Source code 压缩包不是插件安装包。

## 范围与限制

- 目标版本保持为 DSH **0.2.2-rc.5**；不声称已验证其他宿主版本。
- 只匹配名称包含 GPT、同模型、HTTP POST `/responses` 请求。
- 不修改 Chat Completions、显式 strict 设置、Schema required、权限、审批、历史或缓存。
- 不覆盖 WebSocket、自带独立 Fetch 或持有旧 Fetch 引用的适配器。
- 不是 GPT-6.2 到 GPT-6.3 的通用协议转换器。

## 公开源码

运行 JavaScript 从原 1.0.0 安装包直接提取并保持原样。本次补充 GitHub 元数据、MIT 许可证、说明和新编写的离线回归测试；测试不读取真实凭据、不调用付费模型。安装包已重新打包以包含公开发布文档，并发布到 npm，和原始本地安装包不保证二进制相同。

完整测试方法和限制见仓库 README。
