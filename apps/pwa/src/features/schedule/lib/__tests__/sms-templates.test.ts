import { describe, it, expect } from 'vitest';
import { SMS_TEMPLATES, buildRunningLateSms } from '../sms-templates';

describe('SMS_TEMPLATES', () => {
  it('exposes the five expected templates in order', () => {
    expect(SMS_TEMPLATES.map((t) => t.id)).toEqual([
      'on-my-way',
      'running-late',
      'waiting-outside',
      'couldnt-reach',
      'no-access',
    ]);
  });

  it('signs every message with the inspector first name when known', () => {
    for (const template of SMS_TEMPLATES) {
      expect(template.build('John')).toMatch(/^Hi, it's John, your property inspector\. /);
    }
  });

  it('falls back to a generic signature when no name is known', () => {
    for (const template of SMS_TEMPLATES) {
      for (const empty of [undefined, null, '', '   '] as (string | null | undefined)[]) {
        expect(template.build(empty)).toMatch(/^Hi, it's your property inspector\. /);
      }
    }
  });

  it('trims surrounding whitespace from the name', () => {
    expect(SMS_TEMPLATES[0].build('  John  ')).toContain("it's John, your property inspector.");
  });

  it('keeps bodies GSM-7 safe (no em dash or curly quotes)', () => {
    for (const template of SMS_TEMPLATES) {
      const body = template.build('John');
      expect(body).not.toMatch(/[–—‘’“”]/);
    }
  });
});

describe('buildRunningLateSms', () => {
  it('uses the reassuring copy when the ETA is still inside the booked window', () => {
    const body = buildRunningLateSms({ firstName: 'John', etaTime: '09:40', insideWindow: true });
    expect(body).toBe(
      "Hi, it's John, your property inspector. I'm running a bit behind but still expect to be there by 09:40, within your booked window. Thanks for your patience.",
    );
  });

  it('uses the apologetic copy when the ETA is now outside the window', () => {
    const body = buildRunningLateSms({ firstName: 'John', etaTime: '10:20', insideWindow: false });
    expect(body).toBe(
      "Hi, it's John, your property inspector. I'm running late and now expect to arrive around 10:20. Sorry for the delay - thanks for your patience.",
    );
  });

  it('falls back to a generic signature when no name is known', () => {
    const body = buildRunningLateSms({ firstName: null, etaTime: '10:20', insideWindow: false });
    expect(body).toMatch(/^Hi, it's your property inspector\. /);
  });

  it('keeps both variants GSM-7 safe (no em dash or curly quotes)', () => {
    for (const insideWindow of [true, false]) {
      const body = buildRunningLateSms({ firstName: 'John', etaTime: '10:00', insideWindow });
      expect(body).not.toMatch(/[–—‘’“”]/);
    }
  });
});
