import assert from 'node:assert/strict'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

// The rotation log goes to ~/.bol/actions.jsonl: point home at a scratch folder first.
process.env.HOME = await mkdtemp(join(tmpdir(), 'bol-test-'))
process.env.USERPROFILE = process.env.HOME

const { APICallError } = await import('ai')
const { MockLanguageModelV4 } = await import('ai/test')
const { rotatingModel, rotationReason, splitKeys, withKeyRotation } = await import('./key-rotation')

const apiError = (statusCode: number, responseBody = '') =>
	new APICallError({ message: `HTTP ${statusCode}`, url: 'https://example.test', requestBodyValues: {}, statusCode, responseBody })

test('rotationReason: quota, credit and key errors rotate; others do not', () => {
	assert.ok(rotationReason({ error: apiError(429, '{"error":{"status":"RESOURCE_EXHAUSTED"}}') }))
	assert.ok(rotationReason({ error: apiError(403) }))
	assert.ok(rotationReason({ error: apiError(400, 'API key expired. Please renew the API key.') }))
	assert.equal(rotationReason({ error: apiError(400, 'Invalid JSON payload') }), null)
	assert.equal(rotationReason({ error: apiError(500) }), null)
	assert.equal(rotationReason({ error: new Error('socket hang up') }), null)
})

test('withKeyRotation: moves to the next key on quota, stays there, and loops back to the first', async () => {
	const rotations: string[] = []
	const spent = new Set([0])
	const run = (i: number) => (spent.has(i) ? Promise.reject(apiError(429)) : Promise.resolve(`key ${i + 1}`))
	const go = () => withKeyRotation({ ring: 'loop', count: 2, run, onRotate: (r) => void rotations.push(`${r.from}->${r.to}`) })

	assert.equal(await go(), 'key 2')
	assert.equal(await go(), 'key 2') // stays on the key that works
	spent.clear()
	spent.add(1) // key 2 runs out, key 1 has credit again
	assert.equal(await go(), 'key 1')
	assert.deepEqual(rotations, ['1->2', '2->1'])

	spent.add(0) // both spent: each tried once, then the error comes through
	await assert.rejects(go(), (e: unknown) => (e as { statusCode?: number }).statusCode === 429)
	assert.deepEqual(rotations, ['1->2', '2->1', '1->2', '2->1'])
})

test('withKeyRotation: an error another key would not fix is thrown at once', async () => {
	let calls = 0
	const run = () => {
		calls++
		return Promise.reject(apiError(500))
	}
	await assert.rejects(withKeyRotation({ ring: 'no-rotate', count: 3, run, onRotate: () => assert.fail('rotated') }))
	assert.equal(calls, 1)
})

test('rotatingModel: a 429 from the first key is answered by the second, inside one model call', async () => {
	const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } }
	const ok = new MockLanguageModelV4({
		doGenerate: { content: [{ type: 'text', text: 'hi' }], finishReason: { unified: 'stop', raw: 'stop' }, usage, warnings: [] },
	})
	const spent = new MockLanguageModelV4({ doGenerate: async () => Promise.reject(apiError(429)) })
	const rotations: number[] = []
	const model = rotatingModel({ ring: 'model', models: [spent, ok], onRotate: (r) => void rotations.push(r.to) })
	const result = await model.doGenerate({ prompt: [{ role: 'user', content: [{ type: 'text', text: 'hello' }] }] })
	assert.deepEqual(result.content, [{ type: 'text', text: 'hi' }])
	assert.deepEqual(rotations, [2])
})

test('splitKeys: commas, spaces and new lines; no blanks or repeats', () => {
	assert.deepEqual(splitKeys({ text: ' AIza1, AIza2\nAIza1 ,, ' }), ['AIza1', 'AIza2'])
	assert.deepEqual(splitKeys({ text: '' }), [])
})
