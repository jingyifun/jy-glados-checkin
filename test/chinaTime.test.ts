import { describe, expect, it } from 'vitest';
import { chinaDateString, chinaMinuteOfDay, parseMinuteOfDay } from '../src/lib/chinaTime.js';

describe('china time helpers', () => {
  it('converts UTC time to China date', () => {
    expect(chinaDateString(new Date('2026-05-19T16:10:00.000Z'))).toBe('2026-05-20');
  });

  it('computes China minute of day', () => {
    expect(chinaMinuteOfDay(new Date('2026-05-19T16:10:00.000Z'))).toBe(10);
  });

  it('parses HH:mm', () => {
    expect(parseMinuteOfDay('09:30')).toBe(570);
    expect(() => parseMinuteOfDay('24:00')).toThrow();
  });
});
