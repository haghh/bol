// The language models behind the API-key engines, through the Vercel AI SDK.

import { createAnthropic } from '@ai-sdk/anthropic'
import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { createOpenAI } from '@ai-sdk/openai'
import type { LanguageModelV4 } from '@ai-sdk/provider'
import { KEY_ENV, type KeyProvider } from './secrets'

/** Used when Settings.model is null. Top models, as the original insists on; change them in settings.json. */
export const DEFAULT_MODELS: Record<KeyProvider, string> = {
	anthropic: 'claude-opus-5-5',
	openai: 'gpt-5.6',
	gemini: 'gemini-pro-latest',
	nvidia: 'moonshotai/kimi-k3.1-pro',
}

export const PROVIDER_NAMES: Record<KeyProvider, string> = {
	anthropic: 'Anthropic',
	openai: 'OpenAI',
	gemini: 'Google Gemini',
	nvidia: 'NVIDIA',
}

export const NVIDIA_BASE_URL = 'https://integrate.api.nvidia.com/v1'

export function makeModel({
	provider,
	model,
	apiKey,
}: {
	provider: KeyProvider
	model: string | null
	apiKey: string
}): LanguageModelV4 {
	const id = model ?? DEFAULT_MODELS[provider]
	switch (provider) {
		case 'anthropic':
			return createAnthropic({ apiKey })(id)
		case 'openai':
			return createOpenAI({ apiKey })(id)
		case 'gemini':
			return createGoogleGenerativeAI({ apiKey })(id)
		case 'nvidia':
			// NVIDIA's hosted models (build.nvidia.com) speak OpenAI's Chat Completions API.
			return createOpenAI({ apiKey, baseURL: NVIDIA_BASE_URL, name: 'nvidia' }).chat(id)
	}
}

export function missingKeyMessage({ provider }: { provider: KeyProvider }): string {
	return `There's no ${PROVIDER_NAMES[provider]} API key yet. Paste one in the gear menu of the voice bar, or set ${KEY_ENV[provider]}.`
}
