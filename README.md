<p align="center">
  <img src="docs/wave.svg" width="21%" alt="">
  <img src="frontend/public/mark.svg" width="68" height="68" alt="拾音应用图标">
  <img src="docs/wave.svg" width="21%" alt="">
</p>

<h1 align="center">拾音 · Music Player</h1>

<p align="center">
  <strong>把 B 站音乐和本地录音放进同一张歌单。</strong><br>
  <sub>Windows 本地运行 · 手机浏览器可用 · 无需注册</sub>
</p>

<p align="center">
  <a href="#start">快速开始</a> · <a href="#search">找歌</a> · <a href="#playback">播放</a> · <a href="#lyrics">歌词</a> · <a href="#phone">手机</a> · <a href="#library">管理</a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/library-dark.png">
    <img src="docs/screenshots/library-light.png" width="100%" alt="拾音桌面曲库正在播放《小星星》，左栏是个人歌单，中间列出曲目，右侧显示黑胶唱片和下一首，底栏显示播放进度">
  </picture>
  <br>
  <sub>查看大图　<a href="docs/screenshots/library-light.png">浅色</a> / <a href="docs/screenshots/library-dark.png">深色</a> / <a href="docs/screenshots/bilibili.png">B 站联动</a> / <a href="docs/screenshots/mobile-home.png">手机曲库</a></sub>
</p>

搜《就是爱你》，能在曲库里看到陶喆的 MV、录音棚试听和他与林俊杰的合唱现场。**同一首歌的不同版本可以分别收藏**。把现场版放进通勤歌单，把录音棚版留到晚上听，每个版本都能单独校准歌词。

![在我的曲库里搜索《就是爱你》，对比 MV、录音棚试听和直播合唱三个版本](docs/screenshots/versions.png)

<a name="start"></a>

## 快速开始

准备一台 Windows 电脑，安装 **JDK 17 或 21**、**Node.js**（20.x 至少为 20.19，或使用 22.12 及以上版本）和 **Microsoft Edge**。下载并解压项目，在根目录双击 [**start.cmd**](start.cmd)，或在 PowerShell 中运行下面的命令。

```powershell
.\start.cmd
```

首次启动需要联网安装依赖，完成后自动打开独立播放窗口。无需安装浏览器扩展，也无需登录 B 站就可以试听公开、允许站外播放的内容。

**第一次打开，试试这两首歌**

- 点《小星星》的**音频**版本，再点 **歌词**。选中第四句，底栏会跳到约 17 秒。这首内置录音可以直接体验同步歌词。
- 按 <kbd>Ctrl</kbd> + <kbd>K</kbd> 输入 `稻香 周杰伦`，点 **B 站搜索**。右键喜欢的封面，选 **新建歌单并加入**，第一张歌单就有了。

<details>
<summary><strong>使用日常浏览器、退出播放器或更新版本</strong></summary>

运行 `.\start.cmd -WebOnly`，然后访问 [http://127.0.0.1:18765/](http://127.0.0.1:18765/)。这两种启动方式使用同一个本机服务。普通网页可通过本机后台 Edge 联动官方播放器，同一时间支持一个标签页使用后台播放。

- 独立窗口自己启动的服务会随窗口关闭。网页模式下，在启动服务的终端按 <kbd>Ctrl</kbd> + <kbd>C</kbd> 退出。
- 启动器会复用已经运行的服务。更新代码后，先停止旧服务再启动，才会重新构建。
- 独立窗口和日常浏览器分别保存歌单，切换前可以先[导出备份](#library)。

</details>

<a name="search"></a>

## 找到想听的版本

在 **我的曲库** 里输入歌名或歌手，按回车先查已收录的曲目。没有匹配时会接着显示 B 站结果。也可以直接选 **B 站搜索**，试试 `晴天 钢琴`、`周杰伦 现场` 这类带版本信息的关键词。

![搜索稻香 周杰伦，结果卡片显示封面、标题、UP 主和时长，右键菜单可选择歌单或插播下一首](docs/screenshots/search.png)

| 想做什么 | 操作 |
| --- | --- |
| 听听这个版本 | 点封面试听，对照标题、UP 主和时长选曲 |
| 收藏到已有歌单 | 电脑右键卡片选歌单，手机点 **···** 选歌单 |
| 连续收藏多首 | 把搜索结果的封面或标题拖到左侧歌单，看到 **松开加入** 就松手 |
| 只想接着听 | 选 **插播下一首** 或 **加入队列**，保留原歌单顺序 |

<details>
<summary><strong>操作演示　拖放收藏与链接导入</strong></summary>

拖动钢琴版《晴天》的封面，等左侧「晚风电台」出现紫色虚线框再松手。打开歌单就能看到新曲目。相同 BV 号和分 P 在同一张歌单里只收一次。

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/screenshots/search-drag.png">
    <img src="docs/screenshots/playlist-drop.gif" width="100%" alt="从搜索结果拖入钢琴版《晴天》，晚风电台出现松开加入提示，打开歌单查看新曲目">
  </picture>
  <br>
  <sub><a href="docs/screenshots/playlist-drop.gif">拖放实录</a>　/　<a href="docs/screenshots/search-drag.png">查看静态图</a></sub>
</p>

**手里有链接时**，直接粘贴到顶部搜索框，或打开 **B 站曲目 → 通过链接导入**。支持 BV 号、视频网址、分享文案和 `b23.tv` 短链。多分 P 视频可以用 `?p=2` 指定第二段。

![通过链接导入表单，已填入带分 P 参数的 B 站视频网址](docs/screenshots/import-link.png)

</details>

<a name="playback"></a>

## 排好歌单，随时插播

**歌单**保存你想留下的曲目，**播放队列**决定这一次听什么。点 **播放歌单** 按当前模式开播，也可以点歌单里的某一首开始。想先安排顺序，点 **载入队列**，用右侧箭头调序。喜欢这次的组合，就用 **从队列添加** 存进歌单。

![晚风电台歌单和右侧待播队列，底栏展开四种播放模式，当前选中歌单循环](docs/screenshots/playlist.png)

底栏和队列共用同一个播放模式，刷新后会记住选择。随机循环中，点 **上一首** 可以回到刚才听过的曲目。

| 顺序播放 | 歌单循环 | 单曲循环 | 随机循环 |
| :---: | :---: | :---: | :---: |
| 到队尾停止 | 再听一轮 | 重播这首 | 每轮洗牌 |

### 在电脑上播放 B 站曲目

右侧出现 **底栏已同步** 后，可以在底栏暂停、调音量、拖动进度，播完会按所选模式切歌或循环。在独立窗口里，操作右侧的官方播放器也会更新底栏。

![桌面独立窗口播放《青花瓷》，右侧显示 B 站官方播放器和底栏已同步，底部为对应的时间轴](docs/screenshots/bilibili.png)

如果选择 **仅在网页视频内播放**，暂停和实时进度由视频控件接管，切歌改为手动。有时长时，底栏可从选定时间重新加载视频。点 **重新连接** 可尝试恢复联动。

<a name="lyrics"></a>

## 跟着歌词听，点一句就能跳转

<p align="center">
  <a href="docs/screenshots/now-playing.png"><img src="docs/screenshots/now-playing.png" width="31%" alt="窄窗口正在播放面板，黑胶唱机下方可加入歌单或查看下一首"></a>
  <a href="docs/screenshots/lyrics-follow.gif"><picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/screenshots/lyrics.png">
    <img src="docs/screenshots/lyrics-follow.gif" width="31%" alt="播放小星星时歌词逐句高亮，点击第四句后，底栏同步从第 8 秒跳到第 17 秒">
  </picture></a>
  <a href="docs/screenshots/queue.png"><img src="docs/screenshots/queue.png" width="31%" alt="待播队列支持上下移动、移除曲目和切换播放模式"></a>
  <br>
  <sub>窄窗口实录　·　正在播放　/　<a href="docs/screenshots/lyrics-follow.gif">点击歌词跳转</a>　/　播放队列　·　<a href="docs/screenshots/lyrics.png">查看静态图</a></sub>
</p>

- **自动找词**　播放 B 站曲目时优先读取已保存的歌词。开启自动匹配后，拾音会尝试向 [LRCLIB](https://lrclib.net/docs) 查询。歌名和歌手一致、时长相差不超过 2 秒且时间戳有效，才会自动绑定。
- **选择版本**　遇到现场版、翻唱或同名歌曲时，可以从候选里选择。查找超时或没有合适的结果，可以改歌名和歌手重试，或导入带时间戳的 UTF-8 `.lrc` 文件。
- **校准时间**　歌词慢了就点 **提前 0.5 秒**，快了就点 **延后 0.5 秒**。歌词和偏移按 BV 号及分 P 分开保存。

<details>
<summary><strong>查看自动匹配、重新选择和时间校准面板</strong></summary>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/match-dark.png">
    <img src="docs/screenshots/match-light.png" width="285" alt="《青花瓷》已自动匹配歌词，支持更换歌词、重新选择、解除绑定与重置时间">
  </picture>
</p>

**自动匹配**默认开启。查询会把识别出的歌名、歌手和可用时长发送给 LRCLIB。取消勾选即可关闭后续自动查询。主动解除绑定后，这个分 P 需要手动选择歌词。

</details>

<a name="phone"></a>

## 手机听歌

电脑保持运行，手机用浏览器打开拾音，无需安装应用。配对后可以在手机搜歌、收藏、管理歌单，也可以选择让电脑出声。

<p align="center">
  <a href="docs/screenshots/mobile-pair.png"><img src="docs/screenshots/mobile-pair.png" width="31%" alt="手机连接拾音的八位配对码输入页"></a>
  <a href="docs/screenshots/mobile-home.png"><img src="docs/screenshots/mobile-home.png" width="31%" alt="手机曲库首页，顶部可以搜索和导入，底部有四个导航入口"></a>
  <a href="docs/screenshots/mobile-playlist.png"><img src="docs/screenshots/mobile-playlist.png" width="31%" alt="手机上的午后电台歌单，已收录两个版本的花海，支持调序和载入队列"></a>
  <br>
  <sub>连接拾音　/　触屏曲库　/　管理歌单</sub>
</p>

1. 手机和电脑接入同一个可信 Wi-Fi。点电脑右上角 **连接手机**，选择当前 Wi-Fi 对应的地址。
2. 按需勾选歌单互传或电脑播放控制，点 **开启手机连接**。只想在手机上听歌，两项都可以不选。
3. 手机扫码打开页面，或在常用浏览器输入面板里的局域网网址和 **8 位配对码**。手机上的 `127.0.0.1` 指向手机自身。

### 声音从哪里播放？

| 播放方式 | 出声设备 | 操作 |
| --- | --- | --- |
| B 站官方播放器 | 手机 | 点画面播放、暂停和调进度。手动切歌和滚动歌词，有时长时可点歌词重新定位 |
| 本机文件 | 手机 | 用音乐底栏控制播放和进度，支持同步歌词、连续播放和四种播放模式 |
| 遥控电脑 | 电脑 | 配对时允许手机控制电脑。在手机点 **播放设备 → 电脑播放**，用底栏暂停、调进度、切歌和循环 |

<p align="center">
  <a href="docs/screenshots/mobile-player.png"><img src="docs/screenshots/mobile-player.png" width="31%" alt="手机直连 B 站，底部官方小画面展开，显示视频内的播放进度"></a>
  <a href="docs/screenshots/mobile-music.png"><img src="docs/screenshots/mobile-music.png" width="31%" alt="手机已匹配两首本机音源，音乐底栏正在播放并开启歌单循环"></a>
  <a href="docs/screenshots/mobile-speaker.png"><img src="docs/screenshots/mobile-speaker.png" width="31%" alt="手机遥控电脑播放《花海》，面板提示声音从电脑输出，底栏同步到 1 分 51 秒"></a>
  <br>
  <sub>官方小画面　/　本机音乐底栏　/　遥控电脑</sub>
</p>

**想在手机上只听声音、自动切歌？** 打开 **B 站曲目 → 匹配本机音源**，选择自己有权使用的音频或视频。拾音保留原来的封面、歌名和歌单位置，播放你选择的本机文件。只有 B 站链接时，手机仍使用官方播放器。

<details>
<summary><strong>批量匹配本机音源，处理重名和多分 P</strong></summary>

1. 可以一次选择多个文件。文件名用歌名、歌手加歌名、视频标题或 BV 号。多分 P 文件可以命名为 `BV1Ga41127eH_P1.mp4`。
2. 检查匹配结果。重名、多个文件对应同一首或时长明显不同的项目需要你确认。文件名无关时，可以在下拉框指定曲目，或点 **选当前曲目**。
3. 点 **确认绑定** 或 **绑定并播放**。以后点同一个分 P 会优先使用该文件。点 **播放已匹配** 可连续听已有本机音源的曲目。

<p align="center">
  <a href="docs/screenshots/mobile-review.png"><img src="docs/screenshots/mobile-review.png" width="43%" alt="同一曲目对应多个文件或出现同名版本时，可手动选择或跳过"></a>
  <a href="docs/screenshots/mobile-match.png"><img src="docs/screenshots/mobile-match.png" width="43%" alt="一个 MP4 按 BV 号匹配，另一个文件按标题匹配，确认后可以绑定并播放"></a>
  <br>
  <sub>有歧义时手动选　/　确认两首匹配结果</sub>
</p>

浏览器只能读取你选中的文件。视频按音乐方式播放声音，浏览器会保存完整文件，占用相应的存储空间。建议先试 MP3 或带 AAC 音轨的 MP4。需要更换文件时，点曲目旁的 **··· → 本地音源**。

</details>

<details>
<summary><strong>配对有效期、网络要求和手机兼容性</strong></summary>

手机连接使用局域网明文 HTTP，请只在可信网络开启。配对码 5 分钟内可用一次，一次可连接一个浏览器，配对后最长 12 小时。使用完可在电脑点 **关闭手机连接**。

若手机打不开页面，检查电脑选择的网卡、Wi-Fi 是否允许设备互访，以及系统防火墙。扫码进入应用内浏览器后想换浏览器，请重新开启连接，再使用新地址和配对码。

手机画面来自 Edge 触屏模拟环境，本机匹配示例使用项目内置的童谣录音。不同手机和应用内浏览器对文件格式、自动播放和存储的支持会有差别。官方播放器停在封面时，轻点画面开始播放。

</details>

<a name="library"></a>

## 管理自己的曲库

### 导入一首歌，或给已有曲目换音源

<p align="center">
  <a href="docs/screenshots/import-local.png"><img src="docs/screenshots/import-local.png" width="47%" alt="导入本地音频时同时选中 MP3 文件和对应的 LRC 歌词"></a>
  <a href="docs/screenshots/bind-local.png"><img src="docs/screenshots/bind-local.png" width="47%" alt="在已有的夏天的风条目上保存本地音源和歌词"></a>
  <br>
  <sub>作为新曲目导入　/　为已收藏的版本绑定文件</sub>
</p>

点右上角 **导入音频**，可以把本地文件作为新曲目加入队列，也能一起选取 LRC。想沿用已经收藏的 B 站条目，就在该曲目的 **本地音源** 里保存文件。解除绑定后可重新使用官方播放器。

### 整理歌单与最近播放

- **管理歌单**　点侧栏的 **＋**，或在曲目菜单里选 **新建歌单并加入**。展开 **管理歌单** 可重命名或删除歌单。
- **改曲目名称**　播放 B 站曲目时，展开 **正在播放 → 曲目信息**，输入好记的歌名，点 **保存名称**。这里也能打开 B 站来源。
- **从歌单移除**　点曲目右侧的 **×**，其他歌单和曲库里的版本会保留。
- **从曲库删除**　对导入的曲目点 **··· → 从曲库删除**。确认后会移除所有歌单、队列和最近播放中的引用，同时清除对应歌词和浏览器内的文件副本。设备上的原文件、B 站原视频及其他分 P 保留。

<p align="center">
  <a href="docs/screenshots/new-playlist.png"><img src="docs/screenshots/new-playlist.png" width="47%" alt="在加入歌单窗口输入午后散步，创建歌单并加入稻香"></a>
  <a href="docs/screenshots/remove-track.png"><img src="docs/screenshots/remove-track.png" width="47%" alt="删除夏天的风前显示对应 BV、分 P、涉及的歌单与清理范围"></a>
</p>

**最近播放**最多保留 30 首曲目。同一首再听会排到最前面，点 **清除记录** 可清空历史。

![最近播放记录中有《小星星》和《玛丽有只小羊羔》，右上角可清除记录](docs/screenshots/history.png)

### 换浏览器或把歌单带到手机

| 场景 | 操作 |
| --- | --- |
| 换电脑、换浏览器或更改访问地址 | 在原来的 **本地歌单** 页面点 **导出歌单**，在新环境点 **导入歌单**，选择备份的 JSON 文件 |
| 在电脑与手机之间传歌单 | 配对时允许互传。在一端点 **发送到手机** 或 **发送到电脑**，另一端点 **接收并合并** |

**同名歌单会合并去重。** 备份和互传包含歌单、内置录音引用及 B 站曲目信息。本机文件、独立导入的本地歌曲、歌词、时间校准、队列和历史留在原浏览器。两端修改后需再次传送。

歌单和导入的文件保存在当前浏览器的站点数据中。即使在同一台电脑上，`localhost` 和 `127.0.0.1` 也会使用不同的存储空间。清理站点数据前请先导出歌单，并另行保留原始文件。

---

## 项目与开发

拾音使用 **React 19、TypeScript、Vite** 构建前端，后端是按领域分层的 **Java 17、Spring Boot 3** 单体应用。Spring Boot 在同一个端口提供网页与 API。首次运行无需另配数据库。

[本地开发与打包](docs/development.md#setup)　·　[DDD 分层、曲库模型与 API](docs/development.md#architecture)　·　[测试与验证](docs/development.md#tests)

**内容来源**　B 站内容由[官方外链播放器](https://player.bilibili.com/)加载。拾音保存必要的曲目信息和视频引用，不提取、下载、代理或缓存 B 站音视频。B 站搜索适配器用于本机验证，尚未确认面向公众提供通用搜索的授权。搜索、播放和在线歌词的可用性受网络、地区、内容权限及第三方服务影响。

<p align="center"><a href="#start">回到快速开始 ↑</a></p>
