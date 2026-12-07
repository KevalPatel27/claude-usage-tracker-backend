/**
 * OTLP endpoint integration tests.
 * Tests authentication, payload validation, and OTLP protocol compliance.
 */

import request from 'supertest';
import { app } from '../src/app';

// Minimal OTLP payload fixture
const validOtlpPayload = {
  resourceMetrics: [
    {
      resource: {
        attributes: [{ key: 'service.name', value: { stringValue: 'claude-code' } }],
      },
      scopeMetrics: [
        {
          scope: { name: 'claude-code' },
          metrics: [
            {
              name: 'claude_code.token.usage',
              sum: {
                dataPoints: [
                  {
                    attributes: [
                      { key: 'model', value: { stringValue: 'claude-opus-4-5' } },
                      { key: 'type', value: { stringValue: 'input' } },
                      { key: 'query_source', value: { stringValue: 'main' } },
                    ],
                    startTimeUnixNano: '1700000000000000000',
                    timeUnixNano: '1700000060000000000',
                    asInt: '1000',
                  },
                ],
                aggregationTemporality: 2,
                isMonotonic: true,
              },
            },
          ],
        },
      ],
    },
  ],
};

describe('POST /v1/metrics — authentication', () => {
  test('OTLP payload structure: must have resourceMetrics array', () => {
    const invalid = { metrics: [] }; // wrong structure
    // Parser should return empty or throw
    const { parseOtlpMetricsPayload } = require('../src/lib/otlp-parser');
    expect(() => parseOtlpMetricsPayload(invalid)).toThrow();
  });

  test('OTLP payload structure: claude_code.token.usage is the expected metric name', () => {
    const { parseOtlpMetricsPayload } = require('../src/lib/otlp-parser');
    const result = parseOtlpMetricsPayload(validOtlpPayload);
    expect(result[0].dataPoints[0].model).toBe('claude-opus-4-5');
    expect(result[0].dataPoints[0].tokenType).toBe('input');
    expect(result[0].dataPoints[0].asInt).toBe(1000);
  });
});

test.each(['/v1/metrics', '/v1/history'])(
  'ingestion at %s requires a device key and has no backend rate limit',
  async (path) => {
    const response = await request(app).post(path).send({});

    expect(response.status).toBe(401);
    expect(response.headers['ratelimit-limit']).toBeUndefined();
    expect(response.headers['retry-after']).toBeUndefined();
  },
);

describe('Device key security', () => {
  test('device keys have correct prefix format', () => {
    const { generateDeviceKey } = require('../src/lib/crypto');
    const { rawKey, keyPrefix } = generateDeviceKey();
    expect(rawKey.startsWith('dkey_')).toBe(true);
    expect(rawKey.length).toBeGreaterThan(40);
    expect(keyPrefix).toHaveLength(8);
  });

  test('generated keys are unique', () => {
    const { generateDeviceKey } = require('../src/lib/crypto');
    const keys = Array.from({ length: 10 }, () => generateDeviceKey().rawKey);
    const uniqueKeys = new Set(keys);
    expect(uniqueKeys.size).toBe(10);
  });

  test('key verification works correctly', async () => {
    const { generateDeviceKey, verifyDeviceKey } = require('../src/lib/crypto');
    const { rawKey, keyHash } = generateDeviceKey();
    expect(await verifyDeviceKey(rawKey, keyHash)).toBe(true);
    expect(await verifyDeviceKey('dkey_wrong', keyHash)).toBe(false);
    expect(await verifyDeviceKey('', keyHash)).toBe(false);
  });
});

describe('Timezone and date boundary', () => {
  test('nano-to-date conversion: 1700000060 seconds in ms', () => {
    const nano = '1700000060000000000';
    const ms = Number(BigInt(nano) / BigInt(1_000_000));
    const date = new Date(ms);
    expect(date.getTime()).toBe(1700000060000);
    expect(date instanceof Date).toBe(true);
  });

  test('nanosecond string "0" converts to epoch', () => {
    const nano = '0';
    const ms = Number(BigInt(nano) / BigInt(1_000_000));
    expect(ms).toBe(0);
  });
});
