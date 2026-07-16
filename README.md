# MiniFlix（去 Docker / 去 Redis 版）

极简个人视频站：上传视频 → 后台转码切片（HLS）→ 客户端播放。

## 与原方案的区别

| 原方案 | 本版本 |
|---|---|
| Redis + Bull 任务队列 | 进程内**内存队列**（`backend/src/services/queueService.js`），基于 `EventEmitter` + Promise 调度，支持并发度限制 |
| 独立 Worker 进程 | Worker 逻辑（`backend/src/workers/videoWorker.js`）作为处理函数注册进同一个 Node 进程，异步执行，不阻塞上传接口 |
| docker-compose 一键启动 | 直接 `npm install && npm start` 本地跑，无需 Docker/Redis |

核心调用链、目录结构、FFmpeg 转码切片逻辑与原方案保持一致，只是把"任务队列"这一层从外部中间件换成了同进程内的轻量实现。API 形状（`addJob` / `onProcess` / `getStatus`）特意保持和 Bull 类似，以后要扩展成多机部署时，把这个文件换成真正的 Redis 实现即可，其他代码不用动。

**注意**：内存队列没有持久化，进程重启后未完成的任务和状态会丢失；同时目前只支持单机单进程运行（这对个人视频站完全够用）。

## 目录结构

```
miniflix/
├── backend/
│   ├── src/
│   │   ├── controllers/
│   │   │   ├── upload.js        # 接收上传（multer），入队任务
│   │   │   └── play.js          # 返回播放页 / 转码中等待页
│   │   ├── services/
│   │   │   └── queueService.js  # 内存任务队列（替代 Redis+Bull）
│   │   ├── workers/
│   │   │   └── videoWorker.js   # 注册队列处理函数，调用 FFmpeg
│   │   ├── utils/
│   │   │   └── ffmpegHelper.js  # 封装 FFmpeg：转码 + HLS 切片 + master.m3u8
│   │   └── app.js               # Express 入口
│   ├── temp/                    # 上传原始文件的临时存放
│   ├── static/videos/{taskId}/  # 转码产物：720p.m3u8 / 480p.m3u8 / master.m3u8 / segments/
│   ├── package.json
│   └── .env
└── frontend/
    └── public/
        ├── index.html            # 上传页
    └── src/
        └── uploader.js           # 拖拽上传 + 进度 + 轮询转码状态
```

（播放页由后端 `play.js` 直接返回内嵌 HLS.js 的 HTML，所以没有单独的 `frontend/src/player.js`，逻辑更少一层。）

## 快速开始

```bash
cd backend
npm install
npm start
```

启动后：

- 上传页：http://localhost:3000/index.html
- 上传接口：`POST /api/upload`（`multipart/form-data`，字段名 `video`）
- 状态查询：`GET /api/status/:taskId`
- 播放页：`GET /play?taskId=xxx`（转码未完成会自动展示进度并轮询，完成后自动跳转到播放器）

依赖环境：需要本机已安装 `ffmpeg`（`ffmpeg -version` 能跑通即可）。

## 调用链（与原方案一致）

1. 客户端上传 → `POST /api/upload` → 存入 `temp/` → 生成 `taskId` → 立即返回 `{ taskId }`
2. `upload.js` 把 `{ taskId, videoPath }` 塞进内存队列 `queueService.addJob(...)`
3. `queueService` 内部调度，调用 `videoWorker` 注册的处理函数（**异步**，不阻塞第 1 步的响应）
4. `videoWorker` 调用 `ffmpegHelper.transcodeToHls`：对 720p / 480p 分别转码 + 切片，产出 `.ts` 片段 + 各清晰度 `.m3u8`，再生成 `master.m3u8`
5. 客户端访问 `/play?taskId=xxx`：
   - 若转码未完成 → 展示进度条，轮询 `/api/status/:taskId`，完成后自动刷新
   - 若已完成 → 返回内嵌 HLS.js 播放器的页面，加载 `master.m3u8`，按网络状况自适应切换 720p/480p

## 可调参数

`backend/.env`：

```
PORT=3000
QUEUE_CONCURRENCY=1   # 同时处理几个转码任务，机器性能好可以调大
TEMP_DIR=temp
STATIC_DIR=static
VIDEOS_SUBDIR=videos
```

## 后续如果要加回 Redis / 多机部署

只需要把 `queueService.js` 换成基于 `bullmq` 的实现（对外方法名保持 `addJob` / `onProcess` / `getStatus` 不变），再把 `videoWorker.js` 拆成独立进程即可，`app.js`、`upload.js`、`play.js` 都不需要改动。
