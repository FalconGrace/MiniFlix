require('dotenv').config();

const path = require('path');
const express = require('express');
const cors = require('cors');

const { handleUpload, getStatus, uploadErrorHandler } = require('./controllers/upload');
const { playPage } = require('./controllers/play');
const { registerWorker } = require('./workers/videoWorker');

const app = express();
const PORT = process.env.PORT || 3000;
const STATIC_DIR = path.resolve(__dirname, '../', process.env.STATIC_DIR || 'static');

app.use(cors());

// 静态资源：转码产物（m3u8 / ts）直接通过 /static 访问
app.use('/static', express.static(STATIC_DIR));

// 前端页面（上传页）也一并托管，方便本地直接跑起来
app.use(express.static(path.resolve(__dirname, '../../frontend/public')));
app.use('/src', express.static(path.resolve(__dirname, '../../frontend/src')));

// ---- API 路由 ----
app.post('/api/upload', handleUpload, uploadErrorHandler);
app.get('/api/status/:taskId', getStatus);

// ---- 播放页面 ----
app.get('/play', playPage);

// 启动"Worker"：在同一进程内注册队列的处理函数
registerWorker();

app.listen(PORT, () => {
  console.log(`[app] MiniFlix backend 已启动: http://localhost:${PORT}`);
  console.log(`[app] 上传页: http://localhost:${PORT}/index.html`);
});
