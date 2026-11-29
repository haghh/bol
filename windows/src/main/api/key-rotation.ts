// Several API keys for one provider, used in turn: when the key in use runs out of credit or quota (or is
// refused), the same model call is retried at once with the next key, wrapping round to the first. The keys
// themselves are never logged, only their position ("key 2 of 3").

import type { LanguageModelV4, LanguageModelV4CallOptions } from '@ai-sdk/provider'
import { log } from '../brain/protocol'
import { logAction } from '../brain/safety'

export type Rotation = { from: number; to: number; count: number; reason: string }

/** Words providers use when a key is out of credit, over quota, disabled or wrong. */
const KEY_TROUBLE = /quota|exhausted|billing|credit|insufficient|rate.?limit|api.?key|expired|suspended|permission.?denied/i

/** Why another key might succeed where this one failed, or null when the failure isn't about the key. */
export function rotationReason({ error }: { error: unknown }): string | null {
	const e = error as { statusCode?: number; responseBody?: string; message?: string } | null
	const status = e?.statusCode
	const text = `${e?.responseBody ?? ''} ${e?.message ?? ''}`
	if (status === 429) return 'quota or rate limit (429)'
	if (status === 402) return 'out of credit (402)'
	if (status === 401 || status === 403) return `key refused (${status})`
	if (status === 400 && KEY_TROUBLE.test(text)) return 'key problem (400)'
	return null
}

/** Which key each ring is on, so a spent key isn't retried first on every call. */
const positions = new Map<string, number>()

/**
 * Runs `run` with the key the ring is on; when that key is out of credit or quota (or refused), tries the
 * next one at once, wrapping round after the last. Stays on whichever key last worked. Throws the last error
 * when every key failed, or at once for an error that another key wouldn't fix.
 */
export async function withKeyRotation<T>({
	ring,
	count,
	run,
	onRotate,
	signal,
}: {
	/** One ring per set of keys, e.g. "gemini". */
	ring: string
	count: number
	run: (index: number) => PromiseLike<T>
	onRotate: (rotation: Rotation) => void
	signal?: AbortSignal
}): Promise<T> {
	let lastError: unknown
	for (let tried = 0; tried < Math.max(1, count); tried++) {
		const index = (positions.get(ring) ?? 0) % Math.max(1, count)
		try {
			return await run(index)
		} catch (error) {
			lastError = error
			const reason = rotationReason({ error })
			if (reason == null || count < 2 || signal?.aborted === true) throw error
			const next = (index + 1) % count
			positions.set(ring, next)
			onRotate({ from: index + 1, to: next + 1, count, reason })
		}
	}
	throw lastError
}

/** One model that spreads calls over `models` (the same model, one per key), with withKeyRotation. */
export function rotatingModel({
	ring,
	models,
	onRotate,
}: {
	ring: string
	models: LanguageModelV4[]
	onRotate: (rotation: Rotation) => void
}): LanguageModelV4 {
	const first = models[0]
	if (first == null) throw new Error('rotatingModel needs at least one model')
	if (models.length === 1) return first
	const pick = (index: number) => models[index] as LanguageModelV4
	return {
		specificationVersion: 'v4',
		provider: first.provider,
		modelId: first.modelId,
		get supportedUrls() {
			return pick((positions.get(ring) ?? 0) % models.length).supportedUrls
		},
		doGenerate: (options: LanguageModelV4CallOptions) =>
			withKeyRotation({ ring, count: models.length, run: (i) => pick(i).doGenerate(options), onRotate, signal: options.abortSignal }),
		doStream: (options: LanguageModelV4CallOptions) =>
			withKeyRotation({ ring, count: models.length, run: (i) => pick(i).doStream(options), onRotate, signal: options.abortSignal }),
	}
}

/** Logs a switch (never the keys, only their positions) to Bol's log and the action log. */
export function reportRotation({ ring, rotation }: { ring: string; rotation: Rotation }) {
	const msg = `${ring}: key ${rotation.from} of ${rotation.count} failed (${rotation.reason}); switching to key ${rotation.to}`
	log({ msg })
	void logAction({ event: 'api-key-rotated', provider: ring, from: rotation.from, to: rotation.to, count: rotation.count, reason: rotation.reason })
}

/** Keys pasted together (commas, spaces or new lines between them), without blanks or repeats. */
export function splitKeys({ text }: { text: string }): string[] {
	return [...new Set(text.split(/[\s,;]+/).filter((k) => k !== ''))]
}
