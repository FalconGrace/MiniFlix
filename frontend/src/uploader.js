// uploader.js - 处理文件选择/拖拽、上传、轮询转码进度

const drop = document.getElementById('drop');
const fileInput = document.getElementById('fileInput');
const uploadBtn = document.getElementById('uploadBtn');
const bar = document.getElementById('bar');
const fill = document.getElementById('fill');
const log = document.getElementById('log');

let selectedFile = null;

drop.addEventListener('click', () => fileInput.click());

drop.addEventListener('dragover', (e) => {
  e.preventDefault();
  drop.classList.add('dragover');
});
drop.addEventListener('dragleave', () => drop.classList.remove('dragover'));
drop.addEventListener('drop', (e) => {
  e.preventDefault();
  drop.classList.remove('dragover');
  if (e.dataTransfer.files.length) {
    setFile(e.dataTransfer.files[0]);
  }
});

fileInput.addEventListener('change', () => {
  if (fileInput.files.length) setFile(fileInput.files[0]);
});

function setFile(file) {
  selectedFile = file;
  drop.innerHTML = `已选择: <b>${file.name}</b> (${(file.size / 1024 / 1024).toFixed(1)} MB)`;
  uploadBtn.disabled = false;
}

uploadBtn.addEventListener('click', async () => {
  if (!selectedFile) return;
  uploadBtn.disabled = true;
  log.textContent = '正在上传...';
  bar.style.display = 'block';
  fill.style.width = '0%';

  try {
    const formData = new FormData();
    formData.append('video', selectedFile);

    const taskId = await uploadWithProgress(formData, (percent) => {
      fill.style.width = percent + '%';
    });

    log.textContent = `上传完成，任务 ID: ${taskId}\n正在转码...`;
    fill.style.width = '0%';
    pollStatus(taskId);
  } catch (err) {
    log.textContent = '上传失败: ' + err.message;
    uploadBtn.disabled = false;
  }
});

function uploadWithProgress(formData, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/upload');
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        const data = JSON.parse(xhr.responseText);
        resolve(data.taskId);
      } else {
        try {
          reject(new Error(JSON.parse(xhr.responseText).error || xhr.statusText));
        } catch {
          reject(new Error(xhr.statusText));
        }
      }
    };
    xhr.onerror = () => reject(new Error('网络错误'));
    xhr.send(formData);
  });
}

async function pollStatus(taskId) {
  const res = await fetch(`/api/status/${taskId}`);
  const data = await res.json();

  fill.style.width = (data.progress || 0) + '%';

  if (data.status === 'done') {
    log.innerHTML = `转码完成！<br /><a class="play-link" href="/play?taskId=${taskId}" target="_blank">点击播放 →</a>`;
    uploadBtn.disabled = false;
  } else if (data.status === 'error') {
    log.textContent = '转码失败: ' + data.error;
    uploadBtn.disabled = false;
  } else {
    log.textContent = `转码中... (${data.progress || 0}%)`;
    setTimeout(() => pollStatus(taskId), 1500);
  }
}
