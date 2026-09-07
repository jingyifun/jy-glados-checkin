import { config } from '../config.js';

const CHECKIN_URL = 'https://glados.cloud/api/user/checkin';
const STATUS_URL = 'https://glados.cloud/api/user/status';
const POINTS_URL = 'https://glados.cloud/api/user/points';
const CODES_URL = 'https://glados.cloud/api/user/codes';

export interface GladosResult {
  message: string;
  leftDays: number | null;
  points: number | null;
  checkinReward: number | null;
  alreadyChecked: boolean;
  status: GladosStatus;
}

export interface GladosStatus {
  email: string | null;
  userId: string | null;
  leftDays: number | null;
  points: number | null;
  plan: string | number | null;
  vip: number | null;
  traffic: number | null;
}

export interface GladosCode {
  id: string | null;
  type: 'system' | 'gift';
  code: string;
  days: number | null;
  status: string | null;
  usedTimes: number | null;
}

interface GladosPoints {
  balance: number | null;
  change: number | null;
}

interface GladosErrorContext {
  leftDays?: number | null;
  points?: number | null;
  checkinReward?: number | null;
  status?: GladosStatus;
  alreadyChecked?: boolean;
}

export class GladosError extends Error {
  retryable: boolean;
  leftDays: number | null;
  points: number | null;
  checkinReward: number | null;
  status: GladosStatus | null;
  alreadyChecked: boolean;

  constructor(message: string, retryable: boolean, context: GladosErrorContext = {}) {
    super(message);
    this.name = 'GladosError';
    this.retryable = retryable;
    this.leftDays = context.leftDays ?? null;
    this.points = context.points ?? null;
    this.checkinReward = context.checkinReward ?? null;
    this.status = context.status ?? null;
    this.alreadyChecked = context.alreadyChecked ?? false;
  }
}

function commonHeaders(cookie: string): HeadersInit {
  return {
    cookie,
    accept: 'application/json, text/plain, */*',
    origin: 'https://glados.cloud',
    referer: 'https://glados.cloud/console/checkin',
    'user-agent':
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:150.0) Gecko/20100101 Firefox/150.0',
  };
}

async function fetchJson(url: string, init: RequestInit): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(config.glados.timeoutMs),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new GladosError(`请求 GLaDOS 失败：${message}`, true);
  }

  if (!response.ok) {
    const retryable = response.status === 429 || response.status >= 500;
    throw new GladosError(`GLaDOS HTTP ${response.status}`, retryable);
  }

  try {
    return await response.json();
  } catch {
    throw new GladosError('GLaDOS 返回数据格式不正确。', true);
  }
}

function phaseLabel(phase: string): string {
  if (phase === 'Status') return '账号状态';
  if (phase === 'Points') return '积分';
  if (phase === 'Codes') return '礼品码';
  return phase;
}

function assertApiOk(payload: unknown, phase: string): Record<string, unknown> {
  if (!payload || typeof payload !== 'object') {
    throw new GladosError(`GLaDOS ${phaseLabel(phase)}接口返回为空。`, true);
  }

  const body = payload as Record<string, unknown>;
  if (body.code) {
    const message = typeof body.message === 'string' ? body.message : `GLaDOS ${phaseLabel(phase)}接口请求失败。`;
    throw new GladosError(message, false);
  }

  return body;
}

function toNumber(value: unknown): number | null {
  const parsed = typeof value === 'number' || typeof value === 'string'
    ? Number(value)
    : Number.NaN;
  return Number.isFinite(parsed) ? parsed : null;
}

function toTrimmedString(value: unknown): string | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const text = String(value).trim();
  return text ? text : null;
}

function planFromVip(vip: number | null): string | number {
  if (vip === null || vip <= 0) return '基础版';
  const mapped = config.glados.vipPlanMap[vip];
  if (mapped) return mapped;
  return vip;
}

function parsePlan(data: Record<string, unknown>, vip: number | null): string | number {
  const directPlan = [
    'plan',
    'planName',
    'plan_name',
    'level',
    'levelName',
    'level_name',
    'membership',
    'membershipName',
  ]
    .map((key) => toTrimmedString(data[key]))
    .find(Boolean);

  return directPlan ?? planFromVip(vip);
}

function parseStatusBody(payload: unknown): GladosStatus {
  const statusBody = assertApiOk(payload, 'Status');
  const data = statusBody.data && typeof statusBody.data === 'object'
    ? (statusBody.data as Record<string, unknown>)
    : {};
  const vip = toNumber(data.vip);

  return {
    email: typeof data.email === 'string' ? data.email : null,
    userId: data.userId === undefined || data.userId === null ? null : String(data.userId),
    leftDays: toNumber(data.leftDays),
    points: toNumber(data.points),
    plan: parsePlan(data, vip),
    vip,
    traffic: toNumber(data.traffic),
  };
}

function parsePointsBody(payload: unknown): number | null {
  const pointsBody = assertApiOk(payload, 'Points');
  const directPoints = toNumber(pointsBody.points);
  if (directPoints !== null) return directPoints;

  const data = pointsBody.data && typeof pointsBody.data === 'object'
    ? (pointsBody.data as Record<string, unknown>)
    : {};
  return toNumber(data.points) ?? toNumber(data.balance);
}

function parseCodesBody(payload: unknown): GladosCode[] {
  const body = assertApiOk(payload, 'Codes');
  const invalidData = () => new GladosError('GLaDOS 礼品码接口返回数据格式不正确。', true);
  if (!body.data || typeof body.data !== 'object' || Array.isArray(body.data)) {
    throw invalidData();
  }

  const data = body.data as Record<string, unknown>;
  // The official endpoint groups generated codes under system and invite codes under gift.
  return (['system', 'gift'] as const).flatMap((type) => {
    const rows = data[type] ?? [];
    if (!Array.isArray(rows)) throw invalidData();

    return rows.map((row): GladosCode => {
      if (!row || typeof row !== 'object' || Array.isArray(row)) throw invalidData();
      const item = row as Record<string, unknown>;
      const code = toTrimmedString(item.code);
      if (!code) throw invalidData();

      return {
        id: toTrimmedString(item.id),
        type,
        code,
        days: toTrimmedString(item.days) === null ? null : toNumber(item.days),
        status: toTrimmedString(item.status),
        usedTimes: toTrimmedString(item.used_times) === null ? null : toNumber(item.used_times),
      };
    });
  });
}

function parsePoints(payload: Record<string, unknown>, today: string): GladosPoints {
  const list = Array.isArray(payload.list) ? payload.list : [];
  const rows = list.filter((item): item is Record<string, unknown> => (
    Boolean(item)
      && typeof item === 'object'
      && (item as Record<string, unknown>).asset === 'points'
  ));
  const todayRow = rows.find((item) => (
    item.detail === today
      || (typeof item.business === 'string' && item.business.includes(today))
  ));
  const row = todayRow ?? rows[0];

  return {
    balance: row ? toNumber(row.balance) : null,
    change: row ? toNumber(row.change) : null,
  };
}

function isAlreadyCheckedMessage(message: string): boolean {
  const normalized = message.toLowerCase();
  return [
    'observation logged',
    'return tomorrow for more points',
    'already check',
    '今日已',
    '今天已',
    '已经签到',
  ].some((text) => normalized.includes(text));
}

export async function fetchGladosStatus(cookie: string): Promise<GladosStatus> {
  const statusPayload = await fetchJson(STATUS_URL, {
    method: 'GET',
    headers: commonHeaders(cookie),
  });
  return parseStatusBody(statusPayload);
}

export async function fetchGladosPoints(cookie: string): Promise<number | null> {
  const pointsPayload = await fetchJson(POINTS_URL, {
    method: 'GET',
    headers: commonHeaders(cookie),
  });
  return parsePointsBody(pointsPayload);
}

export async function fetchGladosCodes(cookie: string): Promise<GladosCode[]> {
  const payload = await fetchJson(CODES_URL, {
    method: 'GET',
    headers: {
      ...commonHeaders(cookie),
      referer: 'https://glados.cloud/console/maker',
      'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8',
    },
  });
  return parseCodesBody(payload);
}

export async function fetchGladosStatusWithPoints(cookie: string): Promise<GladosStatus> {
  const status = await fetchGladosStatus(cookie);
  try {
    return {
      ...status,
      points: await fetchGladosPoints(cookie),
    };
  } catch {
    return status;
  }
}

export async function checkinGlados(cookie: string, today: string): Promise<GladosResult> {
  const preStatus = await fetchGladosStatus(cookie);
  const checkinPayload = await fetchJson(CHECKIN_URL, {
    method: 'POST',
    headers: {
      ...commonHeaders(cookie),
      'content-type': 'application/json;charset=utf-8',
    },
    body: JSON.stringify({ token: 'glados.cloud' }),
  });
  const checkinBody = checkinPayload && typeof checkinPayload === 'object'
    ? (checkinPayload as Record<string, unknown>)
    : {};
  const message = typeof checkinBody.message === 'string'
    ? checkinBody.message
    : '签到成功。';
  const code = toNumber(checkinBody.code);

  if (code) {
    const points = parsePoints(checkinBody, today);
    const alreadyChecked = isAlreadyCheckedMessage(message);
    let balance = points.balance;
    if (alreadyChecked) {
      try {
        balance = await fetchGladosPoints(cookie) ?? balance;
      } catch {
        // The checkin response already carries enough context for this error.
      }
    }
    throw new GladosError(message, false, {
      leftDays: preStatus.leftDays,
      points: balance,
      checkinReward: points.change,
      status: { ...preStatus, points: balance ?? preStatus.points },
      alreadyChecked,
    });
  }

  const points = parsePoints(checkinBody, today);
  const [status, latestPoints] = await Promise.all([
    fetchGladosStatus(cookie),
    fetchGladosPoints(cookie).catch(() => null),
  ]);
  const balance = latestPoints ?? points.balance;

  return {
    message,
    leftDays: status.leftDays ?? preStatus.leftDays,
    points: balance,
    checkinReward: points.change,
    alreadyChecked: false,
    status: { ...status, points: balance ?? status.points },
  };
}

export function normalizeGladosError(error: unknown): {
  message: string;
  retryable: boolean;
  leftDays: number | null;
  points: number | null;
  checkinReward: number | null;
  status: GladosStatus | null;
  alreadyChecked: boolean;
} {
  if (error instanceof GladosError) {
    return {
      message: error.message,
      retryable: error.retryable,
      leftDays: error.leftDays,
      points: error.points,
      checkinReward: error.checkinReward,
      status: error.status,
      alreadyChecked: error.alreadyChecked,
    };
  }
  if (error instanceof Error) {
    return {
      message: error.message,
      retryable: true,
      leftDays: null,
      points: null,
      checkinReward: null,
      status: null,
      alreadyChecked: false,
    };
  }
  return {
    message: String(error),
    retryable: true,
    leftDays: null,
    points: null,
    checkinReward: null,
    status: null,
    alreadyChecked: false,
  };
}
