[← 返回拾音首页](../README.md)

# 开发指南

拾音只有一个对外提供页面的本机服务。Spring Boot 负责静态页面、曲库、搜索接口和播放通信。React 负责歌单、队列、历史和歌词状态。默认地址为 [127.0.0.1:18765](http://127.0.0.1:18765/)，启动脚本与后端共用 [application.properties](../music-player-app/src/main/resources/application.properties) 中的 `server.port`。

<a name="setup"></a>

## 在本地开发

使用 Windows、JDK 17 或 21、Node.js 20.19+（20.x）或 22.12 及以上版本，以及 Microsoft Edge。以下命令都在项目根目录的 PowerShell 中运行。

### 修改前端

```powershell
npm.cmd --prefix frontend ci
npm.cmd --prefix frontend run dev
```

等待首次构建完成，再在 IDE 中导入根 [pom.xml](../pom.xml)，从 `music-player-app` 模块运行 [MusicPlayerApplication](../music-player-app/src/main/java/local/music/MusicPlayerApplication.java)。工作目录设为项目根目录，确保 `node.exe` 在 PATH 中。将下面一行填入**程序参数**。

```text
--spring.web.resources.static-locations=file:./frontend/dist/,classpath:/static/
```

`dev` 使用 Vite 监听文件变化，重新生成 `frontend/dist`。刷新 18765 的页面就能看到新内容，无需再开一个前端端口。

### 手动打包

在全新工作区先执行一次 `npm.cmd --prefix frontend ci`。构建前端后，由 Maven Wrapper 把静态页面和后端一起打包。

```powershell
npm.cmd --prefix frontend run build
.\mvnw.cmd -s .mvn/settings.xml -pl music-player-app -am package
java -jar .\music-player-app\target\music-player-app.jar
```

运行 JAR 时需要能在 PATH 中找到 Java。B 站后台联动还需要项目中的 `frontend/desktop`、前端依赖、Node.js 和 Edge。只想使用页内官方播放器时，可在 JAR 启动命令末尾追加 `--music.player.window.enabled=false`。

> 切换版本前先停止旧服务。[start.ps1](../start.ps1) 发现同一地址已有拾音时会直接复用，跳过重新构建。若其他程序占用端口，启动器会提示冲突并退出。

<a name="architecture"></a>

## 代码结构

| 模块 | 负责的内容 |
| --- | --- |
| [frontend](../frontend/) | React 19、TypeScript、Vite。页面、搜索卡片、队列、浏览器存储和桌面联动 |
| [music-player-trigger](../music-player-trigger/) | 接收 REST 请求并映射 HTTP 错误 |
| [music-player-api](../music-player-api/) | 定义曲库搜索、B 站搜索和视频解析的请求与响应 |
| [music-player-case](../music-player-case/) | 编排曲库检索、视频解析、播放信息和元数据查询 |
| [music-player-domain](../music-player-domain/) | 歌曲、录音、歌词、视频引用，以及曲库、搜索和播放接口 |
| [music-player-infrastructure](../music-player-infrastructure/) | 实现 JSON 曲库读取、B 站查询与本机 Edge 播放控制 |
| [music-player-types](../music-player-types/) | 共用的查询类型与异常 |
| [music-player-app](../music-player-app/) | Spring Boot 入口、依赖装配、本机播放通信、静态资源和测试 |

### 歌曲、录音和视频

[内置曲库](../music-player-app/src/main/resources/catalog/songs.json) 以歌曲组织多条录音。一首歌可以同时收录原唱、现场和翻唱。视频引用保存 BV 号、分 P 及关联类型，播放时生成官方播放器地址。

- `RECORDING` 表示该视频对应这条录音。
- `SAME_SONG` 表示同一作品的其他版本，不能直接复用另一条录音的时间轴。

《玛丽有只小羊羔》和《小星星》使用按[公版曲调](https://teach.peabody.kids/preschool/top-ten/public-domain-song-collections)新编的器乐伴奏，英文歌词按乐句对齐。两首歌关联的 B 站视频是其他演出或制作版本。添加新录音和歌词时，使用自己有权使用的内容。

### 本机接口

| 请求 | 用途 |
| --- | --- |
| `GET /api/songs?q=青花瓷` | 搜索内置曲库。省略 `q` 可取全部内置歌曲 |
| `GET /api/bilibili/search?q=稻香&page=1` | 获取 B 站视频搜索结果 |
| `POST /api/tracks/resolve` | 用 JSON 请求体解析 BV 号或分享链接，例如 `{"input":"BV1Exv8ecEuq","lookupTitle":true}` |
| `WS /api/playback/window` | 在普通网页和本机后台播放器之间传递选曲、控制指令和播放状态 |

### 三种播放路径

| 入口 | 工作方式 |
| --- | --- |
| 独立窗口 | [player-window.mjs](../frontend/desktop/player-window.mjs) 通过 Playwright 启动系统 Edge，让底栏与窗口内嵌的官方播放器双向联动。独立配置保存在 `%LOCALAPPDATA%\MusicPlayer\EdgeProfile` |
| 普通网页 | 网页连接本机 WebSocket。选中 B 站曲目后，服务才通过 [compact-player.mjs](../frontend/desktop/compact-player.mjs) 启动使用临时配置的后台 Edge。切歌复用进程，切到本地音频、选择页内播放或关闭标签页后释放。每个服务同时支持一个标签页使用后台播放 |
| 仅在网页视频内播放 | 官方播放器在页面内运行。由于[浏览器同源策略](https://developer.mozilla.org/zh-CN/docs/Web/Security/Defenses/Same-origin_policy)，底栏只能借助官方 `t` 参数重新定位，无法获取实时进度和结束事件 |

联动通过真实的媒体状态更新进度和歌词。只有收到结束事件才会自动切歌。相关实现见 [useOfficialPlayer.ts](../frontend/src/useOfficialPlayer.ts)、[playbackOrder.ts](../frontend/src/playbackOrder.ts) 和 [歌词匹配](../frontend/src/lyricsProvider.ts)。B 站页面结构变化可能影响联动。

<a name="tests"></a>

## 验证

### 后端

```powershell
.\mvnw.cmd -s .mvn/settings.xml -pl music-player-app -am test
```

### 浏览器实测

先在一个终端运行 `.\start.cmd -WebOnly`。看到 18765 已启动后，在第二个终端中依次运行下面的命令。测试用独立的 Edge 配置访问本机服务，结果和截图写入被 Git 忽略的 `target/`。运行时请让其他标签页暂停使用后台播放器。

```powershell
node frontend/tests/layout.mjs 18765 target/layout
node frontend/tests/delete-import.mjs web target/delete-import
node frontend/tests/delete-import.mjs desktop target/delete-import
node frontend/tests/live-player.mjs 18765 target/live-player all
node frontend/tests/lyrics-file.mjs web target/lyrics-file
node frontend/tests/lyrics-file.mjs desktop target/lyrics-file
node frontend/tests/lyrics.mjs target/lyrics web
node frontend/tests/lyrics.mjs target/lyrics desktop
node frontend/tests/lyrics-versions.mjs target/lyrics-versions
```

| 测试 | 重点检查 |
| --- | --- |
| [页面布局](../frontend/tests/layout.mjs) | 真实搜索、主题、键盘、窄窗口、菜单定位、长列表和固定底栏 |
| [删除导入曲目](../frontend/tests/delete-import.mjs) | 验证取消、跨歌单移除、停止当前播放、保留其他分 P 和原文件，并检查刷新、重新导入和歌单导出 |
| [播放与歌单](../frontend/tests/live-player.mjs) | 右键、拖放、去重、刷新与歌单迁移。核对官方媒体时间、底栏、音量、结束事件、四种播放模式和后台播放 |
| [本地 LRC](../frontend/tests/lyrics-file.mjs) | 用 [mary.lrc](../frontend/tests/mary.lrc) 验证逐行滚动、跳转、偏移保存和版本隔离 |
| [自动歌词](../frontend/tests/lyrics.mjs) | 搜索《花海》，在歌词面板关闭时匹配。核对首行、自然滚动、跳转、刷新和手动改选 |
| [版本选择](../frontend/tests/lyrics-versions.mjs) | 对比《青花瓷》MV 与春晚片段，检查特殊标题、快速切歌和关闭自动匹配 |

在线场景依赖 B 站和 LRCLIB。若测试失败，先检查对应目录的报告和截图，区分搜索结果变化、视频不可播放、歌词库无结果和播放器控制异常。
