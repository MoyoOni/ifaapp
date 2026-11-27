import { describe, it, expect } from 'vitest';
import { resolveApiBase, apiUrl, apiConfigError, ApiConfigError } from './api-base';

describe('resolveApiBase — website', () => {
  it('always uses relative /api, whatever VITE_API_URL says', () => {
    // The production image build sets VITE_API_URL=https://iluase.com/api.
    for (const v of ['https://iluase.com/api', undefined, '', '/api', 'http://localhost:8080/api', 'nonsense']) {
      expect(resolveApiBase(false, v)).toBe('/api');
      expect(resolveApiBase(false, v, true)).toBe('/api');
    }
  });
});

describe('resolveApiBase — native production (fails closed)', () => {
  it('accepts an absolute https URL (trailing slash trimmed)', () => {
    expect(resolveApiBase(true, 'https://iluase.com/api/')).toBe('https://iluase.com/api');
    expect(resolveApiBase(true, ' https://iluase.com/api ')).toBe('https://iluase.com/api');
  });

  it.each([
    ['missing', undefined],
    ['empty', ''],
    ['relative /api', '/api'],
    ['relative without slash', 'api'],
    ['http', 'http://iluase.com/api'],
    ['localhost', 'https://localhost/api'],
    ['localhost over http', 'http://localhost:8080/api'],
    ['loopback IPv4', 'https://127.0.0.1/api'],
    ['loopback IPv6', 'http://[::1]:8080/api'],
    ['bind-only address 0.0.0.0', 'http://0.0.0.0:8080/api'],
    ['Android emulator host', 'http://10.0.2.2:8080/api'],
    ['origin without /api', 'https://iluase.com'],
    ['origin with a bare slash', 'https://iluase.com/'],
    ['a different path', 'https://iluase.com/v1'],
    ['/api nested deeper', 'https://iluase.com/api/v1'],
    ['/api as a prefix only', 'https://iluase.com/apix'],
    ['credentials', 'https://user:secret@iluase.com/api'],
    ['username only', 'https://user@iluase.com/api'],
    ['query string', 'https://iluase.com/api?x=1'],
    ['empty query', 'https://iluase.com/api?'],
    ['fragment', 'https://iluase.com/api#top'],
    ['empty fragment', 'https://iluase.com/api#'],
  ])('rejects %s', (_label, value) => {
    expect(() => resolveApiBase(true, value)).toThrow(ApiConfigError);
  });
});

describe('resolveApiBase — native development build', () => {
  it.each([
    'http://10.0.2.2:8080/api', // Android emulator → host machine
    'http://localhost:8080/api',
    'http://127.0.0.1:8080/api',
    'https://localhost:8443/api',
  ])('accepts the allowlisted local address %s', (value) => {
    expect(resolveApiBase(true, value, true)).toBe(value);
  });

  it('still requires exactly /api and no credentials/query/fragment on local addresses', () => {
    for (const bad of [
      'http://10.0.2.2:8080',
      'http://localhost:8080/',
      'http://localhost:8080/v1',
      'http://u:p@localhost:8080/api',
      'http://localhost:8080/api?debug=1',
      'http://localhost:8080/api#x',
    ]) {
      expect(() => resolveApiBase(true, bad, true), bad).toThrow(ApiConfigError);
    }
    expect(resolveApiBase(true, 'http://10.0.2.2:8080/api/', true)).toBe('http://10.0.2.2:8080/api');
  });

  it('does not relax anything for non-local hosts', () => {
    expect(() => resolveApiBase(true, 'http://iluase.com/api', true)).toThrow(ApiConfigError);
    expect(() => resolveApiBase(true, 'http://192.168.1.20:8080/api', true)).toThrow(ApiConfigError);
    expect(() => resolveApiBase(true, '/api', true)).toThrow(ApiConfigError);
    expect(() => resolveApiBase(true, undefined, true)).toThrow(ApiConfigError);
    expect(() => resolveApiBase(true, 'ftp://localhost/api', true)).toThrow(ApiConfigError);
    expect(() => resolveApiBase(true, 'http://0.0.0.0:8080/api', true)).toThrow(ApiConfigError); // no longer allowlisted
    expect(resolveApiBase(true, 'https://iluase.com/api', true)).toBe('https://iluase.com/api');
  });
});

describe('module state (website test run)', () => {
  it('has no configuration error and joins paths relative to /api', () => {
    expect(apiConfigError()).toBeNull();
    expect(apiUrl('/auth/refresh')).toBe('/api/auth/refresh');
    expect(apiUrl('auth/refresh')).toBe('/api/auth/refresh');
  });
});
