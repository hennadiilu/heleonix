import {
  BUILTIN_TAGS,
  COMPONENT_NAME_SEGMENT_SEPARATOR,
  COMPONENT_PROPERTY_SEPARATOR,
  CONVERTER_PIPE,
  DICTIONARY_REF_PREFIX,
  CONFIG_REF_PREFIX,
  CONTROL_WILDCARD,
  DEEP_CONTROL_WILDCARD,
  NAME_ATTRIBUTE,
  OVERRIDE_PROPERTY,
  PROPERTY_NAME_SEGMENT_SEPARATOR,
  getOverrideTarget,
} from "@heleonix/hx-language"
import type { MemberRole } from "@heleonix/hx-language"
import type { IXmlAttribute, IXmlScan, IXmlTag } from "@heleonix/hx-compiler-core"
import type { IComponentInfo, IMemberType } from "@heleonix/hx-analyzer"
import { CompletionItem, CompletionItemKind, Range, TextEdit } from "vscode-languageserver"
import { TextDocument } from "vscode-languageserver-textdocument"
import { createCompletionItem } from "../../lsp/createCompletionItem"
import { createReplaceRange } from "../../lsp/createReplaceRange"
import { completeEntryReference } from "../../references/completeEntryReference"
import type { ILanguageContext } from "../ILanguageContext"
import { extractDefinitionName } from "../jsonc/extractDefinitionName"
import { collectEventPaths } from "./collectEventPaths"
import { collectStateProperties } from "./collectStateProperties"
import { indexByName, getComponentSummary, getMemberSummary } from "./componentInfoLookup"
import { findStateScopeKey } from "./findStateScopeKey"
import { resolveControlTags } from "./resolveControlTags"
import { resolvePatternTargets } from "./resolvePatternTargets"

// XML tag/attribute names (allow `.`, `:`, `-`) - container syntax, not a bare
// Heleonix identifier; WORD_TAIL is the identifier word under the cursor.
const TAG = /<([A-Za-z_][\w.-]*)?$/
const NAME_CHAR = /[A-Za-z0-9_.:-]/

const TRIGGER_SUGGEST = { title: "", command: "editor.action.triggerSuggest" }

// Where a value is completed: the state scope it reads, the component whose
// template that is - none in an inline override's - and what the analyzer knows.
interface ISite {
  readonly key: string
  readonly component: string | undefined
  readonly context: ILanguageContext
  readonly registry: ReadonlyMap<string, IComponentInfo>
}

export function completeComponent(
  doc: TextDocument,
  offset: number,
  scan: IXmlScan,
  context: ILanguageContext,
): CompletionItem[] {
  const text = doc.getText()
  const before = text.slice(0, offset)
  const line = before.slice(before.lastIndexOf("\n") + 1)
  const registry = indexByName(context.components)
  const references = completeEntryReference(doc, offset, line, context.index)

  if (references) {
    return references
  }

  const valueAttr = findAttrValueAt(scan, offset)

  if (valueAttr !== undefined) {
    const { tag, attr, valueStart } = valueAttr
    const typed = text.slice(valueStart, offset)
    const key = findStateScopeKey(doc, scan, offset)
    const site: ISite = { key, component: key === extractDefinitionName(doc.uri) ? key : undefined, context, registry }

    // What static text names comes from the role its contract declares it with.
    const role = registry.get(tag.name)?.members.find((member) => member.name === attr.name)?.role

    if ((role === "eventPath" || role === "eventPattern") && attr.kind === "literal") {
      return completeHandledEvent(doc, offset, typed, valueStart, site, role === "eventPattern")
    }

    if ((role === "statePath" || role === "stateTarget" || role === "statePattern") && attr.kind === "literal") {
      return completePropertyPath(doc, offset, typed, valueStart, site, role === "statePattern")
    }

    // Inside a `target:Component` value the completions are component names.
    if (attr.name && getOverrideTarget(attr.name) !== undefined) {
      return completeOverrideValue(doc, offset, typed, context.components)
    }

    // Quoted text is a static string: there is no expression to complete in it.
    return attr.kind === "expression" ? completeStateValue(doc, offset, typed, valueStart, site) : []
  }

  const tag = TAG.exec(line)

  if (tag) {
    const range = createReplaceRange(doc, offset, (tag[1] ?? "").length)

    // Component tags (workspace and native alike) come from the analyzer; the
    // framework builtins it does not know as components are keywords.
    const items = context.components.map((info) =>
      createCompletionItem(info.name, CompletionItemKind.Class, range, getComponentSummary(info)),
    )

    for (const name of [...BUILTIN_TAGS].sort()) {
      if (!registry.has(name)) {
        items.push(createCompletionItem(name, CompletionItemKind.Keyword, range))
      }
    }

    return items
  }

  return completeTagProperty(doc, offset, before, text, scan, context, registry)
}

/**
 * Completes static text naming an event or a path in a component's own template, by the role a contract declares it
 * with - as a style qualifier's argument does: `@hx-on-raising(event: add:click)`.
 */
export function completeRoleText(
  doc: TextDocument,
  offset: number,
  typed: string,
  role: MemberRole,
  component: string,
  context: ILanguageContext,
): CompletionItem[] {
  const site: ISite = { key: component, component, context, registry: indexByName(context.components) }
  const valueStart = offset - typed.length

  if (role === "eventPath" || role === "eventPattern") {
    return completeHandledEvent(doc, offset, typed, valueStart, site, role === "eventPattern")
  }

  if (role === "statePath" || role === "stateTarget" || role === "statePattern") {
    return completePropertyPath(doc, offset, typed, valueStart, site, role === "statePattern")
  }

  return []
}

function findAttrValueAt(
  scan: IXmlScan,
  offset: number,
): { tag: IXmlTag; attr: IXmlAttribute; valueStart: number } | undefined {
  for (const tag of scan.tags) {
    if (tag.closing) {
      continue
    }

    for (const attr of tag.attrs) {
      if (attr.name === NAME_ATTRIBUTE || attr.valueStart === undefined) {
        continue
      }

      if (offset >= attr.valueStart && offset <= (attr.valueEnd ?? Number.MAX_SAFE_INTEGER)) {
        return { tag, attr, valueStart: attr.valueStart }
      }
    }
  }

  return undefined
}

function completeOverrideValue(
  doc: TextDocument,
  offset: number,
  typed: string,
  components: readonly IComponentInfo[],
): CompletionItem[] {
  const range = createReplaceRange(doc, offset, typed.trimStart().length)

  return components.map((info) =>
    createCompletionItem(info.name, CompletionItemKind.Class, range, getComponentSummary(info)),
  )
}

// An event as a binding in the template reads it: the template's own, or a
// control's after the path of names reaching it (`add:click`, `form.add:click`) -
// and, for a pattern, of tags and wildcards too (`form.Field:changed`, `**.button:click`).
function completeHandledEvent(
  doc: TextDocument,
  offset: number,
  typed: string,
  valueStart: number,
  site: ISite,
  isPattern = false,
): CompletionItem[] {
  const colon = typed.indexOf(COMPONENT_PROPERTY_SEPARATOR)
  const resolve = isPattern ? resolvePattern : resolveTargets

  if (colon >= 0) {
    const range = createReplaceRange(doc, offset, offset - (valueStart + colon + 1))

    return addEventItems([], resolve(site, typed.slice(0, colon)), site, range, true)
  }

  const dot = typed.lastIndexOf(COMPONENT_NAME_SEGMENT_SEPARATOR)
  const range = createReplaceRange(doc, offset, typed.length - dot - 1)
  const starts = dot >= 0 ? resolve(site, typed.slice(0, dot)) : new Set([site.key])
  const items = collectControls(site, starts)
    .filter((control) => hasEvents(site, resolveControlTags(site.context.controls, starts, [control])))
    .map((control) => createControlPathItem(control, range))

  if (isPattern) {
    addPatternItems(items, site, starts, range, (tag) => hasEvents(site, new Set([tag])))
  }

  return dot >= 0 ? items : addEventItems(items, site.component ? [site.component] : [], site, range, true)
}

// A property as a binding in the template reads it: the template's own, or a
// control's after the path of names reaching it (`card:title`, `form.card:title`).
function completePropertyPath(
  doc: TextDocument,
  offset: number,
  typed: string,
  valueStart: number,
  site: ISite,
  isPattern = false,
): CompletionItem[] {
  const colon = typed.indexOf(COMPONENT_PROPERTY_SEPARATOR)
  const resolve = isPattern ? resolvePattern : resolveTargets

  if (colon >= 0) {
    const range = createReplaceRange(doc, offset, offset - (valueStart + colon + 1))
    const targets = resolve(site, typed.slice(0, colon))
    const items = buildPropertyItems(site, targets, range)

    return isPattern && targets.has(site.key) ? [...buildSlotItems(site, range), ...items] : items
  }

  const dot = typed.lastIndexOf(COMPONENT_NAME_SEGMENT_SEPARATOR)
  const range = createReplaceRange(doc, offset, typed.length - dot - 1)
  const starts = dot >= 0 ? resolve(site, typed.slice(0, dot)) : new Set([site.key])
  const items = collectControls(site, starts).map((control) => createControlPathItem(control, range))

  if (isPattern) {
    addPatternItems(items, site, starts, range, () => true)
  }

  if (dot >= 0) {
    return [...buildStateMemberItems(site, typed.slice(0, dot), range), ...items]
  }

  return [...buildSlotItems(site, range), ...items]
}

// The tags of what a pattern's controls reach at the next level, completed with
// the separator their events or properties follow, and the wildcards.
function addPatternItems(
  items: CompletionItem[],
  site: ISite,
  starts: ReadonlySet<string>,
  range: Range,
  isLeading: (tag: string) => boolean,
): void {
  const labels = new Set(items.map((item) => item.label))
  const tags = new Set<string>()

  for (const key of starts) {
    for (const tag of site.context.tags.get(key) ?? []) {
      tags.add(tag)
    }
  }

  for (const tag of [...tags].sort()) {
    if (!labels.has(tag) && isLeading(tag)) {
      items.push({
        ...createCompletionItem(tag, CompletionItemKind.Class, range),
        textEdit: TextEdit.replace(range, `${tag}${COMPONENT_PROPERTY_SEPARATOR}`),
        command: TRIGGER_SUGGEST,
      })
    }
  }

  for (const wildcard of [CONTROL_WILDCARD, DEEP_CONTROL_WILDCARD]) {
    items.push(createCompletionItem(wildcard, CompletionItemKind.Operator, range))
  }
}

// A control leads somewhere when it raises an event or one of its own controls does.
function hasEvents(site: ISite, components: ReadonlySet<string>, seen = new Set<string>()): boolean {
  for (const component of components) {
    if (seen.has(component)) {
      continue
    }

    seen.add(component)

    if ((site.registry.get(component)?.events.length ?? 0) > 0) {
      return true
    }

    for (const tags of site.context.controls.get(component)?.values() ?? []) {
      if (hasEvents(site, new Set(tags), seen)) {
        return true
      }
    }
  }

  return false
}

// A control is completed with the separator its events or properties follow,
// and the completion goes on to offer them.
function createControlPathItem(control: string, range: Range): CompletionItem {
  return {
    ...createCompletionItem(control, CompletionItemKind.Variable, range),
    textEdit: TextEdit.replace(range, `${control}${COMPONENT_PROPERTY_SEPARATOR}`),
    command: TRIGGER_SUGGEST,
  }
}

function completeStateValue(
  doc: TextDocument,
  offset: number,
  typed: string,
  valueStart: number,
  site: ISite,
): CompletionItem[] {
  const lead = typed.trimStart().charAt(0)

  if (lead === DICTIONARY_REF_PREFIX || lead === CONFIG_REF_PREFIX || typed.includes(CONVERTER_PIPE)) {
    return []
  }

  const colon = typed.indexOf(COMPONENT_PROPERTY_SEPARATOR)

  if (colon >= 0) {
    const targets = resolveTargets(site, typed.slice(0, colon))
    const range = createReplaceRange(doc, offset, offset - (valueStart + colon + 1))

    return addEventItems(buildPropertyItems(site, targets, range), targets, site, range)
  }

  const path = typed.trimStart()
  const dot = path.lastIndexOf(PROPERTY_NAME_SEGMENT_SEPARATOR)

  if (dot >= 0) {
    return buildStateMemberItems(site, path.slice(0, dot), createReplaceRange(doc, offset, path.length - dot - 1))
  }

  const range = createReplaceRange(doc, offset, path.length)
  const items = buildSlotItems(site, range)

  for (const control of collectControls(site, [site.key])) {
    items.push(createCompletionItem(control, CompletionItemKind.Variable, range))
  }

  return addEventItems(items, site.component ? [site.component] : [], site, range)
}

function completeTagProperty(
  doc: TextDocument,
  offset: number,
  before: string,
  text: string,
  scan: IXmlScan,
  context: ILanguageContext,
  registry: ReadonlyMap<string, IComponentInfo>,
): CompletionItem[] {
  const lt = before.lastIndexOf("<")
  const gt = before.lastIndexOf(">")

  // Only inside an open start tag (not after it closed, not a closing/comment tag).
  if (lt < 0 || lt < gt || !/[A-Za-z]/.test(text.charAt(lt + 1))) {
    return []
  }

  let i = lt + 1

  while (i < text.length && NAME_CHAR.test(text.charAt(i))) {
    i++
  }

  const tagName = text.slice(lt + 1, i)
  const site: ISite = { key: tagName, component: tagName, context, registry }

  // The attribute-name token under the cursor (may carry a `ctrl:` qualifier).
  let tokenStart = offset

  while (tokenStart > lt + 1 && NAME_CHAR.test(text.charAt(tokenStart - 1))) {
    tokenStart--
  }

  const token = text.slice(tokenStart, offset)
  const colon = token.indexOf(COMPONENT_PROPERTY_SEPARATOR)

  if (colon >= 0) {
    const targets = resolveTargets(site, token.slice(0, colon))
    const range = createReplaceRange(doc, offset, offset - (tokenStart + colon + 1))
    const items = buildMemberItems(registry, targets, range)

    // `target:Component` overrides the component at that target.
    items.push(createCompletionItem(OVERRIDE_PROPERTY, CompletionItemKind.Keyword, range))

    return addEventItems(items, targets, site, range)
  }

  const range = createReplaceRange(doc, offset, token.length)
  const items = buildMemberItems(registry, [tagName], range)

  for (const param of findActionParams(scan, lt, tagName, registry, context)) {
    if (!items.some((item) => item.label === param.name)) {
      items.push(createCompletionItem(param.name, CompletionItemKind.Property, range, getMemberSummary(param)))
    }
  }

  for (const control of collectControls(site, [tagName])) {
    items.push(createCompletionItem(control, CompletionItemKind.Variable, range))
  }

  items.push(createCompletionItem(NAME_ATTRIBUTE, CompletionItemKind.Property, range))

  return addEventItems(items, [tagName], site, range)
}

// The events a component raises - those its contract declares and those its
// template raises, with their payload fields unless only the events are wanted -
// completed as captures or reads of an event, or as the event a handler handles.
function addEventItems(
  items: CompletionItem[],
  components: Iterable<string>,
  site: ISite,
  range: Range,
  isEventOnly = false,
): CompletionItem[] {
  const labels = new Set(items.map((item) => item.label))

  for (const component of components) {
    const events = new Map(site.registry.get(component)?.events.map((event) => [event.name, event]))

    for (const path of collectEventPaths(component, site.registry, isEventOnly)) {
      if (!labels.has(path)) {
        labels.add(path)
        items.push(createCompletionItem(path, CompletionItemKind.Event, range, getMemberSummary(events.get(path))))
      }
    }
  }

  return items
}

// The parameters of the action a tag's `ActionName` property names as static text.
function findActionParams(
  scan: IXmlScan,
  tagStart: number,
  tagName: string,
  registry: ReadonlyMap<string, IComponentInfo>,
  context: ILanguageContext,
): readonly IMemberType[] {
  const member = registry.get(tagName)?.members.find((candidate) => candidate.role === "actionName")
  const tag = scan.tags.find((candidate) => !candidate.closing && candidate.nameStart === tagStart + 1)
  const name = member
    ? tag?.attrs.find((attr) => attr.name === member.name && attr.kind === "literal")?.value
    : undefined

  return context.actions.find((action) => action.name === name)?.params ?? []
}

function buildMemberItems(
  registry: ReadonlyMap<string, IComponentInfo>,
  tags: Iterable<string>,
  range: Range,
): CompletionItem[] {
  const items: CompletionItem[] = []
  const seen = new Set<string>()

  for (const tag of tags) {
    const info = registry.get(tag)
    const events = new Set(info?.events.map((event) => event.name))

    for (const member of info?.members ?? []) {
      if (!seen.has(member.name) && !events.has(member.name)) {
        seen.add(member.name)
        items.push(createCompletionItem(member.name, CompletionItemKind.Property, range, getMemberSummary(member)))
      }
    }
  }

  return items
}

function resolveTargets(site: ISite, prefix: string): Set<string> {
  return resolveControlTags(
    site.context.controls,
    [site.key],
    prefix.split(COMPONENT_NAME_SEGMENT_SEPARATOR).filter(Boolean),
  )
}

function resolvePattern(site: ISite, prefix: string): Set<string> {
  return resolvePatternTargets(site.context, [site.key], prefix.split(COMPONENT_NAME_SEGMENT_SEPARATOR).filter(Boolean))
}

function collectControls(site: ISite, keys: Iterable<string>): string[] {
  const controls = new Set<string>()

  for (const key of keys) {
    for (const control of site.context.controls.get(key)?.keys() ?? []) {
      controls.add(control)
    }
  }

  return [...controls].sort()
}

function buildPropertyItems(site: ISite, components: Iterable<string>, range: Range): CompletionItem[] {
  const properties = new Set<string>()

  for (const component of components) {
    for (const property of collectStateProperties(component, site.context.scopes, site.registry)) {
      properties.add(property)
    }
  }

  return [...properties].sort().map((name) => createCompletionItem(name, CompletionItemKind.Field, range))
}

// The scope's own state, typed by the analyzer.
function buildSlotItems(site: ISite, range: Range): CompletionItem[] {
  return (site.context.scopes.get(site.key) ?? []).map((slot) =>
    createCompletionItem(slot.name, CompletionItemKind.Field, range, slot.docs),
  )
}

// The members of the state a path reads, as its type has them.
function buildStateMemberItems(site: ISite, path: string, range: Range): CompletionItem[] {
  const type = site.context.typeStatePath(site.key, path)?.type

  if (!type) {
    return []
  }

  const items = (type.members ?? []).map((member) =>
    createCompletionItem(member.name, CompletionItemKind.Field, range, getMemberSummary(member)),
  )

  if (type.kind === "array" || type.kind === "string" || type.kind === "enum") {
    items.push(createCompletionItem("length", CompletionItemKind.Field, range))
  }

  return items
}
