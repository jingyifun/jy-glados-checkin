export type UserRole = 'user' | 'admin';
export type CheckinTrigger = 'scheduled' | 'manual';
export type CheckinStatus = 'success' | 'failed';

export interface AuthUser {
  sub: string;
  role: UserRole;
}

export interface CheckinJobData {
  accountId: string;
  triggerType: CheckinTrigger;
  requestedBy?: string;
}

export interface DailySummaryJobData {
  userId: string;
  summaryDay: string;
}
