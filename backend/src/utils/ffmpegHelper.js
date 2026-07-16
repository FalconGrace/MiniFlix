/**
 * ffmpegHelper.js
 * 封装 FFmpeg 命令行调用：转码 + 切片，生成各清晰度的 .m3u8，
 * 并生成一个指向它们的 master.m3u8。
 */

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

// 定义要产出的清晰度档位
const RENDITIONS = [
  { name: '720p', height: 720, videoBitrate: '2800k', audioBitrate: '128k', bandwidth: 2928000 },
  { name: '480p', height: 480, videoBitrate: '1400k', audioBitrate: '96k', bandwidth: 1496000 },
];

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    const proc = spawn(cmd, args);
    let stderr = '';
    proc.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    proc.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${cmd} exited with code ${code}\n${stderr.slice(-2000)}`));
    });
    proc.on('error', reject);
  });
}

/**
 * 对单个清晰度执行：转码 + HLS 切片
 */
async function transcodeRendition(inputPath, outputDir, rendition) {
  const segmentsDir = path.join(outputDir, 'segments', rendition.name);
  fs.mkdirSync(segmentsDir, { recursive: true });

  const playlistPath = path.join(outputDir, `${rendition.name}.m3u8`);
  const segmentPattern = path.join(segmentsDir, '%d.ts');

  const args = [
    '-y',
    '-i', inputPath,
    '-vf', `scale=-2:${rendition.height}`,
    '-c:v', 'libx264',
    '-pix_fmt', 'yuv420p',
    '-profile:v', 'main',
    '-preset', 'veryfast',
    '-b:v', rendition.videoBitrate,
    '-maxrate', rendition.videoBitrate,
    '-bufsize', `${parseInt(rendition.videoBitrate) * 2}k`,
    '-c:a', 'aac',
    '-b:a', rendition.audioBitrate,
    '-ac', '2',
    '-hls_time', '6',
    '-hls_playlist_type', 'vod',
    '-hls_segment_filename', segmentPattern,
    playlistPath,
  ];

  await run('ffmpeg', args);

  // hls_segment_filename 写进 m3u8 的是绝对/相对路径，这里改成相对 outputDir 的相对路径，
  // 方便前端用 /static/videos/{taskId}/720p.m3u8 直接访问同目录下的切片
  rewriteSegmentPaths(playlistPath, `segments/${rendition.name}`);
}

/**
 * ffmpeg 写入 m3u8 时，segment 行会是我们传入的完整 segmentPattern 路径。
 * 这里把它归一化成相对路径 segments/{rendition}/N.ts，避免绝对路径泄露服务器目录结构。
 */
function rewriteSegmentPaths(playlistPath, relDir) {
  const content = fs.readFileSync(playlistPath, 'utf-8');
  const rewritten = content
    .split('\n')
    .map((line) => {
      if (line.endsWith('.ts')) {
        const base = path.basename(line);
        return `${relDir}/${base}`;
      }
      return line;
    })
    .join('\n');
  fs.writeFileSync(playlistPath, rewritten, 'utf-8');
}

/**
 * 生成 master.m3u8，指向各个清晰度的 m3u8
 */
function writeMasterPlaylist(outputDir) {
  const lines = ['#EXTM3U', '#EXT-X-VERSION:3'];
  for (const r of RENDITIONS) {
    lines.push(`#EXT-X-STREAM-INF:BANDWIDTH=${r.bandwidth},RESOLUTION=${resolutionFor(r.height)}`);
    lines.push(`${r.name}.m3u8`);
  }
  fs.writeFileSync(path.join(outputDir, 'master.m3u8'), lines.join('\n') + '\n', 'utf-8');
}

function resolutionFor(height) {
  // 常见 16:9 分辨率映射
  const map = { 720: '1280x720', 480: '854x480' };
  return map[height] || `?x${height}`;
}

/**
 * 主入口：对一个原始视频执行完整的多清晰度转码 + 切片
 * @param {string} inputPath 原始视频路径
 * @param {string} outputDir 产物输出目录，例如 static/videos/{taskId}
 * @param {(percent:number)=>void} onProgress 可选进度回调（简单地按清晰度粒度上报）
 */
async function transcodeToHls(inputPath, outputDir, onProgress) {
  fs.mkdirSync(outputDir, { recursive: true });

  for (let i = 0; i < RENDITIONS.length; i += 1) {
    await transcodeRendition(inputPath, outputDir, RENDITIONS[i]);
    if (onProgress) onProgress(Math.round(((i + 1) / RENDITIONS.length) * 100));
  }

  writeMasterPlaylist(outputDir);
}

module.exports = { transcodeToHls, RENDITIONS };
