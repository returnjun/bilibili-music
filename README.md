<p align="center">
  <img src="frontend/public/mark.svg" width="76" height="76" alt="拾音">
</p>

<h1 align="center">拾音 · Music Player</h1>

<p align="center">
  <strong>把 B 站现场、翻唱和本地音乐放进同一张歌单。</strong>
</p>

<p align="center">
  <a href="#start">快速开始</a> ·
  <a href="#search">搜歌</a> ·
  <a href="#playback">播放队列</a> ·
  <a href="#lyrics">歌词</a> ·
  <a href="docs/development.md">开发指南</a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/library-dark.png">
    <img src="docs/screenshots/library-light.png" width="100%" alt="拾音曲库正在播放《小星星》，左侧是本地歌单，右侧是黑胶唱片和下一首，底栏显示实际播放进度">
  </picture>
</p>

<p align="center">
  <sub>查看原图　<a href="docs/screenshots/library-light.png">浅色曲库</a>　·　<a href="docs/screenshots/library-dark.png">深色曲库</a>　·　<a href="docs/screenshots/bilibili.png">B 站播放联动</a></sub>
</p>

<a name="start"></a>
## 快速开始

拾音在 Windows 本机运行。无需注册、安装浏览器扩展或登录 B 站，就能搜索和播放公开可用的内容。

请先安装 **JDK 17 或 21**、**Node.js**（20.x 至少为 20.19，或使用 22.12 及以上版本）和 **Microsoft Edge**。下载并解压项目，在根目录双击 **`start.cmd`**，也可以在 PowerShell 中运行以下命令。

```powershell
.\start.cmd
```

首次启动需要联网安装依赖。完成后会自动打开独立播放窗口。想先试一下进度条和歌词，可以直接播放曲库里的《小星星》。

<details>
<summary><strong>想在日常浏览器里使用？</strong></summary>

在项目根目录运行 `.\start.cmd -WebOnly`，然后打开 [http://127.0.0.1:18765/](http://127.0.0.1:18765/)。本机 Edge 在后台加载 B 站官方播放器，听歌时留在原标签页即可。后台播放同时支持一个标签页。

若服务由这个终端启动，可按 <kbd>Ctrl</kbd> + <kbd>C</kbd> 停止。已有服务会被复用。独立窗口和日常浏览器各自保存歌单，可通过「本地歌单」里的导出和导入功能迁移。

</details>

<a name="search"></a>
## 搜歌与收藏

按 <kbd>Ctrl</kbd> + <kbd>K</kbd>，输入 `稻香 周杰伦`，点 **B 站搜索**。点击封面试听，找到喜欢的版本后，右键选择目标歌单。第一次可以选 **新建歌单并加入**，比如建一张「晚风电台」。

![在拾音里搜索《稻香》，右键菜单列出可加入的歌单、插播下一首和加入队列](docs/screenshots/search.png)

| 手里有什么 | 怎么加入 |
| --- | --- |
| 搜索结果里的封面或标题 | 直接拖到左侧歌单。也可点卡片上的「…」打开曲目菜单 |
| BV 号、视频链接或分享文案 | 在「B 站曲目」中粘贴，支持分 P 和 `b23.tv` 短链 |
| 电脑里的音频文件 | 点右上角「导入音频」，可一并导入对应的 LRC 歌词 |
| 已收藏视频的本地录音 | 打开「正在播放」，点「绑定本地音源」 |

在「我的曲库」中搜索时，按回车会先查已收录的曲目，找不到时自动显示 B 站结果。同一歌单中，相同 BV 号和分 P 只收一次。原唱、现场和翻唱可以分别收藏。

**删除导入的歌曲**　右键曲目或点「…」，选「从曲库删除」并确认。播放器会从所有歌单、队列和最近播放中移除这个版本，清除对应歌词和浏览器里的音频副本。正在播放这首歌时会停止播放。电脑原文件、B 站原视频和其他分 P 都会保留。只想移出某个歌单，点歌单内该行的「×」即可。

<a name="playback"></a>
## 播放队列

点 **播放歌单**，或从歌单里任选一首开始。想先安排好顺序，可以点 **载入队列**，再用右侧箭头调整。临时想听另一首，右键选 **插播下一首**，原歌单顺序会保留。

![深色主题下的晚风电台歌单，右侧是六首待播曲目，底栏已展开播放模式菜单](docs/screenshots/playlist.png)

底栏与队列共用四种播放模式，刷新后会记住选择。

| 顺序播放 | 歌单循环 | 单曲循环 | 随机循环 |
| --- | --- | --- | --- |
| 到队尾停止 | 播完回到第一首 | 重播当前曲目 | 每轮播遍队列再洗牌 |

随机循环时，点「上一首」会回到刚听过的那首。

<details>
<summary><strong>B 站的播放进度如何同步？</strong></summary>

看到「底栏已同步」后，播放、暂停、音量和拖动进度都会控制实际播放。独立窗口里也可以直接操作右侧官方播放器，底栏会跟着更新。

![《青花瓷》在右侧 B 站官方播放器中播放，底栏与视频进度联动](docs/screenshots/bilibili.png)

若选择「仅在网页视频内播放」，底栏只能从指定时间重新加载视频，实时滚动和自动切歌会暂停。点「重新连接」可尝试恢复联动。

</details>

<a name="lyrics"></a>
## 同步歌词

播放 B 站曲目时，拾音先读取已保存的歌词。首次播放会在后台向 [LRCLIB](https://lrclib.net/docs) 查询。歌名、歌手一致，时长相差不超过 2 秒且时间戳可用时，拾音会自动绑定歌词。遇到现场版、翻唱或片段时，先列出候选供你选择。

<p align="center">
  <a href="docs/screenshots/now-playing.png"><img src="docs/screenshots/now-playing.png" width="31%" alt="窄窗口下的黑胶唱片与下一首"></a>
  <a href="docs/screenshots/lyrics.png"><img src="docs/screenshots/lyrics.png" width="31%" alt="《小星星》逐行高亮的同步歌词和可点击的时间戳"></a>
  <a href="docs/screenshots/queue.png"><img src="docs/screenshots/queue.png" width="31%" alt="窄窗口下的播放队列、排序和歌单循环"></a>
</p>

<p align="center"><sub>窄窗口实拍　·　正在播放　 /　逐行歌词　 /　待播队列</sub></p>

- **跳到某一句**　点歌词即可定位。若歌词总是慢半拍，可点「提前 0.5 秒」逐步校准。
- **换一个版本**　点「重新选择」或导入 UTF-8 编码的 LRC。新版本确认前，原歌词会保留。
- **保留你的选择**　歌词与偏移按 BV 号和分 P 保存。主动解除绑定后，这个分 P 需要重新手动选择歌词。

<details>
<summary><strong>查看《青花瓷》的自动匹配与校准面板</strong></summary>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/match-dark.png">
  <img src="docs/screenshots/match-light.png" width="285" alt="《青花瓷》已自动匹配歌词，可重新选择、解除绑定或校准时间">
</picture>

自动查询默认开启。浏览器会将识别出的歌名、歌手和可用时长发送给 LRCLIB，不会上传音视频或本地歌词文件。在任意 B 站曲目的「歌词」面板取消勾选「自动匹配」，即可关闭后续的自动查询。

</details>

## 数据与使用范围

**换浏览器前先导出歌单。** 歌单、队列和最近播放都保存在当前浏览器里。在「本地歌单」中导出 JSON，换到新环境后导入，同名歌单会合并去重。备份包含 B 站曲目和歌单中的内置录音引用。本地音频、歌词和时间校准保留在原浏览器。请固定使用 `127.0.0.1`，改用 `localhost` 会切换浏览器存储空间。

**B 站内容由[官方外链播放器](https://player.bilibili.com/)加载。** 拾音只保留曲目信息和视频引用，不提取、下载、代理或保存 B 站音视频。搜索适配器用于本机验证，尚未确认面向公众提供通用视频搜索的授权。搜索结果和可播放范围受网络、地区、内容权限和平台变化影响。

---

**参与开发**　React 19 · TypeScript · Spring Boot 3 · Java 17

[本地开发与打包](docs/development.md#setup) · [DDD 模块与接口](docs/development.md#architecture) · [浏览器实测](docs/development.md#tests)
