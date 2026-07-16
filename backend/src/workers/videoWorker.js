/**
 * videoWorker.js
 * 对应原方案里的"独立 Worker 进程监听 Redis 队列"。
 * 这里因为去掉了 Redis，改为在同一个 Node 进程内，
 * 向 queueService 注册一个处理函数（onProcess）。
 * 队列内部通过 Promise 异步调度，不会阻塞 Express 的请求处理。
 */

const fs = require('fs');
const path = require('path');
const queueService = require('../services/queueService');
const { transcodeToHls } = require('../utils/ffmpegHelper');

const STATIC_DIR = path.resolve(__dirname, '../../', process.env.STATIC_DIR || 'static');
const VIDEOS_SUBDIR = process.env.VIDEOS_SUBDIR || 'videos';

function registerWorker() {
  queueService.onProcess(async (job) => {
    const { taskId, videoPath } = job;
    const outputDir = path.join(STATIC_DIR, VIDEOS_SUBDIR, taskId);

    console.log(`[worker] 开始处理任务 ${taskId}: ${videoPath}`);

    try {
      await transcodeToHls(videoPath, outputDir, (percent) => {
        queueService.updateProgress(taskId, percent);
        console.log(`[worker] 任务 ${taskId} 进度 ${percent}%`);
      });

      console.log(`[worker] 任务 ${taskId} 完成，产物目录：${outputDir}`);

      // 清理临时原始文件，节省磁盘
      fs.unlink(videoPath, (err) => {
        if (err) console.warn(`[worker] 清理临时文件失败: ${err.message}`);
      });

      return { masterPlaylist: `/static/${VIDEOS_SUBDIR}/${taskId}/master.m3u8` };
    } catch (err) {
      console.error(`[worker] 任务 ${taskId} 失败:`, err.message);
      throw err;
    }
  });

  console.log('[worker] 已注册，等待任务...');
}

module.exports = { registerWorker };
