# WeChat Codex Multi-Task Local Notes

正式说明请优先看 [README.md](D:/wechat-codex-multitask-workspace/README.md)。

这个文件只保留本机启动和目录补充说明。

## 本机启动入口

- 双击 [CODEX微信助手启动.cmd](D:/wechat-codex-multitask-workspace/CODEX微信助手启动.cmd)
- 如需强制重新扫码并切换微信账号，双击 [切换微信账号.cmd](D:/wechat-codex-multitask-workspace/切换微信账号.cmd)
- 也可以直接运行 [start-wechat-codex.ps1](D:/wechat-codex-multitask-workspace/start-wechat-codex.ps1)

## 本地目录说明

- 多任务桥工作目录：`D:\wechat-codex-multitask-workspace`
- 每个任务独立目录：`D:\wechat-codex-multitask-workspace\tasks\task-000N`
- 运行时数据目录：`D:\wechat-codex-multitask-workspace\runtime`
- WeChat ACP 独立存储目录：`D:\wechat-codex-multitask-workspace\runtime\wechat-acp-storage`

## 重要补充

- 这个多任务版工作区不会去复用旧的单任务工作目录 `D:\wechat-codex-workspace`
- `12306` 半自动订票助手不在本目录内，单独放在 `D:\临时工作\WeChatlink`
