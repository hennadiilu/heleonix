import { parseDocComment } from "@heleonix/hx-language"
import type { IDocs } from "@heleonix/hx-language"
import { formatTypeFact } from "@heleonix/hx-analyzer"
import type { IComponentInfo, IMemberType } from "@heleonix/hx-analyzer"

export function indexByName(components: readonly IComponentInfo[]): Map<string, IComponentInfo> {
  return new Map(components.map((info) => [info.name, info]))
}

export function findMember(
  index: ReadonlyMap<string, IComponentInfo>,
  tag: string,
  member: string,
): IMemberType | undefined {
  return index.get(tag)?.members.find((entry) => entry.name === member)
}

export function getComponentSummary(info: IComponentInfo | undefined): string | undefined {
  return info?.docs ? parseDocComment(info.docs)?.summary : undefined
}

export function getComponentDocs(info: IComponentInfo | undefined): IDocs | undefined {
  return info?.docs ? parseDocComment(info.docs) : undefined
}

export function getMemberSummary(member: IMemberType | undefined): string | undefined {
  const docs = member?.docs?.replace(/^\*\s*/, "").trim()

  return docs || undefined
}

export function formatMemberType(member: IMemberType): string {
  return formatTypeFact(member)
}
