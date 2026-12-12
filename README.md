# Music Player

输入歌名或歌手，可以在播放器内打开 B 站原始搜索页，也可以选择「本地曲库」查看已收录的录音版本。本地音源支持拖动进度、同步歌词、自动下一首和本地歌单。歌曲详情里的「查看视频」按需打开 B 站官方播放器。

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

1. 保持默认的「B 站原始搜索」，输入「就是爱你」并搜索。播放器内显示的是 B 站的实际搜索页，可以用该页面的排序和筛选。也可以使用「打开 B 站原页」在浏览器标签页中查看。
2. 从结果中打开所需视频，复制完整视频链接或 BV 号，粘贴到播放器的导入框。返回后可通过「B 站视频」找到已导入的条目。
3. 切到「本地曲库」搜索「青铜」可看到原唱与翻唱。搜索「青铜 刘欢」可缩小到刘欢的版本。搜索「小星星」或「Twinkle」，可播放音频并查看随进度高亮的歌词。
4. 把《玛丽有只小羊羔》和《小星星》加入播放队列，播放第一首。第一首自然结束后，下一条录音开始播放。
5. 建立本地歌单，保存录音并刷新页面。歌单保存在当前浏览器。
6. 打开队列下方的「打开本地音频与歌词」，在浏览器中选取有权使用的音频和可选的 `.lrc`。导入的文件保留在设备上，刷新后需重新选取。

B 站原始搜索由浏览器直接加载 B 站页面。播放器通过用户粘贴的链接或 BV 号导入视频。遇到嵌入加载异常时，原页入口始终可用。 [B 站搜索](https://search.bilibili.com/)

`.\mvnw.cmd -s .mvn/settings.xml -pl music-player-app -am test` 会启动真实的 Spring Boot HTTP 服务，覆盖歌曲检索、BV 解析、视频关联和本地 MP3 分段读取。站外视频需连接 B 站，曲库内两条器乐录音随应用提供。

本机通过了 27 项真实 HTTP 回归。浏览器验证路径覆盖「青铜 刘欢」检索、官方视频播放、两条实际 MP3 的歌词高亮和自动切歌，以及歌单恢复与本机 MP3、LRC 导入。

## DDD 模块

| 模块 | 职责 |
| --- | --- |
| `music-player-types` | 各层共用的曲库请求异常 |
| `music-player-api` | 搜歌和视频导入的 HTTP 请求、响应类型 |
| `music-player-domain` | 歌曲、录音、歌词、视频引用，以及曲库和播放端口 |
| `music-player-case` | 按歌名、别名和歌手搜索，组装播放信息和 API 响应 |
| `music-player-infrastructure` | JSON 曲库仓储和 B 站官方播放地址适配 |
| `music-player-trigger` | `GET /api/songs`、`POST /api/tracks/resolve` 和 HTTP 错误映射 |
| `music-player-app` | Spring Boot 入口、依赖装配、应用资源和回归测试 |

曲库在 `music-player-app/src/main/resources/catalog/songs.json`。曲库存视频标识、分 P 和关联类型，应用用例通过播放端口生成预览地址。`RECORDING` 表示视频对应这条录音，`SAME_SONG` 表示同一首歌的另一个版本。

## 音源与歌词

《玛丽有只小羊羔》和《小星星》的 MP3 是本项目按公版曲调新编的器乐伴奏，英文歌词按伴奏开始对应乐句的时间对齐。两段关联的 B 站视频是同曲的其他演出或制作版本。B 站内容通过官方 iframe 直接从 B 站加载。主播放器使用应用随附的 MP3。 [传统童谣资料](https://teach.peabody.kids/preschool/top-ten/public-domain-song-collections) · [B 站外链播放器文档](https://player.bilibili.com/)

增加可听录音时，在曲库里添加已获授权的音源和同一录音版本的歌词。只有视频的曲目可以搜索并查看视频，播放按钮仅对有独立音源的版本可用。面向公众提供新的录音或歌词前，需要核实权利范围。 [著作权法](https://www.ncac.gov.cn/xxfb/flfg/flfg_532/202103/t20210309_50530.html)
