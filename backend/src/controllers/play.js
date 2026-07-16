const path = require('path');
const fs = require('fs');

const STATIC_DIR = path.resolve(__dirname, '../../', process.env.STATIC_DIR || 'static');
const VIDEOS_SUBDIR = process.env.VIDEOS_SUBDIR || 'videos';

// GET /play?taskId=abc
function playPage(req, res) {
  const { taskId } = req.query;
  if (!taskId) {
    return res.status(400).send('缺少 taskId 参数');
  }

  const masterPlaylist = `/static/${VIDEOS_SUBDIR}/${taskId}/master.m3u8`;
  const masterPath = path.join(STATIC_DIR, VIDEOS_SUBDIR, taskId, 'master.m3u8');

  if (!fs.existsSync(masterPath)) {
    // 转码可能还没完成，返回一个会自动轮询状态的等待页
    return res.send(renderWaitingPage(taskId));
  }

  res.send(renderPlayerPage(masterPlaylist, taskId));
}

function renderPlayerPage(masterPlaylist, taskId) {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <title>MiniFlix 播放 - ${taskId}</title>
  <script src="https://cdnjs.cloudflare.com/ajax/libs/hls.js/1.5.13/hls.min.js"></script>
  <style>
    body { margin:0; background:#0b0b0b; display:flex; align-items:center; justify-content:center; height:100vh; font-family:sans-serif; }
    video { width:90%; max-width:960px; background:#000; }
  </style>
</head>
<body>
  <video id="video" controls autoplay></video>
  <script>
    const video = document.getElementById('video');
    const src = '${masterPlaylist}';
    if (Hls.isSupported()) {
      const hls = new Hls();
      hls.loadSource(src);
      hls.attachMedia(video);
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      // Safari 原生支持 HLS
      video.src = src;
    } else {
      document.body.innerHTML = '<p style="color:#fff">当前浏览器不支持 HLS 播放</p>';
    }
  </script>
</body>
</html>`;
}

function renderWaitingPage(taskId) {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <title>MiniFlix 转码中...</title>
  <style>
    body { font-family:sans-serif; display:flex; align-items:center; justify-content:center; height:100vh; flex-direction:column; }
    #bar { width:300px; height:10px; background:#eee; border-radius:5px; overflow:hidden; margin-top:12px; }
    #fill { height:100%; width:0%; background:#4f7cff; transition:width .3s; }
  </style>
</head>
<body>
  <p>视频正在转码，请稍候（taskId: ${taskId}）...</p>
  <div id="bar"><div id="fill"></div></div>
  <script>
    async function poll() {
      const res = await fetch('/api/status/${taskId}');
      const data = await res.json();
      document.getElementById('fill').style.width = (data.progress || 0) + '%';
      if (data.status === 'done') {
        location.reload();
      } else if (data.status === 'error') {
        document.body.innerHTML = '<p style="color:red">转码失败: ' + data.error + '</p>';
      } else {
        setTimeout(poll, 1500);
      }
    }
    poll();
  </script>
</body>
</html>`;
}

module.exports = { playPage };
