# 拾音 · Music Player

在「曲库」输入歌名，按回车。没找到本地曲目时自动显示 B 站视频卡片，也可以点「B 站搜索」查看其他版本。搜索、加入歌单和 Windows 联动播放都不需要加载浏览器扩展或登录 B 站。

## Windows 启动

需要 JDK 17 或 21、Node.js 20.19+ 或 22.12+、Microsoft Edge。双击 `start.cmd`，或在项目目录运行下面的命令。首次构建需要联网下载依赖。

```powershell
.\start.cmd
```

启动脚本会打包前后端，只在 [127.0.0.1:18765](http://127.0.0.1:18765/) 启动 Spring Boot，然后打开独立 Edge 播放窗口。如果已有播放器服务，脚本会复用它。其他程序占用端口时，脚本会报告冲突并结束。关闭独立窗口也会停止本次启动的服务，之前已经在运行的服务保持不变。

**浏览器和独立窗口分开存储歌单。** 从原浏览器的「本地歌单 → 导出歌单」保存 JSON，再在新窗口的「本地歌单 → 导入歌单」选择该文件。同名歌单按曲目合并，重复导入会去重。导出的数据包含已有 B 站曲目和歌单内的内置录音引用。音频文件及随音频导入的歌词保留在原浏览器的 IndexedDB。单独绑定的 B 站歌词和时间校准保留在该浏览器的本地存储中。

只需要网页版本时执行 `.\start.cmd -WebOnly`，然后打开 [http://127.0.0.1:18765/](http://127.0.0.1:18765/)，终端按 Ctrl+C 可停止。请固定使用这个地址，改用 localhost 会让浏览器切换存储空间。

## 页面与操作

- 左上角音符返回曲库。页面和标签使用同一个图标。标签显示当前曲名，播放时带 ▶。
- 首页精选优先展示最近听过的版本。左右切换不会切歌，点播放或加号才会执行对应操作。
- 搜索栏旁边的太阳或月亮可以切换外观。初次打开跟随系统，之后记住本地选择。系统偏好减少动态效果时会关闭动画。
- 按 Ctrl+K 聚焦搜索。打开播放模式或曲目菜单后，可用方向键、Home 和 End 选择，Enter 确认，Esc 关闭。

## 快速加歌

- **右键**。在播放器里的 B 站卡片、曲库列表或播放队列上右键，直接点目标歌单，或选「新建歌单并加入」。已加入的项目显示状态。
- **拖放**。把封面或标题拖到左侧歌单，看到「松开加入」就松手。第一次可拖到「我的歌单」标题或空白提示区，新建并加入。站内拖放直接传递选中的曲目，保留标题、UP 主、封面、时长与分 P。重复的 BV 号和分 P 在一个歌单中只收一次。
- **更多操作**。在卡片右下角点「…」也能打开同一菜单。搜索卡片不预选歌单。从搜索结果页粘贴视频链接或从剪贴板添加时，选择目标歌单并确认。
- **手动导入**。也可以在「B 站曲目」粘贴 BV 号、视频链接、分享文案或 b23.tv 短链。独立 B 站网页的菜单由浏览器管理，从那里可以拖动链接到本播放器的侧栏。

## 播放和进度

点歌后底栏随实际播放时间前进，无需先点击滑块。底栏右侧的模式菜单和「播放队列」中的模式菜单同步，刷新后保留选择。选择歌单中的一首或点击「播放歌单」会用这个歌单替换当前队列。

- **顺序播放** 播完队尾停止。
- **单曲循环** 本首结束后从头再播，仍可以手动切歌。
- **歌单循环** 按队列顺序播放，最后一首结束后回到第一首。
- **随机循环** 每轮播遍所有曲目后重新随机排序。多首时避免跨轮连播同一首，上一首按实际播放顺序返回。左侧交叉箭头可以快速开启或退出随机循环，歌单和队列原顺序保留。


| 入口 | 底栏操作 |
| --- | --- |
| `start.cmd` 打开的窗口 | 显示「底栏已同步」时，播放、暂停、音量、静音和进度都控制右侧同一个官方播放器。手动操作视频也会更新底栏。收到真实结束事件后按队列切歌。 |
| 本机普通网页 | 点歌后本机 Edge 在后台加载 B 站官方播放器，全程留在原标签页。显示「底栏已同步 · B 站后台播放」后可控制播放、暂停、进度和音量，支持自动切歌和循环。 |
| 仅在网页视频内播放 | 主动选择此模式后由页内官方播放器控制播放。「定位」使用官方 `t` 参数重载视频，无法实时同步或自动循环。可点「重新连接」恢复联动。 |
| 已绑定音源或本地录音 | 两种入口都使用浏览器原生音频，底栏支持双向控制和自动下一首。 |

B 站内容始终由 [B 站官方外链播放器](https://player.bilibili.com/) 直接加载。Java 后端查询搜索结果和元数据，在本机转发播放控制指令和状态，不提取、下载、代理或保存 B 站音视频。普通网页受[浏览器同源策略](https://developer.mozilla.org/zh-CN/docs/Web/Security/Defenses/Same-origin_policy)限制，不能直接读取另一个站点的播放时间。独立窗口用项目依赖 playwright-core 启动系统 Edge，只对本机应用直接嵌入的官方 player.html 传递媒体状态和有限控制指令。窗口使用独立目录 `%LOCALAPPDATA%\MusicPlayer\EdgeProfile`，不使用日常浏览器配置。该功能依赖播放器页面结构，官方改版可能影响联动。

普通网页通过同源的 `/api/playback/window` 连接本机服务，仅允许本机回环地址。每个服务同时支持一个标签页使用后台播放。只有有效的选曲请求才会启动 `frontend/desktop/compact-player.mjs`。它用临时配置运行无界面的 Edge，保留声音输出，不读取日常浏览器资料。切换 B 站曲目时复用同一个后台进程，切换到本地音频、选择页内视频或关闭标签页时释放。可用启动参数 `--music.player.window.enabled=false` 禁用后台播放。

B 站搜索适配器使用现有网页查询能力，供本机验证，未确认面向公众提供任意视频搜索的正式授权。排序和登录状态、地区或平台限制有关。接口异常时可重试、使用链接或在 B 站网页查找。受限内容能否播放由官方播放器决定。

## 开发与打包

页面、媒体、REST 和播放通信共用一个 Spring Boot 服务。端口由 `music-player-app/src/main/resources/application.properties` 的 `server.port` 定义。启动脚本从同一个文件读取。切换代码版本时先停止旧进程。

可在 IDE 导入根 `pom.xml`，从 `music-player-app` 运行 `local.music.MusicPlayerApplication`。将工作目录设为项目根目录，确保 `node.exe` 在 PATH 中。希望修改前端后刷新即可预览时，给这个应用添加程序参数 `--spring.web.resources.static-locations=file:./frontend/dist/,classpath:/static/`。先在根目录运行下列命令，等第一次构建完成再启动应用。`dev` 只监听文件并重建静态资源，不开启额外的 HTTP 服务。

```powershell
npm.cmd --prefix frontend ci
npm.cmd --prefix frontend run dev
```

手动打包时先构建前端，然后在根目录运行 Maven reactor。生成的可运行 JAR 位于 `music-player-app/target/music-player-app.jar`。

```powershell
npm.cmd --prefix frontend run build
.\mvnw.cmd -s .mvn/settings.xml -pl music-player-app -am package
& "$env:JAVA_HOME\bin\java.exe" -jar .\music-player-app\target\music-player-app.jar
```

## 真实流程验证

启动本机服务后，在项目根目录运行下列命令。测试以隔离的 Edge 配置运行，依赖真实的 B 站网络访问。报告、截图和本次生成的测试歌单输出到指定目录。

```powershell
.\mvnw.cmd -s .mvn/settings.xml -pl music-player-app -am test
node frontend/tests/layout.mjs 18765 target/layout
node frontend/tests/live-player.mjs 18765 target/live-player
node frontend/tests/lyrics-file.mjs web target/lyrics-file
node frontend/tests/lyrics-file.mjs desktop target/lyrics-file
node frontend/tests/lyrics.mjs target/lyrics web
node frontend/tests/lyrics.mjs target/lyrics desktop
```

验证覆盖搜索「明天你好」、右键新建和加入、拖放封面和标题、更多操作菜单、重复去重、刷新、迁移后播放、播放和暂停时拖动《青花瓷》、官方控件反向同步、音量、自动切到《小星星》以及网页初次点歌、暂停、定位、单曲重播、歌单跨尾、随机两轮、顺序停止和刷新恢复。使用《想你的夜》和《就是爱你》验证同一个后台播放器连续自动切歌。搜索「天天 陶喆」时，验证右键能加入指定歌单、刷新后内容保留、卡片不出现预选歌单按钮，播放时当前标签页不弹出新页面。以实际视频时间、音频解码计数、媒体事件、DOM 和保存的歌单交叉核对。

## DDD 模块

| 模块 | 职责 |
| --- | --- |
| `music-player-types` | 各层共用的曲库请求和 B 站不可用异常 |
| `music-player-api` | 搜歌、视频导入、B 站搜索结果和视频解析的 HTTP 类型 |
| `music-player-domain` | 歌曲、录音、歌词、视频引用、B 站搜索和元数据端口，以及曲库和播放端口 |
| `music-player-case` | 按歌名、别名和歌手搜索，组装播放信息、搜索结果和元数据 |
| `music-player-infrastructure` | JSON 曲库仓储、B 站 WBI 签名、搜索、视频信息和 Edge 后台播放适配 |
| `music-player-trigger` | `GET /api/songs`、`POST /api/tracks/resolve`、`GET /api/bilibili/search` 和 HTTP 错误映射 |
| `music-player-app` | Spring Boot 入口、依赖装配、本机播放通信、应用资源和回归测试 |

曲库在 `music-player-app/src/main/resources/catalog/songs.json`。曲库存视频标识、分 P 和关联类型，应用用例通过播放端口生成预览地址。`RECORDING` 表示视频对应这条录音，`SAME_SONG` 表示同一首歌的另一个版本。

## 音源与歌词

播放 B 站曲目时，点「歌词」可核对歌名和歌手、对调两项或直接导入 UTF-8 格式的 LRC。只有点击「查找歌词」后，浏览器才会向 LRCLIB 查询歌名、歌手和可用的时长。确认版本后点击「使用此版歌词」，歌词只绑定当前 BV 号和分 P。支持点击跳转、提前或延后半秒、重置及解除绑定。实时滚动依赖底栏与播放器联动。翻唱或现场版可能匹配不到，或需要另行校准。

在线验证用《花海》核对真实搜索结果、匹配行数、逐行跳转和刷新后绑定。文件验证用 `frontend/tests/mary.lrc` 和对应视频核对时间，确认切歌不会串词。依赖外部曲目仍可用及网络畅通。

《玛丽有只小羊羔》和《小星星》的 MP3 是本项目按公版曲调新编的器乐伴奏，英文歌词按伴奏开始对应乐句的时间对齐。两段关联的 B 站视频是同曲的其他演出或制作版本。这两首录音默认播放应用随附的 MP3。[传统童谣资料](https://teach.peabody.kids/preschool/top-ten/public-domain-song-collections) · [B 站外链播放器文档](https://player.bilibili.com/)

增加独立音频时，可导入自己有权使用的音源和同一录音版本的歌词，或按已有曲库结构录入已获授权的音源。可以在 B 站曲目的「正在播放」面板选择「绑定本地音源」。面向公众提供新的录音或歌词前，需要核实权利范围。[著作权法](https://www.ncac.gov.cn/xxfb/flfg/flfg_532/202103/t20210309_50530.html)
