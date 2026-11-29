# Devin Desktop 简体中文补丁

为 Windows 上已安装的 Devin Desktop 添加简体中文。补丁涵盖会话首页、Devin Local 聊天面板、应用设置和扩展市场中的部分 Devin 专有文案，也补齐编辑器欢迎页、状态栏和快捷入口。编辑器通用菜单可搭配微软简体中文语言包使用。

**目前支持一个构建**：Windows 上的 Devin Desktop **3.15.14**，构建提交号为 cfa79668。脚本会核对完整提交号及六个原版文件的 SHA-256。其他构建或含有额外本地改动的安装需要单独适配。Devin 网页、第三方扩展介绍、模型名称及词表未覆盖的文字可能继续显示英文。

本项目由社区维护，和 Cognition 无隶属关系。[词表来源与许可证](THIRD_PARTY_NOTICES.md)

## 使用

需要 Windows、已安装的对应 Devin 版本和 Node.js 22 或以上。无需安装 npm 依赖。

解压本项目，在项目目录打开 PowerShell。先预览，脚本只读取安装文件并用临时文件检查语法：

    node .\cli.mjs preview

脚本会查找常见安装目录和 Windows 安装记录。如果提示找不到，或电脑上有多份 Devin，指定包含 Devin.exe 的目录：

    node .\cli.mjs preview --install-dir "D:\Apps\Devin"

预览通过后，保存工作并完全退出 Devin，再执行：

    node .\cli.mjs apply --install-dir "D:\Apps\Devin"

如果预览时自动找到的安装正确，可以省略安装路径参数。脚本确认版本和原版指纹后，备份六个原文件，写入时更新应用已登记的资源校验值。操作成功后手动重新打开 Devin。

## 编辑器菜单

需要把「文件」「编辑」「终端」等通用编辑器菜单也切换为中文时，从 Devin 编辑器的扩展页安装 [Microsoft 的简体中文语言包](https://marketplace.visualstudio.com/items?itemName=MS-CEINTL.vscode-language-pack-zh-hans)。按 Ctrl+Shift+P，运行 Configure Display Language，选择中文（简体）并重启。应用补丁与选择编辑器语言可以分别进行。

## 查看和还原

    node .\cli.mjs status --install-dir "D:\Apps\Devin"
    node .\cli.mjs restore --install-dir "D:\Apps\Devin"

还原前同样需要完全退出 Devin。默认备份放在 %LOCALAPPDATA%\DevinZhCn\backups 下，终端会显示当前安装对应的备份目录。指定其他位置时，之后的命令沿用相同的 --backup-dir 参数。

还原会核对备份和当前安装。Devin 升级后，旧的汉化可能被覆盖。旧备份只用于对应构建。若操作中断后提示仍有锁，检查 Devin 安装目录中 .devin-zh-cn.operation.lock 里的进程号，确认没有补丁操作在运行后，再移除这个锁并用 status 检查状态。

## 验证与贡献

    npm test

仓库测试使用自造字符串，检查文本匹配、占位符保护、翻译入口和安装状态判断。首个版本的完整预览、应用和还原另用 Windows 上该构建的原版资源副本验证。本仓库发布脚本、词条和测试数据，原版程序、已汉化的程序文件和本机备份由使用者保存在本地。
