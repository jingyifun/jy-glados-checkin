import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import { config } from './config.js';
import type { CheckinJobData, DailySummaryJobData } from './types.js';

export const CHECKIN_QUEUE_NAME = 'glados-checkin';

let queue: Queue<CheckinJobData | DailySummaryJobData> | null = null;

export function createRedisConnection(): Redis {
  return new Redis(config.redisUrl, {
    maxRetriesPerRequest: null,
  });
}

export function getCheckinQueue(): Queue<CheckinJobData | DailySummaryJobData> {
  queue ??= new Queue<CheckinJobData | DailySummaryJobData>(CHECKIN_QUEUE_NAME, {
    connection: createRedisConnection(),
    defaultJobOptions: {
      removeOnComplete: { age: 2 * 24 * 60 * 60, count: 20_000 },
      removeOnFail: { age: 7 * 24 * 60 * 60, count: 20_000 },
    },
  });

  return queue;
}
