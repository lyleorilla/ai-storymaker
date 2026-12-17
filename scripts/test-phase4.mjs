import assert from 'node:assert/strict';
import test from 'node:test';
import { generateScript, loadLlmConfig } from '../src/pipeline/llm.ts';
import { validateScript } from '../src/pipeline/schema.ts';

const VALID_SCRIPT = {
  title: 'The Lantern on the Pier',
  mood: 'warm',
  characters: [
    { id: 'maya', name: 'Maya', role: 'protagonist' },
    { id: 'eli', name: 'Eli', role: 'friend' },
  ],
  shots: [
    {
      id: 's1',
      durationSec: 4,
      set: 'harbor_pier',
      camera: 'establishing',
      action: 'Wide view of the wooden pier at dusk with a glowing lantern.',
      characters: ['maya'],
    },
    {
      id: 's2',
      durationSec: 5,
      set: 'harbor_pier',
      camera: 'medium',
      action: 'Maya waves to Eli as he walks up.',
      characters: ['maya', 'eli'],
      dialogue: [{ speaker: 'eli', line: 'You waited.' }],
    },
  ],
};

test('validateScript accepts a valid script', () => {
  const res = validateScript(VALID_SCRIPT);
  assert.equal(res.ok, true);
});

test('validateScript rejects invalid references and duplicate shot ids', () => {
  const bad = structuredClone(VALID_SCRIPT);
  bad.shots[1].id = 's1';
  bad.shots[1].dialogue = [{ speaker: 'ghost', line: 'Boo' }];
  const res = validateScript(bad);
  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.ok(res.errors.some((e) => e.includes('duplicated')));
    assert.ok(res.errors.some((e) => e.includes('ghost')));
  }
});

test('generateScript succeeds with mocked fetchImpl', async () => {
  const mockFetch = async () =>
    new Response(
      JSON.stringify({
        choices: [{ message: { content: JSON.stringify(VALID_SCRIPT) } }],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );

  const script = await generateScript('Two friends meet at a harbor pier at dusk.', {
    config: { baseUrl: 'https://mock.local/v1', apiKey: 'test-key', model: 'mock-model' },
    fetchImpl: mockFetch,
  });
  assert.equal(script.title, VALID_SCRIPT.title);
  assert.equal(script.shots.length, 2);
});

test('loadLlmConfig reports missing env vars when .env is absent', () => {
  const loaded = loadLlmConfig('/tmp/nonexistent-dir-phase4');
  assert.equal(loaded.config, undefined);
  assert.deepEqual(loaded.missing, ['LLM_BASE_URL', 'LLM_API_KEY', 'LLM_MODEL']);
});
