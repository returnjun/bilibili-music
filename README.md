# Music Player

按歌名和歌手搜索已收录或导入的曲目。曲库没有命中时，同一次搜索会显示 B 站原始结果。在桌面浏览器中可从独立的 B 站选歌窗口拖入封面或标题，预先选好歌单后会直接加入。录音、本地文件和 B 站曲目共用播放队列和歌单。

B 站曲目通过页面内常驻的官方播放器播放，底栏可以手动切换队列。本地音源使用标准音频播放器，支持播放暂停、音量、进度、同步歌词和自动下一首。可以为 B 站曲目绑定自己有权使用的音频文件和可选歌词，保留同一个曲目及歌单条目。

## Windows 启动

需要 JDK 17 或 21，以及 Node.js 20.19+ 或 22.12+。在项目根目录执行下面的命令。脚本会检查运行环境、构建前端，并通过 Maven Wrapper 打包和启动应用。首次下载依赖需要联网。

```powershell
.\start.cmd
```

等终端显示 `Started MusicPlayerApplication` 后，打开 [本地音乐播放器](http://127.0.0.1:18765/)。在启动终端按 `Ctrl+C` 停止。若 `18765` 已占用，可先检查该地址是否已有播放器，或执行 `.\start.cmd -Port 18766` 后打开 [备用地址](http://127.0.0.1:18766/)。浏览器会按站点地址保存本地歌单，换端口时会使用另一份站点数据。

本机旧的 `mvn` 指向 Maven 3.6.1，其安装配置使用了旧的 HTTP 镜像。项目脚本固定使用 Maven 3.9.12 和 `.mvn/settings.xml`。后端与 Vite 统一默认使用 `18765`，解决了旧开发步骤默认访问已占用的 `8080` 的问题。

## 开发与打包

可在 IDE 导入根 `pom.xml`，从 `music-player-app` 运行 `local.music.MusicPlayerApplication`。开发前端时，在另一个终端运行以下命令，打开 [Vite 页面](http://localhost:5173/)。若后端使用自定义端口，在启动 Vite 的终端把 `MUSIC_PLAYER_PORT` 设为同一个端口。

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

## 验证路径

1. 在默认的「已收录与导入」里搜「青花瓷」，可看到已核实的 MV 修复版和春晚片段。用曲目旁的「加入歌单」直接选已有歌单，也可以右键曲目新建歌单并加入。
2. 打开「本地歌单」，点「播放歌单」。B 站曲目在常驻官方播放器里播放，底栏的「上一首」和「下一首」可以切换，播放暂停和进度由官方控件负责。 [B 站外链播放器文档](https://player.bilibili.com/)
3. 在某条 B 站曲目的更多操作中打开「本地音源」，选择有权使用的音频文件和可选 `.lrc` 并保存。同一首曲目之后会优先使用本地音源。可以更换或解除绑定。
4. 搜索「玛丽有只小羊羔」和「小星星」，把两首音频加入同一歌单。播放第一首并等待它自然结束，下一首会自动开始。支持在底栏调节音量和进度，同时查看歌词高亮。
5. 搜「猪猪侠」。在「添加到」选择曲库或歌单，再点「打开 B 站选歌窗口」。桌面宽屏下，此窗口会尝试打开在结果区域上方，右侧添加区仍可见。从新窗口拖入结果的封面或标题，看到「松开即可添加」再松开。浏览器把结果打开到标签页时，可以把标签页拖成单独的窗口，与播放器并排。新曲目会出现在「最近添加」，可以马上播放或加入别的歌单。
6. 已复制了 B 站分享文本、完整链接或 BV 号时，用「从剪贴板添加」即可。也可以手动输入链接，或在主搜索框直接提交它。 [浏览器剪贴板权限](https://developer.mozilla.org/en-US/docs/Web/API/Clipboard/readText)

歌单和曲目引用保存在当前浏览器。本地导入或绑定的音频和歌词保存在同一个浏览器的 IndexedDB，刷新后可继续使用。B 站视频从官方播放器加载，曲库只保存曲目引用及必要的标题信息。

Edge 和 Chrome 对同一标签页内跨站 iframe 的原生拖放有隔离限制。若希望留在当前页面拖放，可以在 Edge 或 Chrome 的扩展管理页开启开发人员模式，加载项目的 `browser-extension` 文件夹，刷新播放器后把封面或标题拖到 B 站结果区里的「拖到这里添加」。也可以点结果下方的「加入曲目」，或右键「加入歌单」。已经加载过扩展时，在扩展管理页重新加载它。 [Chromium 拖放规则](https://chromium.googlesource.com/chromium/src/+/refs/heads/main/content/browser/web_contents/web_contents_view_drag_security_info.cc#72)

`.\mvnw.cmd -s .mvn/settings.xml -pl music-player-app -am test` 会启动真实的 Spring Boot HTTP 服务，覆盖歌曲检索、已知 B 站版本、BV 解析和本地 MP3 分段读取。站外视频需连接 B 站，曲库内两条器乐录音随应用提供。

## DDD 模块

| 模块 | 职责 |
| --- | --- |
| `music-player-types` | 各层共用的曲库请求异常 |
| `music-player-api` | 搜歌和视频导入的 HTTP 请求、响应类型 |
| `music-player-domain` | 歌曲、录音、歌词、视频引用，以及曲库和播放端口 |
| `music-player-case` | 按歌名、别名和歌手搜索，组装播放信息和 API 响应 |
| `music-player-infrastructure` | JSON 曲库仓储、B 站官方播放地址和公开视频标题适配 |
| `music-player-trigger` | `GET /api/songs`、`POST /api/tracks/resolve` 和 HTTP 错误映射 |
| `music-player-app` | Spring Boot 入口、依赖装配、应用资源和回归测试 |

曲库在 `music-player-app/src/main/resources/catalog/songs.json`。曲库存视频标识、分 P 和关联类型，应用用例通过播放端口生成预览地址。`RECORDING` 表示视频对应这条录音，`SAME_SONG` 表示同一首歌的另一个版本。

## 音源与歌词

《玛丽有只小羊羔》和《小星星》的 MP3 是本项目按公版曲调新编的器乐伴奏，英文歌词按伴奏开始对应乐句的时间对齐。两段关联的 B 站视频是同曲的其他演出或制作版本。B 站内容通过官方 iframe 直接从 B 站加载。主播放器使用应用随附的 MP3。 [传统童谣资料](https://teach.peabody.kids/preschool/top-ten/public-domain-song-collections) · [B 站外链播放器文档](https://player.bilibili.com/)

增加独立音频时，可导入自己有权使用的音源和同一录音版本的歌词，或按已有曲库结构录入已获授权的音源。只有 B 站来源的曲目使用官方视频播放器。面向公众提供新的录音或歌词前，需要核实权利范围。 [著作权法](https://www.ncac.gov.cn/xxfb/flfg/flfg_532/202103/t20210309_50530.html)
