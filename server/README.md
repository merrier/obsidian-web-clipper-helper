# 扩展反馈邮件

Python 3 标准库服务提供 `POST /feedback`。使用经 SMTP 服务商验证的发件地址。收件人、发件人和允许的商店扩展来源在 `feedback-config.json` 中设置，同名环境变量优先。客户端发送反馈编号、正文、可选联系方式，以及表单中可预览的扩展版本、浏览器 UA、界面语言和可用的站点增强状态。填写邮箱后，该地址用作邮件的 Reply-To。

部署时将 HTTPS 反向代理的 /feedback 转发到本服务。设置 SMTP_HOST、SMTP_USER、SMTP_PASSWORD 和 FEEDBACK_DB（可写持久卷上的 SQLite 文件），运行 `python3 server/feedback.py`。默认监听 127.0.0.1:8080，使用隐式 TLS 的 SMTP 465；可通过 BIND_HOST、PORT、SMTP_PORT 调整。Gmail SMTP 需要该发件账号允许的 SMTP 凭证。执行 `npm run zip` 默认使用 `https://feedback.merrier.wang/feedback`。为其他部署打包时，可用 WXT_PUBLIC_FEEDBACK_URL 覆盖接口地址。本地开发可以使用回环 HTTP 地址，并在 FEEDBACK_ORIGINS 中加入本地扩展 origin，多个 origin 用逗号隔开。

持久库保存编号、内容摘要、来源和投递状态，用于频控和去重。pending 表示投递结果未确认，须按主题中的编号核查邮件服务记录；重复提交同一编号不会再次发信。请将 SMTP 凭据保存在服务端密钥配置中。
