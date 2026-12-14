import { EXT_DICTIONARY } from "@heleonix/hx-language"

export const DICTIONARY_MESSAGES = {
  notObject: `A dictionary (*${EXT_DICTIONARY}) must be a flat object of string values.`,
  nested: `Dictionary (*${EXT_DICTIONARY}) values must be strings; nested objects/arrays are not allowed.`,
  nonString: `Dictionary (*${EXT_DICTIONARY}) values must be strings.`,
} as const
