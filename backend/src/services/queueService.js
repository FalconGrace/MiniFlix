/**
 * queueService.js
 *
 * 用一个「进程内内存队列」替代 Redis + Bull。
 * 设计目标和原方案一致：
 *   1. 上传接口把任务丢进队列后立刻返回，不等待转码完成（异步、不阻塞）。
 *   2. 有一个"消费者"从队列里取任务并处理（对应原来的 Worker 进程）。
 *   3. 支持并发度限制、任务状态查询。
 *
 * 注意：这是内存实现，进程重启后队列和任务状态会丢失。
 * 对于"个人视频站"这种单机小项目完全够用；
 * 如果以后要扩展成多进程/多机器，再把这个模块换成真正的 Redis 实现即可，
 * 因为对外暴露的 API（addJob / onProcess / getStatus）是一样的。
 */

const EventEmitter = require('events');

class QueueService extends EventEmitter {
  constructor({ concurrency = 1 } = {}) {
    super();
    this.concurrency = concurrency;
    this.queue = [];          // 等待处理的任务列表
    this.running = 0;         // 当前正在处理的任务数
    this.processor = null;    // 处理函数，由 worker 注册
    this.jobStatus = new Map(); // taskId -> { status, progress, error, result }
  }

  /**
   * worker 通过这个方法注册"如何处理一个任务"
   * handler: async (job) => any
   */
  onProcess(handler) {
    this.processor = handler;
  }

  /**
   * 投递一个任务到队列，立即返回，不等待执行完成
   */
  addJob(job) {
    const { taskId } = job;
    this.jobStatus.set(taskId, { status: 'pending', progress: 0, error: null, result: null });
    this.queue.push(job);
    this._drain();
    return taskId;
  }

  getStatus(taskId) {
    return this.jobStatus.get(taskId) || null;
  }

  updateProgress(taskId, progress) {
    const s = this.jobStatus.get(taskId);
    if (s) {
      s.progress = progress;
      this.emit('progress', { taskId, progress });
    }
  }

  /**
   * 内部调度：只要还有空闲并发槽位 & 队列不为空，就持续取任务处理
   */
  _drain() {
    if (!this.processor) return;

    while (this.running < this.concurrency && this.queue.length > 0) {
      const job = this.queue.shift();
      this.running += 1;

      const status = this.jobStatus.get(job.taskId);
      status.status = 'processing';
      this.emit('active', job);

      Promise.resolve()
        .then(() => this.processor(job))
        .then((result) => {
          status.status = 'done';
          status.progress = 100;
          status.result = result;
          this.emit('completed', job, result);
        })
        .catch((err) => {
          status.status = 'error';
          status.error = err.message || String(err);
          this.emit('failed', job, err);
        })
        .finally(() => {
          this.running -= 1;
          this._drain();
        });
    }
  }
}

// 单例导出：整个进程共用一个队列实例（相当于原来 Redis 里的那个队列）
const queueService = new QueueService({
  concurrency: Number(process.env.QUEUE_CONCURRENCY || 1),
});

module.exports = queueService;
