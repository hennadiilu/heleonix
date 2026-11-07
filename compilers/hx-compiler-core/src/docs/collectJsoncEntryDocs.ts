import type { IDocs } from "@heleonix/hx-language"
import { IJsoncComment } from "../jsonc/IJsoncComment"
import { IJsoncEntry } from "../jsonc/IJsoncEntry"
import { findDocCommentBefore } from "./findDocCommentBefore"

export function collectJsoncEntryDocs(
  entries: readonly IJsoncEntry[],
  comments: readonly IJsoncComment[],
  body: string,
): Record<string, IDocs> | undefined {
  let result: Record<string, IDocs> | undefined

  for (const entry of entries) {
    const docs = findDocCommentBefore(comments, entry.keyStart, body)

    if (docs) {
      ;(result ??= {})[entry.key] = docs
    }
  }

  return result
}
