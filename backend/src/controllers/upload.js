const path = require('path');
const fs = require('fs');
const multer = require('multer');
const { nanoid } = require('nanoid');
const queueService = require('../services/queueService');

const TEMP_DIR = path.resolve(__dirname, '../../', process.env.TEMP_DIR || 'temp');
fs.mkdirSync(TEMP_DIR, { recursive: true });

const ALLOWED_EXT = new Set(['.mp4', '.mov', '.mkv', '.avi', '.webm']);

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, TEMP_DIR),
  filename: (req, file, cb) => {
    const taskId = nanoid(10);
    req.taskId = taskId; // 传给后面的 handler
    const ext = path.extname(file.originalname) || '.mp4';
    cb(null, `${taskId}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 2 * 1024 * 1024 * 1024 }, // 2GB 上限，按需调整
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_EXT.has(ext)) {
      return cb(new Error(`不支持的文件类型: ${ext}`));
    }
    cb(null, true);
  },
});

// POST /api/upload  (multipart/form-data, 字段名 "video")
const handleUpload = [
  upload.single('video'),
  (req, res) => {
    if (!req.file) {
      return res.status(400).json({ error: '未接收到文件，字段名需为 "video"' });
    }

    const taskId = req.taskId;
    const videoPath = req.file.path;

    // 把任务丢进内存队列，立即返回，不等待转码完成
    queueService.addJob({ taskId, videoPath });

    res.json({ taskId });
  },
];

// GET /api/status/:taskId
function getStatus(req, res) {
  const { taskId } = req.params;
  const status = queueService.getStatus(taskId);
  if (!status) {
    return res.status(404).json({ error: '任务不存在' });
  }
  res.json({ taskId, ...status });
}

// multer 错误统一处理（比如超出文件大小限制、类型不支持）
function uploadErrorHandler(err, req, res, next) {
  if (err) {
    return res.status(400).json({ error: err.message });
  }
  next();
}

module.exports = { handleUpload, getStatus, uploadErrorHandler };
