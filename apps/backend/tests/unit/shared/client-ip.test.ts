import { describe, it, expect } from 'vitest';
import { clientIp, FLY_CLIENT_IP_HEADER } from '../../../src/shared/interfaces/client-ip';

function req(headers: Record<string, string | string[] | undefined>, ip = '10.0.0.1') {
  return { headers, ip };
}

describe('clientIp', () => {
  it('returns the Fly-Client-IP header when present (the real client behind the proxy)', () => {
    expect(clientIp(req({ [FLY_CLIENT_IP_HEADER]: '203.0.113.7' }))).toBe('203.0.113.7');
  });

  it('trims surrounding whitespace on the header value', () => {
    expect(clientIp(req({ [FLY_CLIENT_IP_HEADER]: '  203.0.113.7  ' }))).toBe('203.0.113.7');
  });

  it('falls back to request.ip when the header is absent (local / non-Fly)', () => {
    expect(clientIp(req({}, '198.51.100.9'))).toBe('198.51.100.9');
  });

  it('falls back to request.ip when the header is an empty string', () => {
    expect(clientIp(req({ [FLY_CLIENT_IP_HEADER]: '   ' }, '198.51.100.9'))).toBe('198.51.100.9');
  });

  it('uses the first entry when the header arrives as an array', () => {
    expect(clientIp(req({ [FLY_CLIENT_IP_HEADER]: ['203.0.113.7', '203.0.113.8'] }))).toBe(
      '203.0.113.7',
    );
  });

  it('falls back to request.ip when the array is empty or blank', () => {
    expect(clientIp(req({ [FLY_CLIENT_IP_HEADER]: [] }, '198.51.100.9'))).toBe('198.51.100.9');
    expect(clientIp(req({ [FLY_CLIENT_IP_HEADER]: ['  '] }, '198.51.100.9'))).toBe('198.51.100.9');
  });

  it('ignores X-Forwarded-For entirely (spoofable, never trusted)', () => {
    expect(
      clientIp(req({ 'x-forwarded-for': '1.2.3.4', [FLY_CLIENT_IP_HEADER]: undefined }, '10.0.0.1')),
    ).toBe('10.0.0.1');
  });
});
