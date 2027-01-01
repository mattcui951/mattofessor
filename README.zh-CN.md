# Mattofessor

[English](README.md) · **简体中文** · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Español](README.es.md) · [Français](README.fr.md) · [Русский](README.ru.md)

一款在 Windows 和 macOS 本地运行的英雄联盟助手，可以替代 Porofessor：不需要 Overwolf，没有广告，也不用注册账号。支持简体中文、繁体中文、英语、日语、韩语、西班牙语、法语和俄语。

> 本页介绍怎么安装和使用。开发、构建和发布的说明见英文版 [README](README.md)。

<p align="center"><img src="docs/screenshots/zh/ingame-panel.png" alt="游戏内面板" width="900"></p>
<p align="center"><sub>图中的玩家名字都是虚构的。</sub></p>

<!-- nav -->
**[功能](#功能):** [个人资料](#个人资料) · [当前对局](#当前对局) · [游戏内面板](#游戏内面板) · [版本强势](#版本强势) · [出装](#出装) · [海克斯大乱斗的海克斯](#海克斯大乱斗的海克斯) · [版本更新](#版本更新) · [评分](#评分) · [云顶之弈](#云顶之弈) · [小功能](#小功能)  
[安装](#安装) · [更新](#更新) · [语言](#语言) · [可选：Riot API 密钥](#可选riot-api-密钥) · [数据来源](#数据来源) · [许可证](#许可证) · [法律声明](#法律声明)

## 功能

### 个人资料

你自己（或任何 Riot ID）的单双排和灵活排位段位、往期段位、标签、常用英雄、位置、熟练度和对局记录。每局都能看 10 名玩家的完整数据：出装和金钱，或者输出、承伤、减免和治疗。

在自己的峡谷匹配或排位战绩旁点击 **AI 复盘**，可在本机查看经济变化、阵亡、符文和装备。启用[可选的 AI 教练](docs/DEVELOPMENT.md#test-the-post-game-review)后，只有点击生成或追问时才会将战绩摘要和近期对话发送给 Ollama 或 OpenAI。OpenAI 可能收取费用。

<p align="center"><img src="docs/screenshots/zh/profile.png" alt="个人资料和战绩" width="900"></p>

### 当前对局

英雄选择阶段侦察己方队友，开局后侦察全部玩家（斗魂竞技场也可以）。每名玩家显示：段位和最高段位、是否疑似小号、这个英雄的场次、胜率、KDA 和熟练度、最近 5 局的 KDA，以及各种标签（绝活哥、强势英雄、胜率、常玩的英雄类型、组排等）。海克斯大乱斗和极地大乱斗只看这类对局本身，不套用召唤师峡谷的标签（位置、补刀、死亡数）。

<p align="center"><img src="docs/screenshots/zh/live-game.png" alt="当前对局" width="900"></p>

### 游戏内面板

`Ctrl+Shift+M` 在游戏画面上显示或隐藏面板（特意避开 Porofessor 用的 `Ctrl+X`，两者可以同时运行）。加载界面时面板会自己弹出，对局开始后自动隐藏。`Ctrl+Shift+N` 打开或关闭敌方召唤师技能计时（对方用技能时点一下）。这两个快捷键只在对局中生效。

### 版本强势

召唤师峡谷各位置的梯队榜（胜率、选取率、禁用率），以及海克斯大乱斗的英雄和海克斯胜率，可按段位区间筛选。

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/zh/aram-champions.png" alt="海克斯大乱斗英雄梯队"></td>
    <td width="50%"><img src="docs/screenshots/item-tiers.png" alt="装备梯队榜"></td>
  </tr>
</table>

### 出装

符文和属性碎片、召唤师技能、加点顺序、出门装、鞋子和装备，召唤师峡谷按位置分，大乱斗单独一套。一键导入客户端，也可以在锁定英雄时自动导入。海克斯大乱斗的出装页还会给这个英雄的海克斯排名。海克斯大乱斗导入出装时，每种出装流派各生成一套装备方案，文字跟随客户端语言。英雄选择阶段，己方和候选席的每个英雄都会显示最佳出装流派，还会列出你这个英雄最好的三个海克斯。

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/zh/builds-aram.png" alt="海克斯大乱斗出装和海克斯"></td>
    <td width="50%"><img src="docs/screenshots/builds-rift.png" alt="召唤师峡谷出装"></td>
  </tr>
</table>

### 海克斯大乱斗的海克斯

英雄选择和对局中，按稀有度列出这个英雄该选和该避开的海克斯。选海克斯的卡牌弹出时，每张卡上方会显示你这个英雄配这张卡的胜率，并标出最好的一张。卡牌内容用 Windows 自带的文字识别读取，按客户端语言或英语识别，不保存任何画面。每张卡还会有一个 S 到 D 的评级，看它能把你这个英雄的胜率提高多少；你点选的海克斯会被记下来，显示在游戏内面板里。

<p align="center"><img src="docs/screenshots/zh/augment-cards.png" alt="海克斯卡牌上方的胜率" width="900"></p>
<p align="center"><sub>卡面是为这张图画的示意；游戏里胜率显示在游戏自己的卡牌上方。</sub></p>

### 版本更新

最近 5 个版本的改动，召唤师峡谷和海克斯大乱斗分开显示。内容来自官方公告，简体中文用的是腾讯官方的中文公告。

<p align="center"><img src="docs/screenshots/patch-notes.png" alt="版本更新" width="900"></p>

### 评分

每局每名玩家都有 0.0 到 10.0 的表现评分和名次（第 1 到第 10）。胜方最高分是 MVP，败方最高分是 SVP。

### 云顶之弈

在侧栏从“联盟”切到“云顶”，就能看到当前版本的阵容。Mattofessor 根据国服数百万场云顶之弈排位赛的数据，列出每套阵容的评级（S 到 D）、平均名次、前四率、吃鸡率（拿到第一名的比例），以及各项数据对应的场次。点开一套阵容，可以看各等级的阵容搭配、每名弈子的站位、装备和星级，还可以比较这套阵容在各段位的表现，查看最近几天的走势。海克斯强化按选择轮次列出，只显示平均名次。可以按段位筛选，搜索弈子、羁绊、装备或海克斯强化，也可以点星标收藏喜欢的阵容。场次不足的阵容默认隐藏，打开“显示小样本”就能看到。

弈子、装备、羁绊和海克斯强化各有独立页面。点开弈子，可以查看最佳装备、完整出装和每日表现，还能看到哪些阵容会用到这名弈子。选出手头的散件，装备助手就会筛出合适的装备和出装方案。装备页列出每件装备最适合的弈子和合成配方，羁绊页按激活档位显示数据。趋势页能看到哪些阵容和弈子的平均名次在上升或下降。少数阵容有专门编写的攻略，介绍什么时候升级、什么时候D牌，并列出前期过渡阵容示例、难度和实战技巧。攻略由我们编写，与统计数据分开显示。其他阵容提供标准运营方案。

这些工具无需登录就能用。阵容模拟器可以搭配弈子、装备和海克斯强化，查看激活的羁绊，保存阵容并生成分享码。你也可以制作自己的阵容梯队榜，保存在本机，用分享码或图片分享。速查表列出本赛季的商店刷新概率、卡池数量、经验值、金币和海克斯强化概率，并标明数据来源。对照装备合成表，就能查出两个散件可以合成哪件装备。

Riot 的云顶之弈规则禁止辅助工具在对局中侦察对手或提供实时辅助，因此对局期间除了可以打开你固定的阵容参考卡片，Mattofessor 不显示任何其他信息。

### 小功能

游戏中按住 Tab 可以看到双方装备总价和差距。游戏内窗口的透明度可调，敌方技能计时窗口可以锁定位置。

## 安装

1. 打开本仓库的 **Releases** 页面（GitHub 页面右侧），在最新版本里下载 `Mattofessor_x.y.z_x64-setup.exe`。不要点 "Download ZIP"，那是源代码。
2. 运行安装包。因为安装包没有代码签名，Windows 可能会提示"Windows 已保护你的电脑"：点 **更多信息**，再点 **仍要运行**。安装需要管理员权限，会装到 `C:\Program Files\Mattofessor`，并创建桌面快捷方式。
3. 打开英雄联盟并登录，Mattofessor 会自己连上客户端。它默认开机启动，可以在设置里关掉。
4. 可选：申请你自己的免费 Riot API 密钥，就能看到准确的排位胜负场。路径是 设置 > Riot API 密钥（可选）> **图文分步教程**。每个人用自己的密钥，不要把你的分享给别人。

需要 Windows 10 或 11（缺少 WebView2 时会自动安装）。游戏要用 **无边框** 或 **窗口** 模式，游戏内面板才能显示在游戏画面上。快捷键：`Ctrl+Shift+M` 面板，`Ctrl+Shift+N` 敌方技能计时，都可以在设置里改。卸载请到 Windows 设置 > 应用。勾选 **Delete the application data** 会删除应用保存的所有内容；不勾选则保留在 `%APPDATA%\Mattofessor`。

### 杀毒软件报毒

**"Windows 已保护你的电脑"** 是因为安装包没有代码签名，并不表示发现了病毒。请先确认安装包是从本仓库的 Releases 页面下载的，再点 **更多信息** > **仍要运行**。

**如果火绒、360 等杀毒软件报出具体的威胁名称（例如"木马"或"盗号程序"），或者隔离了文件**，请不要运行或恢复它，也不要加入信任区。这有可能是误报：这个应用没有代码签名，而且会读取英雄联盟客户端本地的登录文件（lockfile）和屏幕画面。但请先让我们查清楚。请[提交 issue](https://github.com/mattcui951/mattofessor/issues)，写明应用版本、文件名、杀毒软件名称和检测名称；如果文件还能读取，请附上它的 SHA-256（在 PowerShell 里运行 `Get-FileHash <文件>`）。你可以把它和 Releases 页面上显示的值对比。两者一致只说明你拿到的是我们发布的文件，并不证明文件一定安全。

### macOS

1. 从最新版本下载 `Mattofessor_x.y.z_universal.dmg`（Apple 芯片和 Intel 通用），打开后把 Mattofessor 拖到“应用程序”。
2. 想在海克斯卡片上看到胜率，请在 **系统设置 > 隐私与安全性 > 录屏与系统录音** 中允许 Mattofessor（设置 > 海克斯识别里有按钮），然后重启 Mattofessor。

需要 macOS 13 或更新版本（卡片胜率需要 macOS 14）。Mattofessor 常驻菜单栏；设置保存在 `~/Library/Application Support/Mattofessor`，Riot 密钥保存在钥匙串中。卸载时，先在设置里关闭“登录时启动”并移除 Riot 密钥，再把应用移到废纸篓，然后删除 `~/Library/Application Support/Mattofessor`、`~/Library/WebKit/com.matt.mattofessor` 和 `~/Library/Caches/com.matt.mattofessor`。

## 更新

Mattofessor 会在后台检查本仓库的最新版本（不需要 GitHub 账号）：每 30 分钟检查一次，打开窗口或切回窗口时也会检查。有新版本时会显示提示条，点 **立即更新** 并允许 Windows 的提示，它就会重启到新版本。对局中不会更新。可以在 设置 > 更新 里关掉自动检查，或者点 **检查更新** 手动检查。

## 语言

设置 > 语言 里可以选一种语言，也可以跟随英雄联盟客户端。每种语言只显示这种语言的文字：英雄、装备和海克斯的名字和说明、规则、版本公告都来自 Riot 在这种语言下的官方数据。还没有翻译的内容会隐藏起来并显示条数，不会混进其他语言的文字。

## 可选：Riot API 密钥

英雄联盟客户端会隐藏其他玩家的排位负场。填上 Riot API 密钥后，每名玩家都能看到准确的排位胜负场和胜率，小号判断也会更准。在 [developer.riotgames.com](https://developer.riotgames.com/) 用 Riot 账号登录，选择 Register Product > Personal API Key：仅限个人使用，提交后马上通过，而且不会过期。控制台首页的 Development API Key 24 小时就失效，所以应用里的教程不用它。密钥用 Windows DPAPI 加密保存在本机，界面上不会显示。

## 数据来源

- 已登录的英雄联盟客户端的本地接口（LCU）和游戏的 Live Client Data API。名字和图标来自 Riot 公开的 Data Dragon。没有我们自己的服务器。
- 召唤师峡谷的梯队榜和出装：OP.GG 的公开接口（[opgginc/opgg-mcp](https://github.com/opgginc/opgg-mcp)）。
- 海克斯大乱斗的胜率：海克斯大乱斗统计数据（[czgreat/aramhex-data](https://github.com/czgreat/aramhex-data)），采用 [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) 许可，数据来自国服的数百万场对局。Mattofessor 会在显示这些数据的地方注明出处，并且永久免费（非商业）。
- 海克斯大乱斗的英雄调整：[英雄联盟 Wiki](https://wiki.leagueoflegends.com/en-us/ARAM:_Mayhem)（CC BY-SA 3.0）。海克斯名字和说明来自 Riot 的游戏数据（通过 [CommunityDragon](https://communitydragon.org)）。
- 版本公告：Riot 官方各语言公告，简体中文用腾讯官方公告（lol.qq.com）。
- 云顶之弈阵容：腾讯公开的国服云顶之弈统计数据，每天检查 4 次。腾讯只统计能识别出阵容的对局，约占全部对局的四成，因此 Mattofessor 会标出各项数据对应的场次和数据更新时间。
- 云顶之弈速查表（商店刷新概率、卡池数量、经验值、金币、海克斯强化）：我们参考 Riot 的版本公告和社区常用资料，每个赛季手动更新。每张表都标明数据来源和核对日期。

## 许可证

Mattofessor 可以免费使用，但不允许复用它的代码。1.0.46 之后的所有版本适用[这份许可协议](LICENSE)；1.0.46 及更早的版本仍采用 MIT 许可证。展示的数据各自沿用原来的许可：AramHex 的数据是 CC BY-NC 4.0，英雄联盟 Wiki 的内容是 CC BY-SA 3.0，Riot 的游戏数据和版本公告归 Riot 所有。

## 法律声明

Mattofessor 未获得 Riot Games 的认可，不代表 Riot Games 或任何正式参与制作、管理 Riot Games 旗下产品的人员的观点或意见。Riot Games 及其所有相关产品是 Riot Games, Inc. 的商标或注册商标。
