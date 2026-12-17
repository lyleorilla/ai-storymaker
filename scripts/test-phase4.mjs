import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { extractJson, generateScript } from '../src/pipeline/llm.ts';
import { validateScript } from '../src/pipeline/schema.ts';

const VALID_SCRIPT = {
  title: 'The Last Clockmaker',
  duration: 30,
  mood: 'warm',
  beats: [
    {
      id: 'b1',
      narration:
        'High above the quiet green valley, old Arthur carefully wound his final brass pocket watch by the warm window light.',
      set: 'house-interior',
      light: 'amber_lamp',
      cast: ['arthur'],
      crowd: 0,
      shot: 'establishing',
    },
    {
      id: 'b2',
      narration:
        'Dust danced in the warm amber lamplight as the tiny golden gears clicked smoothly and steadily into place.',
      set: 'house-interior',
      light: 'amber_lamp',
      cast: ['arthur'],
      crowd: 0,
      shot: 'close',
      badge: 'FINAL PIECE',
    },
    {
      id: 'b3',
      narration:
        'Outside, the evening train whistled loudly, carrying his eager young apprentice up the steep winding mountain path.',
      set: 'open-field',
      light: 'dusk_blue',
      cast: ['elena'],
      crowd: 4,
      shot: 'wide',
    },
    {
      id: 'b4',
      narration:
        'Arthur gently placed the ticking pocket watch in Elena hands and smiled with quiet, deep, lasting pride.',
      set: 'unknown_custom_set',
      light: 'amber_lamp',
      cast: ['arthur', 'elena'],
      crowd: 0,
      shot: 'medium',
      kick: true,
    },
  ],
};

const TEST_CFG = { baseUrl: 'https://mock.local/v1', apiKey: 'secret-api-key-123', model: 'mock-model' };

test('1. validateScript accepts valid beat-model script, falls back unknown set to stage, and rejects bad duration/budget', () => {
  const ok = validateScript(structuredClone(VALID_SCRIPT));
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.data.beats[3].set, 'stage');
    assert.ok(ok.warnings.some((w) => w.includes('falling back to "stage"')));
  }

  const bad = structuredClone(VALID_SCRIPT);
  bad.duration = 25;
  bad.beats[1].id = 'b1';
  const res = validateScript(bad);
  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.ok(res.errors.some((e) => e.includes('30, 45, or 60')));
    assert.ok(res.errors.some((e) => e.includes('duplicated')));
  }
});

test('2. extractJson parses fenced and prose-wrapped JSON', () => {
  const fenced = '```json\n{"a": 1}\n```';
  const prose = 'Here is the script:\n{"a": 2}\nHope you like it!';
  assert.deepEqual(extractJson(fenced), { a: 1 });
  assert.deepEqual(extractJson(prose), { a: 2 });
});

test('3. generateScript repair loop recovers on second attempt', async () => {
  let calls = 0;
  const mockFetch = async () => {
    calls++;
    const content = calls === 1 ? '{"title": "Broken"}' : JSON.stringify(VALID_SCRIPT);
    return new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });
  };

  const res = await generateScript('Clockmaker story', {
    config: TEST_CFG,
    fetchImpl: mockFetch,
    noCache: true,
    sleepFn: async () => {},
  });
  assert.equal(calls, 2);
  assert.equal(res.script.title, VALID_SCRIPT.title);
});

test('4. generateScript retries 429/5xx with backoff and redacts API key from errors', async () => {
  let calls = 0;
  const mockFetch = async () => {
    calls++;
    if (calls < 3) return new Response('rate limited', { status: 429 });
    return new Response(`bad key ${TEST_CFG.apiKey}`, { status: 401 });
  };

  await assert.rejects(
    () =>
      generateScript('Clockmaker story', {
        config: TEST_CFG,
        fetchImpl: mockFetch,
        noCache: true,
        sleepFn: async () => {},
      }),
    (err) => {
      assert.ok(!err.message.includes(TEST_CFG.apiKey));
      assert.ok(err.message.includes('[REDACTED]'));
      return true;
    },
  );
  assert.equal(calls, 3);
});

test('5. generateScript uses disk cache and respects review flag', async () => {
  const tmpCache = fs.mkdtempSync(path.join(os.tmpdir(), 'llm-cache-'));
  let calls = 0;
  const mockFetch = async () => {
    calls++;
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(VALID_SCRIPT) } }] }), {
      status: 200,
    });
  };

  const first = await generateScript('Clockmaker story', {
    config: TEST_CFG,
    fetchImpl: mockFetch,
    cacheDir: tmpCache,
    review: true,
  });
  const second = await generateScript('Clockmaker story', {
    config: TEST_CFG,
    fetchImpl: mockFetch,
    cacheDir: tmpCache,
    review: true,
  });

  assert.equal(calls, 1);
  assert.equal(first.cached, false);
  assert.equal(second.cached, true);
  assert.equal(second.review, true);
  fs.rmSync(tmpCache, { recursive: true, force: true });
});
