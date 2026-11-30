// Records one push-to-talk clip from the microphone, in the bar window (it owns the mic through getUserMedia).
// The mic is opened when the key goes down and released when it comes up, so nothing listens in between.
// MediaRecorder captures; on stop the clip is decoded and resampled to 16 kHz mono PCM, which is what Whisper
// wants and what the main process hands to every provider (see shared/voice.ts).

import type { AudioClip } from '../shared/voice'

const TARGET_RATE = 16_000
/** Longest single recording; a stuck key shouldn't fill memory. */
export const MAX_RECORDING_MS = 120_000

/** A short sentence for the voice bar from a getUserMedia failure. */
export function micErrorMessage(e: unknown): string {
	const name = e instanceof DOMException || e instanceof Error ? e.name : ''
	if (name === 'NotFoundError' || name === 'OverconstrainedError' || name === 'DevicesNotFoundError') return 'No microphone found. Plug one in and try again.'
	if (name === 'NotAllowedError' || name === 'SecurityError') return 'Microphone access is blocked. Allow it in Windows Settings > Privacy > Microphone.'
	if (name === 'NotReadableError' || name === 'AbortError') return 'The microphone is busy in another app.'
	return "Couldn't use the microphone."
}

export type Recorder = {
	/** Opens the mic and starts recording. Rejects with the getUserMedia error. */
	start: () => Promise<void>
	/** Ends the recording and returns the clip, or null if nothing was recorded. */
	stop: () => Promise<AudioClip | null>
	/** Ends the recording and throws it away. */
	cancel: () => void
}

/** Opens a microphone: the chosen one, or Windows' default if it's gone (unplugged, renamed). */
export async function openMic({ deviceId }: { deviceId: string | null }): Promise<MediaStream> {
	const audio = { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true }
	if (deviceId != null) {
		try {
			return await navigator.mediaDevices.getUserMedia({ audio: { ...audio, deviceId: { exact: deviceId } } })
		} catch (e) {
			const name = e instanceof DOMException ? e.name : ''
			if (name !== 'OverconstrainedError' && name !== 'NotFoundError') throw e
		}
	}
	return navigator.mediaDevices.getUserMedia({ audio })
}

/**
 * The microphones Windows offers right now. Names only show once the mic has been allowed. Bluetooth headsets
 * (AirPods and the like) show up as a "Hands-Free" input only while connected for calls, and Windows often
 * makes them the communications device rather than the default, so that entry is offered too.
 */
export async function listMics(): Promise<{ id: string; name: string }[]> {
	const devices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput')
	const named = (d: MediaDeviceInfo, i: number) => (d.label !== '' ? d.label : `Microphone ${i + 1}`)
	const comms = devices.find((d) => d.deviceId === 'communications')
	return [
		...(comms != null ? [{ id: 'communications', name: `Windows call mic (${named(comms, 0).replace(/^Communications - /, '')})` }] : []),
		...devices.filter((d) => d.deviceId !== 'default' && d.deviceId !== 'communications').map((d, i) => ({ id: d.deviceId, name: named(d, i) })),
	]
}

/** Calls `onChange` when a microphone is plugged in, paired or removed. Returns a function that stops it. */
export function watchMics(onChange: () => void): () => void {
	navigator.mediaDevices.addEventListener('devicechange', onChange)
	return () => navigator.mediaDevices.removeEventListener('devicechange', onChange)
}

/** Listens for `ms` and reports the level (0 to 1) as it goes; resolves with the loudest level heard. */
export async function testMic({ deviceId, ms, onLevel }: { deviceId: string | null; ms: number; onLevel: (level: number) => void }): Promise<number> {
	const stream = await openMic({ deviceId })
	const ctx = new AudioContext()
	try {
		const analyser = ctx.createAnalyser()
		analyser.fftSize = 1024
		ctx.createMediaStreamSource(stream).connect(analyser)
		const data = new Float32Array(analyser.fftSize)
		let loudest = 0
		const until = Date.now() + ms
		while (Date.now() < until) {
			await new Promise((r) => setTimeout(r, 50))
			analyser.getFloatTimeDomainData(data)
			let peak = 0
			for (const v of data) peak = Math.max(peak, Math.abs(v))
			loudest = Math.max(loudest, peak)
			onLevel(peak)
		}
		return loudest
	} finally {
		stream.getTracks().forEach((t) => t.stop())
		void ctx.close()
	}
}

export function createRecorder({ onLimit, getDeviceId }: { onLimit: () => void; getDeviceId: () => string | null }): Recorder {
	let stream: MediaStream | null = null
	let recorder: MediaRecorder | null = null
	let chunks: Blob[] = []
	let limitTimer: ReturnType<typeof setTimeout> | null = null

	function release() {
		if (limitTimer != null) clearTimeout(limitTimer)
		limitTimer = null
		stream?.getTracks().forEach((t) => t.stop())
		stream = null
		recorder = null
	}

	async function toClip({ blob }: { blob: Blob }): Promise<AudioClip | null> {
		if (blob.size === 0) return null
		const ctx = new AudioContext()
		try {
			const decoded = await ctx.decodeAudioData(await blob.arrayBuffer())
			const frames = Math.max(1, Math.ceil(decoded.duration * TARGET_RATE))
			const offline = new OfflineAudioContext(1, frames, TARGET_RATE)
			const source = offline.createBufferSource()
			source.buffer = decoded // downmixed to mono and resampled by the offline context
			source.connect(offline.destination)
			source.start()
			const rendered = await offline.startRendering()
			const floats = rendered.getChannelData(0)
			const pcm16 = new Int16Array(floats.length)
			for (let i = 0; i < floats.length; i++) pcm16[i] = Math.round(Math.max(-1, Math.min(1, floats[i] ?? 0)) * 32767)
			return { pcm16, sampleRate: TARGET_RATE }
		} finally {
			void ctx.close()
		}
	}

	return {
		async start() {
			stream = await openMic({ deviceId: getDeviceId() })
			chunks = []
			recorder = new MediaRecorder(stream)
			recorder.ondataavailable = (e) => chunks.push(e.data)
			recorder.start()
			limitTimer = setTimeout(onLimit, MAX_RECORDING_MS)
		},
		stop() {
			const rec = recorder
			if (rec == null || rec.state === 'inactive') {
				release()
				return Promise.resolve(null)
			}
			return new Promise<AudioClip | null>((resolve, reject) => {
				rec.onstop = () => {
					const blob = new Blob(chunks, { type: rec.mimeType })
					chunks = []
					release()
					toClip({ blob }).then(resolve, reject)
				}
				rec.stop()
			})
		},
		cancel() {
			if (recorder != null && recorder.state !== 'inactive') recorder.onstop = null
			if (recorder != null && recorder.state !== 'inactive') recorder.stop()
			chunks = []
			release()
		},
	}
}
