# Bilibili Music 播放验证

Java / Spring Boot 3 与 React / TypeScript 的本地原型。输入 BV 号或完整 B 站视频链接，打开 B 站官方播放器，再使用播放器自己的播放和暂停按钮。网站管理队列、手动上一首与下一首、本地歌单和最近打开记录。

## 运行

需要 JDK 17 或 21、Maven 3.6.3 及以上、Node.js 20.19+ 或 22.12+。

```powershell
npm --prefix frontend ci
npm --prefix frontend run build
mvn clean package
java -jar target/music-player-0.1.0-SNAPSHOT.jar
```

打开 [本地播放台](http://127.0.0.1:8080/)。服务默认仅绑定本机地址。若默认端口已占用，可在启动命令末尾加 `--server.port=18765`，然后打开 [18765 端口的播放台](http://127.0.0.1:18765/)。队列、歌单和最近打开记录保存在当前浏览器，换浏览器或清理站点数据后需要重新导入。

## 验证路径

1. 用干净的浏览器会话打开播放台，输入 `https://www.bilibili.com/video/BV16t4y1d7XE/?p=2&t=5` 和 `BV1Ga41127eH`，分别加入队列。
2. 选择第一首并在 B 站播放器内点击播放。确认播放时间推进，点击暂停后时间停止。
3. 点击网站的「下一首」，在新视频的播放器内点击播放，再用「上一首」切回。开启队列循环后，末尾的「下一首」回到第一首。
4. 建立歌单，加入队列里的曲目并刷新。歌单与最近打开记录应继续显示。

`mvn test` 会启动真实的 Spring Boot HTTP 服务，验证 BV 号和分 P 链接、输入校验、官方 iframe URL 及错误响应。浏览器播放需要连接 B 站，播放器 HTML 返回 HTTP 200 本身不足以证明视频可以播放。

## 本机实测

- 使用 JDK 17、Maven 3.9.12 和 Spring Boot 3.4.13。15 项真实 HTTP 回归测试通过。带 `p=2&t=5` 的链接返回 HTTP 200，包含 `page=2`、`startSeconds=5` 和官方 iframe 地址。仿冒域名返回 HTTP 400。
- 全新 Chrome 会话没有 B 站登录 Cookie。《青铜》正片、P2 短片与《除夕》均在打包网站内点击后播放，播放时间推进且音频正常解码。P2 从第 5 秒开始，并可用官方控件暂停。单独跑到 P2 自然结束时，宿主页未收到来自 iframe 的消息。
- 网站的上一首、下一首和手动队列首尾循环通过浏览器验证。歌单加入两条视频后刷新仍在，可移除一条再载入队列，最近打开记录也随浏览器保存。

## 分层和范围

- `catalog.trigger` 负责 HTTP 请求和响应。`catalog.application.ResolveTrack` 执行解析用例，通过 `catalog.domain.MusicProvider` 获得官方播放配置。
- `catalog.infrastructure.bilibili` 校验视频链接与分 P、起播位置，并生成固定官方域名的 URL。元数据状态为 `UNAVAILABLE`，解析成功仅代表输入格式有效。
- 浏览器直接加载 B 站 iframe。播放状态和进度由 iframe 内的控件显示，最近打开记录记录的是用户选择过的曲目。原型支持完整视频链接和 BV 号，分 P 与起播秒数采用整数，关键词搜索通过 B 站网页进行。
- 自动下一首、动态歌词同步和站内关键词搜索需要受支持的官方能力。PostgreSQL 与 Flyway 留到后续产品化阶段。

面向公众开放前，需核实内容授权和运营条件。B 站开放文档提供站外嵌入的参数与示例。 [官方外链播放器文档](https://player.bilibili.com/) [B 站开放平台](https://open.bilibili.com/doc/) [B 站用户协议](https://www.bilibili.com/blackboard/activity-OwgwaE23Cm.html)
