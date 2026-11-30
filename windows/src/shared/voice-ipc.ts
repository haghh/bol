// What the voice bar and the main process say to each other about voice. The provider contracts are in
// voice.ts; this file is the plumbing and the option tables the Settings panel is drawn from.

import type { Settings } from './settings'
import type { SttProviderId, TtsProviderId } from './voice'

/** API keys Bol can hold. Values never travel to the renderer, only whether one is set. */
export const KEY_NAMES = ['gemini', 'gemini2', 'nvidia', 'anthropic', 'openai', 'deepgram', 'elevenlabs', 'google'] as const
export type KeyName = (typeof KEY_NAMES)[number]
export type KeyStatus = Record<KeyName, boolean>

export const KEY_LABELS: Record<KeyName, string> = {
	gemini: 'Gemini key 1',
	gemini2: 'Gemini key 2',
	nvidia: 'NVIDIA key',
	anthropic: 'Anthropic key',
	openai: 'OpenAI key',
	deepgram: 'Deepgram key',
	elevenlabs: 'ElevenLabs key',
	google: 'Google Cloud key',
}

export type ProviderOption<Id extends string> = { id: Id; label: string; key: KeyName | null; hint: string }

/** The brain: Claude Code on your subscription, or a model on one of your API keys. */
export const BACKEND_OPTIONS: ProviderOption<Settings['backend']>[] = [
	{ id: 'claude-code', label: 'Claude Code (your subscription)', key: null, hint: 'Uses the Claude Code you installed and signed in to.' },
	{ id: 'gemini', label: 'Gemini', key: 'gemini', hint: 'Uses your Gemini keys, switching to key 2 when key 1 runs out.' },
	{ id: 'nvidia', label: 'NVIDIA (build.nvidia.com)', key: 'nvidia', hint: 'Needs an NVIDIA API key from build.nvidia.com. Model: Kimi K3.1 Pro unless settings.json says otherwise.' },
	{ id: 'anthropic', label: 'Anthropic API', key: 'anthropic', hint: 'Needs an Anthropic API key.' },
	{ id: 'openai', label: 'OpenAI API', key: 'openai', hint: 'Needs an OpenAI API key.' },
]

/** Quicker models per brain, for the gear menu's Speed choice; null is the brain's default (its best model). */
export const SPEED_OPTIONS: Partial<Record<Settings['backend'], { model: string | null; label: string }[]>> = {
	'claude-code': [
		{ model: null, label: 'Best (Claude Code default)' },
		{ model: 'sonnet', label: 'Faster (Sonnet)' },
		{ model: 'haiku', label: 'Fastest (Haiku)' },
	],
	gemini: [
		{ model: null, label: 'Best (Gemini Pro)' },
		{ model: 'gemini-flash-latest', label: 'Faster (Gemini Flash)' },
		{ model: 'gemini-flash-lite-latest', label: 'Fastest (Gemini Flash Lite)' },
	],
	anthropic: [
		{ model: null, label: 'Best (Opus)' },
		{ model: 'claude-sonnet-5-5', label: 'Faster (Sonnet)' },
		{ model: 'claude-haiku-5-5', label: 'Fastest (Haiku)' },
	],
	nvidia: [
		{ model: null, label: 'Best (Kimi K3.1 Pro)' },
		{ model: 'nvidia/nemotron-3.5-lightning-30b-a3b', label: 'Fastest (Nemotron Lightning)' },
	],
}

export const STT_OPTIONS: ProviderOption<SttProviderId>[] = [
	{ id: 'whisper-local', label: 'Whisper (local, offline)', key: null, hint: 'Free. Downloads a model on first use.' },
	{ id: 'gemini', label: 'Gemini', key: 'gemini', hint: 'Uses your Gemini keys, switching to key 2 when key 1 runs out.' },
	{ id: 'openai', label: 'OpenAI transcription', key: 'openai', hint: 'Needs an OpenAI API key.' },
	{ id: 'deepgram', label: 'Deepgram', key: 'deepgram', hint: 'Needs a Deepgram API key.' },
]

export const TTS_OPTIONS: ProviderOption<TtsProviderId>[] = [
	{ id: 'windows', label: 'Windows voices', key: null, hint: 'Free, built in, no setup.' },
	{ id: 'piper', label: 'Piper (local)', key: null, hint: 'Free. Downloads a voice on first use.' },
	{ id: 'gemini', label: 'Gemini voices', key: 'gemini', hint: 'Uses your Gemini keys, switching to key 2 when key 1 runs out.' },
	{ id: 'openai', label: 'OpenAI voices', key: 'openai', hint: 'Needs an OpenAI API key.' },
	{ id: 'elevenlabs', label: 'ElevenLabs', key: 'elevenlabs', hint: 'Needs an ElevenLabs API key.' },
	{ id: 'google', label: 'Google Cloud voices', key: 'google', hint: 'Needs a Google Cloud API key. 1M characters a month free on Chirp 3 HD.' },
]

/** Push-to-talk, as the main process reports it to the bar. */
export type PushToTalk = 'start' | 'stop' | 'cancel'

/** Everything the main process pushes to the voice bar about voice, on one channel. */
export type VoiceEvent =
	| { type: 'ptt'; action: PushToTalk }
	| { type: 'speaking'; isSpeaking: boolean }
	/** A progress note, e.g. "Downloading the speech model". Not an error. */
	| { type: 'notice'; text: string }
	/** A short, human message: no mic, bad key, no network. */
	| { type: 'error'; text: string }
	/** Play this WAV and answer with `played` when it ends. */
	| { type: 'play'; id: number; wav: Uint8Array }
	| { type: 'stopPlayback' }

export type TranscribeReply = { ok: true; text: string } | { ok: false; error: string }
export type VoicesReply = { ok: true; voices: { id: string; name: string }[] } | { ok: false; error: string }
export type SimpleReply = { ok: true } | { ok: false; error: string }
