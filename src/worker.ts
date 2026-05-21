import { Worker } from 'bullmq';
import { CHECKIN_QUEUE_NAME, createRedisConnection } from './queue.js';
import { config } from './config.js';
import { handleCheckinJob, handleDailySummaryJob } from './services/checkinRunner.js';
import type { CheckinJobData, DailySummaryJobData } from './types.js';

const worker = new Worker<CheckinJobData | DailySummaryJobData>(
  CHECKIN_QUEUE_NAME,
  async (job) => {
    if (job.name === 'checkin') {
      return handleCheckinJob(job as never);
    }
    if (job.name === 'daily-summary') {
      return handleDailySummaryJob(job as never);
    }

    throw new Error(`Unknown job name: ${job.name}`);
  },
  {
    connection: createRedisConnection(),
    concurrency: config.jobs.workerConcurrency,
    limiter: {
      max: config.jobs.checkinRateLimitMax,
      duration: config.jobs.checkinRateLimitDurationMs,
    },
  },
);

worker.on('completed', (job) => {
  console.log(`[worker] completed ${job.name} ${job.id}`);
});

worker.on('failed', (job, error) => {
  console.error(`[worker] failed ${job?.name ?? 'unknown'} ${job?.id ?? ''}`, error);
});

console.log(
  `[worker] started in ${config.nodeEnv}, concurrency=${config.jobs.workerConcurrency}, rateLimit=${config.jobs.checkinRateLimitMax}/${config.jobs.checkinRateLimitDurationMs}ms`,
);
