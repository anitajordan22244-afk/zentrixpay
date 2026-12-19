import { describe, expect, it } from 'vitest';
import {
  methodAllowsBody,
  findHeader,
  prepareRequestBody,
} from './requestBody';

describe('methodAllowsBody', () => {
  it('returns false for GET', () => {
    expect(methodAllowsBody('GET')).toBe(false);
  });

  it('returns false for HEAD', () => {
    expect(methodAllowsBody('HEAD')).toBe(false);
  });

  it('returns true for POST', () => {
    expect(methodAllowsBody('POST')).toBe(true);
  });

  it('returns true for PUT', () => {
    expect(methodAllowsBody('PUT')).toBe(true);
  });

  it('returns true for PATCH', () => {
    expect(methodAllowsBody('PATCH')).toBe(true);
  });

  it('returns true for DELETE', () => {
    expect(methodAllowsBody('DELETE')).toBe(true);
  });

  it('is case-insensitive for lowercase get', () => {
    expect(methodAllowsBody('get')).toBe(false);
  });

  it('is case-insensitive for mixed-case head', () => {
    expect(methodAllowsBody('HeAd')).toBe(false);
  });

  it('is case-insensitive for lowercase post', () => {
    expect(methodAllowsBody('post')).toBe(true);
  });
});

describe('findHeader', () => {
  it('finds a header by exact name', () => {
    const headers = { 'Content-Type': 'application/json' };
    expect(findHeader(headers, 'Content-Type')).toBe('application/json');
  });

  it('finds a header case-insensitively', () => {
    const headers = { 'Content-Type': 'application/json' };
    expect(findHeader(headers, 'content-type')).toBe('application/json');
  });

  it('finds a header with uppercase lookup against lowercase key', () => {
    const headers = { 'content-type': 'text/plain' };
    expect(findHeader(headers, 'CONTENT-TYPE')).toBe('text/plain');
  });

  it('returns undefined when the header is missing', () => {
    const headers = { 'Content-Type': 'application/json' };
    expect(findHeader(headers, 'Authorization')).toBeUndefined();
  });

  it('returns undefined for an empty headers object', () => {
    expect(findHeader({}, 'Content-Type')).toBeUndefined();
  });
});

describe('prepareRequestBody', () => {
  it('rejects a body for GET requests', () => {
    const result = prepareRequestBody({
      method: 'GET',
      body: '{"a":1}',
      contentType: 'application/json',
    });
    expect(result.ok).toBe(false);
  });

  it('rejects a body for HEAD requests', () => {
    const result = prepareRequestBody({
      method: 'HEAD',
      body: '{"a":1}',
      contentType: 'application/json',
    });
    expect(result.ok).toBe(false);
  });

  it('allows GET with an empty body', () => {
    const result = prepareRequestBody({
      method: 'GET',
      body: '',
      contentType: 'application/json',
    });
    expect(result.ok).toBe(true);
  });

  it('allows HEAD with an empty body', () => {
    const result = prepareRequestBody({
      method: 'HEAD',
      body: '',
      contentType: 'application/json',
    });
    expect(result.ok).toBe(true);
  });

  it('allows POST with an empty body', () => {
    const result = prepareRequestBody({
      method: 'POST',
      body: '',
      contentType: 'application/json',
    });
    expect(result.ok).toBe(true);
  });

  it('validates JSON successfully', () => {
    const result = prepareRequestBody({
      method: 'POST',
      body: '{"a":1}',
      contentType: 'application/json',
    });
    expect(result.ok).toBe(true);
  });

  it('fails validation for invalid JSON', () => {
    const result = prepareRequestBody({
      method: 'POST',
      body: '{invalid',
      contentType: 'application/json',
    });
    expect(result.ok).toBe(false);
  });

  it('lets an explicit Content-Type header override the selector', () => {
    const result = prepareRequestBody({
      method: 'POST',
      body: 'not json',
      contentType: 'application/json',
      headers: { 'Content-Type': 'text/plain' },
    });
    expect(result.ok).toBe(true);
  });

  it('does not validate JSON for non-JSON content types', () => {
    const result = prepareRequestBody({
      method: 'POST',
      body: 'not json',
      contentType: 'text/plain',
    });
    expect(result.ok).toBe(true);
  });

  it('preserves existing headers', () => {
    const result = prepareRequestBody({
      method: 'POST',
      body: '{"a":1}',
      contentType: 'application/json',
      headers: { Authorization: 'Bearer token' },
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.headers.Authorization).toBe('Bearer token');
    }
  });
});