# Mattofessor

[English](README.md) · [简体中文](README.zh-CN.md) · **繁體中文** · [日本語](README.ja.md) · [한국어](README.ko.md) · [Español](README.es.md) · [Français](README.fr.md) · [Русский](README.ru.md)

一款在 Windows 和 macOS 本機執行的英雄聯盟助手，可以取代 Porofessor：不需要 Overwolf，沒有廣告，也不用註冊帳號。支援繁體中文、簡體中文、英文、日文、韓文、西班牙文、法文和俄文。

> 本頁介紹如何安裝和使用。開發、建置和發佈的說明請見英文版 [README](README.md)。

<p align="center"><img src="docs/screenshots/ingame-panel.png" alt="遊戲內面板" width="900"></p>
<p align="center"><sub>圖中的玩家名稱都是虛構的。</sub></p>

<!-- nav -->
**[功能](#功能):** [個人資料](#個人資料) · [當前對局](#當前對局) · [遊戲內面板](#遊戲內面板) · [版本強勢](#版本強勢) · [出裝](#出裝) · [大混戰的海克斯強化](#大混戰的海克斯強化) · [版本更新](#版本更新) · [評分](#評分) · [聯盟戰棋](#聯盟戰棋) · [小功能](#小功能)  
[安裝](#安裝) · [更新](#更新) · [語言](#語言) · [選用：Riot API 金鑰](#選用riot-api-金鑰) · [資料來源](#資料來源) · [授權](#授權) · [法律聲明](#法律聲明)

## 功能

### 個人資料

你自己（或任何 Riot ID）的單／雙排和彈性積分牌位、過去的牌位、標籤、常用英雄、位置、專精和對戰紀錄。每場都能看 10 名玩家的完整資料：裝備和金錢，或輸出、承受、減免傷害和治療量。

在自己的峽谷一般對戰或積分對戰紀錄旁點選 **AI 復盤**，即可在本機查看經濟變化、陣亡、符文與裝備。啟用[選用的 AI 教練](docs/DEVELOPMENT.md#test-the-post-game-review)後，只有點選產生或追問時才會將對戰摘要與近期對話傳送給 Ollama 或 OpenAI。OpenAI 可能會收費。

<p align="center"><img src="docs/screenshots/profile.png" alt="個人資料和對戰紀錄" width="900"></p>

### 當前對局

英雄選擇階段偵查己方隊友，開局後偵查所有玩家（競技場也可以）。每名玩家顯示：牌位和最高牌位、是否疑似分身帳號、這隻英雄的場數、勝率、KDA 和專精、最近 5 場的 KDA，以及各種標籤（絕活玩家、強勢英雄、勝率、最常玩的英雄類型、預組等）。大混戰和隨機單中只看這類對戰本身，不套用召喚峽谷的標籤（位置、補兵、死亡數）。

<p align="center"><img src="docs/screenshots/live-game.png" alt="當前對局" width="900"></p>

### 遊戲內面板

`Ctrl+Shift+M` 在遊戲畫面上顯示或隱藏面板（刻意避開 Porofessor 使用的 `Ctrl+X`，兩者可以同時執行）。載入畫面時面板會自己出現，對局開始後自動隱藏。`Ctrl+Shift+N` 開關敵方召喚師技能計時（對方使用技能時點一下）。這兩個快速鍵只在對局中有效。

### 版本強勢

召喚峽谷各位置的梯隊榜（勝率、選用率、禁用率），以及大混戰的英雄和海克斯強化勝率，可依牌位區間篩選。

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/aram-champions.png" alt="大混戰英雄梯隊"></td>
    <td width="50%"><img src="docs/screenshots/item-tiers.png" alt="裝備梯隊榜"></td>
  </tr>
</table>

### 出裝

符文和屬性碎片、召喚師技能、技能加點、起始裝備、鞋子和裝備，召喚峽谷依位置區分，隨機單中另有一套。一鍵匯入客戶端，也可以在鎖定英雄時自動匯入。大混戰的出裝頁還會列出這隻英雄的海克斯強化排名。大混戰匯入出裝時，每種出裝流派各產生一套裝備組合，文字跟隨客戶端語言。英雄選擇階段，己方和候選區的每隻英雄都會顯示最佳出裝流派，還會列出你這隻英雄最好的三個強化。

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/builds-aram.png" alt="大混戰出裝和海克斯強化"></td>
    <td width="50%"><img src="docs/screenshots/builds-rift.png" alt="召喚峽谷出裝"></td>
  </tr>
</table>

### 大混戰的海克斯強化

英雄選擇和對局中，依稀有度列出這隻英雄該選和該避開的強化。選擇強化的卡牌出現時，每張卡上方會顯示你這隻英雄搭配這張卡的勝率，並標出最好的一張。卡牌內容用 Windows 內建的文字辨識讀取，依客戶端語言或英文辨識，不會儲存任何畫面。每張卡還會有 S 到 D 的評級，依它能讓你這隻英雄的勝率提高多少而定；你點選的強化會被記下來，顯示在遊戲內面板裡。

<p align="center"><img src="docs/screenshots/augment-cards.png" alt="強化卡牌上方的勝率" width="900"></p>
<p align="center"><sub>卡面是為這張圖畫的示意；遊戲中勝率顯示在遊戲本身的卡牌上方。</sub></p>

### 版本更新

最近 5 個版本的改動，召喚峽谷和大混戰分開顯示，內容來自 Riot 官方的繁體中文公告。

<p align="center"><img src="docs/screenshots/patch-notes.png" alt="版本更新" width="900"></p>

### 評分

每場每名玩家都有 0.0 到 10.0 的表現評分和名次（第 1 到第 10）。勝方最高分是 MVP，敗方最高分是 SVP。

### 聯盟戰棋

在側欄從「聯盟」切換到「戰棋」，就能查看目前版本的陣容。Mattofessor 根據中國伺服器（國服）數百萬場聯盟戰棋積分對戰的資料，列出各陣容的評級（S 到 D）、平均名次、前四率、吃雞率（拿下第一名的比例），以及每項統計的場次。點開陣容，就能看到各等級的陣容變化、每隻棋子的站位、裝備和星等，還能比較這套陣容在各牌位區間的表現，查看最近幾天的走勢。海克斯強化依選取輪次列出，只顯示平均名次。你可以依牌位區間篩選，搜尋棋子、羈絆、裝備或海克斯強化，也可以點星號收藏喜歡的陣容。場次不足的陣容預設隱藏，開啟「顯示小樣本」就能查看。

棋子、裝備、羈絆和海克斯強化各有獨立頁面。點開棋子，可以查看最佳裝備、完整出裝和每日表現，還能看到哪些陣容會用到這隻棋子。選取手上的散裝，裝備助手就會篩選出合適的裝備和出裝搭配。裝備頁列出每件裝備最適合的棋子和合成配方，羈絆頁則依啟動門檻顯示統計資料。在趨勢頁可以看到哪些陣容和棋子的平均名次上升或下降。少數陣容有專門撰寫的攻略，說明何時升等、何時刷牌，並列出前期過渡陣容範例、難度和實戰技巧。攻略由我們撰寫，與統計資料分開顯示。其他陣容提供標準營運方案。

這些工具都不必登入就能使用。陣容模擬器可以搭配棋子、裝備和海克斯強化，查看啟動的羈絆，儲存陣容並產生分享碼。你也可以製作自己的陣容梯隊榜，儲存在這台電腦上，用分享碼或圖片分享。速查表列出本賽季的商店刷新機率、卡池數量、經驗值、金幣和海克斯強化機率，並標明資料來源。對照裝備合成表，就能查出兩件散裝可以合成哪件裝備。

依 Riot 的聯盟戰棋規範，輔助工具不得在對局中偵察對手或提供即時協助，因此對局中除了可以開啟你釘選的陣容參考卡片，Mattofessor 不會顯示任何其他資訊。

### 小功能

遊戲中按住 Tab 可以看到雙方裝備總價和差距。遊戲內視窗的透明度可調，敵方技能計時視窗可以鎖定位置。

## 安裝

1. 打開本儲存庫的 **Releases** 頁面（GitHub 頁面右側），在最新版本裡下載 `Mattofessor_x.y.z_x64-setup.exe`。不要點「Download ZIP」，那是原始碼。
2. 執行安裝程式。因為安裝程式沒有程式碼簽章，Windows 可能會顯示「Windows 已保護您的電腦」：點 **其他資訊**，再點 **仍要執行**。安裝需要系統管理員權限，會安裝到 `C:\Program Files\Mattofessor`，並建立桌面捷徑。
3. 打開英雄聯盟並登入，Mattofessor 會自己連上客戶端。它預設開機啟動，可以在設定裡關閉。
4. 選用：申請你自己的免費 Riot API 金鑰，就能看到準確的積分勝敗場數。路徑是 設定 > Riot API 金鑰（可選）> **圖文分步教程**。每個人使用自己的金鑰，不要把你的分享給別人。

需要 Windows 10 或 11（缺少 WebView2 時會自動安裝）。遊戲要使用 **無邊框** 或 **視窗** 模式，遊戲內面板才能顯示在遊戲畫面上。快速鍵：`Ctrl+Shift+M` 面板，`Ctrl+Shift+N` 敵方技能計時，都可以在設定裡更改。解除安裝請到 Windows 設定 > 應用程式。勾選 **Delete the application data** 會刪除應用程式儲存的所有內容；不勾選則保留在 `%APPDATA%\Mattofessor`。

### 防毒軟體報毒

**「Windows 已保護您的電腦」** 是因為安裝程式沒有程式碼簽章，並不表示發現了病毒。請先確認安裝程式是從本儲存庫的 Releases 頁面下載的，再點 **其他資訊** > **仍要執行**。

**如果防毒軟體顯示具體的威脅名稱（例如「木馬」或「盜號程式」），或者隔離了檔案**，請不要執行或還原它，也不要加入信任清單。這有可能是誤判：這個應用程式沒有程式碼簽章，而且會讀取英雄聯盟客戶端本機的登入檔（lockfile）和螢幕畫面。但請先讓我們查清楚。請[提交 issue](https://github.com/mattcui951/mattofessor/issues)，寫明應用程式版本、檔案名稱、防毒軟體名稱和偵測名稱；如果檔案還能讀取，請附上它的 SHA-256（在 PowerShell 裡執行 `Get-FileHash <檔案>`）。你可以把它和 Releases 頁面上顯示的值比對。兩者一致只代表你拿到的是我們發布的檔案，並不證明檔案一定安全。

### macOS

1. 從最新版本下載 `Mattofessor_x.y.z_universal.dmg`（Apple 晶片和 Intel 通用），打開後把 Mattofessor 拖到「應用程式」。
2. 想在增幅裝置卡片上看到勝率，請在 **系統設定 > 隱私權與安全性 > 螢幕與系統錄音** 中允許 Mattofessor（設定 > 增幅裝置識別裡有按鈕），然後重新啟動 Mattofessor。

需要 macOS 13 或更新版本（卡片勝率需要 macOS 14）。Mattofessor 常駐選單列；設定儲存在 `~/Library/Application Support/Mattofessor`，Riot 金鑰儲存在鑰匙圈中。解除安裝時，先在設定裡關閉「登入時啟動」並移除 Riot 金鑰，再把應用程式移到垃圾桶，然後刪除 `~/Library/Application Support/Mattofessor`、`~/Library/WebKit/com.matt.mattofessor` 和 `~/Library/Caches/com.matt.mattofessor`。

## 更新

Mattofessor 會在背景檢查本儲存庫的最新版本（不需要 GitHub 帳號）：每 30 分鐘檢查一次，打開視窗或切回視窗時也會檢查。有新版本時會顯示提示列，點 **立即更新** 並允許 Windows 的提示，它就會重新啟動到新版本。對局中不會更新。可以在 設定 > 更新 裡關閉自動檢查，或點 **檢查更新** 手動檢查。

## 語言

設定 > 語言 裡可以選擇一種語言，也可以跟隨英雄聯盟客戶端。每種語言只顯示該語言的文字：英雄、裝備和強化的名稱與說明、規則、版本公告都來自 Riot 在該語言的官方資料。還沒有翻譯的內容會隱藏並顯示筆數，不會混入其他語言的文字。

## 選用：Riot API 金鑰

英雄聯盟客戶端會隱藏其他玩家的積分敗場。填上 Riot API 金鑰後，每名玩家都能看到準確的積分勝敗場數和勝率，分身帳號的判斷也會更準。在 [developer.riotgames.com](https://developer.riotgames.com/) 用 Riot 帳號登入，選擇 Register Product > Personal API Key：僅限個人使用，送出後立即通過，而且不會過期。控制台首頁的 Development API Key 24 小時就失效，所以應用程式裡的教學不使用它。金鑰以 Windows DPAPI 加密儲存在本機，介面上不會顯示。

## 資料來源

- 已登入的英雄聯盟客戶端的本機介面（LCU）和遊戲的 Live Client Data API。名稱和圖示來自 Riot 公開的 Data Dragon。沒有我們自己的伺服器。
- 召喚峽谷的梯隊榜和出裝：OP.GG 的公開介面（[opgginc/opgg-mcp](https://github.com/opgginc/opgg-mcp)）。
- 大混戰的勝率：海克斯大乱斗统计数据（[czgreat/aramhex-data](https://github.com/czgreat/aramhex-data)），採用 [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) 授權，資料來自中國伺服器的數百萬場對戰。Mattofessor 會在顯示這些數據的地方註明出處，並且永久免費（非商業）。
- 大混戰的英雄調整：[英雄聯盟 Wiki](https://wiki.leagueoflegends.com/en-us/ARAM:_Mayhem)（CC BY-SA 3.0）。強化的名稱和說明來自 Riot 的遊戲資料（透過 [CommunityDragon](https://communitydragon.org)）。
- 版本公告：Riot 官方各語言公告。
- 聯盟戰棋陣容：騰訊公開的國服聯盟戰棋統計資料，Mattofessor 每天檢查四次。騰訊只統計能辨識出陣容的對局，約占全部對局的四成，因此 Mattofessor 會標示每項統計的場次和資料更新時間。
- 聯盟戰棋速查表（商店刷新機率、卡池數量、經驗值、金幣、海克斯強化）：我們參考 Riot 的版本公告和社群常用資料，每個賽季手動更新。每張表都標明資料來源和查核日期。

## 授權

Mattofessor 可以免費使用，但不允許重複使用它的程式碼。1.0.46 之後的所有版本適用[這份授權條款](LICENSE)；1.0.46 及更早的版本仍採用 MIT 授權。顯示的資料各自沿用原本的授權：AramHex 的資料是 CC BY-NC 4.0，英雄聯盟 Wiki 的內容是 CC BY-SA 3.0，Riot 的遊戲資料和版本公告歸 Riot 所有。

## 法律聲明

Mattofessor 未經 Riot Games 認可，不代表 Riot Games 或任何正式參與製作、管理 Riot Games 旗下產品人員的觀點或意見。Riot Games 及其所有相關產品是 Riot Games, Inc. 的商標或註冊商標。
