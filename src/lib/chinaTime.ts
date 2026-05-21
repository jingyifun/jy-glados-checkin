const CHINA_OFFSET_MS = 8 * 60 * 60 * 1000;

export function chinaDateString(date = new Date()): string {
  return new Date(date.getTime() + CHINA_OFFSET_MS).toISOString().slice(0, 10);
}

export function previousChinaDateString(date = new Date()): string {
  return chinaDateString(new Date(date.getTime() - 24 * 60 * 60 * 1000));
}

export function chinaMinuteOfDay(date = new Date()): number {
  const shifted = new Date(date.getTime() + CHINA_OFFSET_MS);
  return shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
}

export function parseMinuteOfDay(value: string): number {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (!match) {
    throw new Error(`Invalid time "${value}". Expected HH:mm.`);
  }

  return Number(match[1]) * 60 + Number(match[2]);
}
