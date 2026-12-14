import { ReferenceType } from "@heleonix/hx-language"

export const REFERENCE_MESSAGES = {
  unusedEntry: (kind: ReferenceType, name: string, entry: string) =>
    `Entry '${entry}' in ${kind} '${name}' is not referenced anywhere.`,
} as const
