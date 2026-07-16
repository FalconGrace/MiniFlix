/**
 * hls-downloader.js
 * 学习用途：手写实现 HLS 视频下载，不依赖 ffmpeg。
 * 原理：
 *   1. 下载 master.m3u8（如果是 master，选一个清晰度的子 m3u8）
 *   2. 解析子 m3u8，拿到所有 .ts 切片的 URL 列表
 *   3. 按顺序下载每个 .ts，直接二进制拼接（MPEG-TS 允许简单拼接）
 *   4. 合并成一个 .ts 文件（大多数播放器能直接播放；想要 .mp4 还是建议用 ffmpeg 转封装一下）
 *
 * 用法：node hls-downloader.js <m3u8地址> <输出文件名>
 * 例如：node hls-downloader.js http://localhost:3000/static/videos/xxx/720p.m3u8 output.ts
 */

const fs = require('fs');
const path = require('path');
const { URL } = require('url');

async function fetchText(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`下载失败 ${res.status}: ${url}`);
  return res.text();
}

async function fetchBuffer(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`下载失败 ${res.status}: ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

/**
 * 解析 m3u8 文本，判断是 master playlist（指向多个清晰度）
 * 还是 media playlist（指向具体的 .ts 切片）
 */
function parseM3u8(content, baseUrl) {
  const lines = content.split('\n').map((l) => l.trim()).filter(Boolean);
  const isMaster = lines.some((l) => l.startsWith('#EXT-X-STREAM-INF'));

  if (isMaster) {
    // master playlist：找出每个清晰度对应的子 m3u8 地址
    const variants = [];
    for (let i = 0; i < lines.length; i += 1) {
      if (lines[i].startsWith('#EXT-X-STREAM-INF')) {
        const infoLine = lines[i];
        const urlLine = lines[i + 1];
        variants.push({
          info: infoLine,
          url: resolveUrl(baseUrl, urlLine),
        });
      }
    }
    return { type: 'master', variants };
  }

  // media playlist：收集所有 .ts 切片地址（按出现顺序，顺序很重要）
  const segments = lines
    .filter((l) => !l.startsWith('#'))
    .map((l) => resolveUrl(baseUrl, l));

  return { type: 'media', segments };
}

function resolveUrl(baseUrl, relative) {
  return new URL(relative, baseUrl).toString();
}

async function downloadHls(m3u8Url, outputPath) {
  console.log(`[1/3] 下载并解析 m3u8: ${m3u8Url}`);
  const content = await fetchText(m3u8Url);
  const parsed = parseM3u8(content, m3u8Url);

  let segments;
  if (parsed.type === 'master') {
    // 简单起见，选第一个清晰度（通常是列表里第一个 STREAM-INF）
    console.log(`检测到 master playlist，共 ${parsed.variants.length} 个清晰度，选用第一个`);
    const subContent = await fetchText(parsed.variants[0].url);
    const subParsed = parseM3u8(subContent, parsed.variants[0].url);
    segments = subParsed.segments;
  } else {
    segments = parsed.segments;
  }

  console.log(`[2/3] 共 ${segments.length} 个切片，开始按顺序下载...`);

  const writeStream = fs.createWriteStream(outputPath);
  for (let i = 0; i < segments.length; i += 1) {
    const buf = await fetchBuffer(segments[i]);
    writeStream.write(buf); // MPEG-TS 切片可以直接二进制拼接
    process.stdout.write(`\r下载进度: ${i + 1}/${segments.length}`);
  }
  writeStream.end();

  console.log(`\n[3/3] 完成，已保存到 ${outputPath}`);
  console.log('提示：如果想要标准 mp4 文件，可以再用 ffmpeg 转封装一下：');
  console.log(`  ffmpeg -i ${outputPath} -c copy ${path.basename(outputPath, '.ts')}.mp4`);
}

// ---- CLI 入口 ----
const [, , m3u8Url, outputPath] = process.argv;
if (!m3u8Url) {
  console.error('用法: node hls-downloader.js <m3u8地址> [输出文件名=output.ts]');
  process.exit(1);
}
downloadHls(m3u8Url, outputPath || 'output.ts').catch((err) => {
  console.error('下载出错:', err.message);
  process.exit(1);
});