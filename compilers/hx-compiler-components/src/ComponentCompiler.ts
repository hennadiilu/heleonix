import {
  XmlCompiler,
  ICompilerOptions,
  INodeLocation,
  ISourceSpan,
  IXmlAttributeValue,
  IXmlElement,
  IXmlNode,
  IXmlText,
  splitFrontmatter,
  type IFrontmatterDocument,
} from "@heleonix/hx-compiler-core"
import {
  COMPONENT_NAME_SEGMENT_SEPARATOR,
  CONTENT_TAG,
  IDENTIFIER_PATTERN,
  NAME_ATTRIBUTE,
  ROOT_TAG,
  getOverrideTarget,
  isBindingExpression,
  parseBindingExpression,
  parseDocComment,
  parseSoleExpression,
  createStringLiteralExpression,
  type IBindingExpression,
  type IComponentHeader,
  type IComponentOverride,
  type IDocs,
  type IDocsEntry,
  type Kind,
} from "@heleonix/hx-language"
import type { IComponentDefinition, IComponentProperty, IComponentUsage } from "@heleonix/hx-language"
import type { IDimension } from "@heleonix/hx-language"
import { Errors } from "./errors/Errors"
import { HeleonixComponentCompilerError } from "./errors/HeleonixComponentCompilerError"

const TRUE_LITERAL = "true"

const OVERRIDE_TARGET = new RegExp(
  `^${IDENTIFIER_PATTERN}(\\${COMPONENT_NAME_SEGMENT_SEPARATOR}${IDENTIFIER_PATTERN})*$`,
)

// Where compiled nodes are recorded, if anywhere, and where the parsed text starts in its source.
interface ISite {
  readonly locations: WeakMap<object, INodeLocation> | undefined

  readonly offset: number
}

export class ComponentCompiler extends XmlCompiler<IComponentDefinition> {
  protected get rootTag(): string {
    return ROOT_TAG
  }

  protected get kind(): Kind {
    return "component"
  }

  public compileHeader(source: string): IComponentHeader | undefined {
    let header: IFrontmatterDocument

    try {
      header = splitFrontmatter(source)
    } catch {
      return undefined
    }

    const result: IComponentHeader = {}

    if (header.docs) {
      result.docs = header.docs
    }

    // props/events/params are opaque TypeScript type text - the analyzer hands
    // them to the TypeScript compiler; the DSL never parses them here.
    if (header.types?.["props"]) {
      result.props = header.types["props"]
    }

    if (header.types?.["events"]) {
      result.events = header.types["events"]
    }

    if (header.types?.["params"]) {
      result.params = header.types["params"]
    }

    return Object.keys(result).length > 0 ? result : undefined
  }

  public override compileDocs(
    source: string,
    dimension: IDimension,
    options?: ICompilerOptions,
  ): IDocsEntry | undefined {
    const header = this.compileHeader(source)

    if (!header?.docs) {
      return undefined
    }

    const docs: IDocs = { ...parseDocComment(header.docs) }

    if (Object.keys(docs).length === 0) {
      return undefined
    }

    return { kind: this.kind, name: options?.name ?? "", dimension: dimension, docs }
  }

  protected compileElement(
    root: IXmlElement,
    dimension: IDimension,
    options: ICompilerOptions,
    _header: IFrontmatterDocument,
    offset: number,
  ): IComponentDefinition {
    const site: ISite = { locations: options.locations, offset }
    const name = options.name ?? ""
    const children = compileChildren(root.children, site)

    // `.hxm` components are always declarative: their body is the children.
    // Programmatic components are TypeScript classes, discovered and registered
    // separately - never declared through the template.
    if (children.length === 0) {
      throw new HeleonixComponentCompilerError(Errors.rootEmpty)
    }

    const definition: IComponentDefinition = {
      tag: name,
      dimension,
      children,
    }

    record(site, definition, locateTagName(root, site))

    return definition
  }
}

function compileChildren(nodes: IXmlNode[], site: ISite): IComponentUsage[] {
  const result: IComponentUsage[] = []

  for (const node of nodes) {
    if (node.type === "text") {
      const raw = node.value.trim()

      if (!raw) {
        continue
      }

      result.push(createContentUsage(compileContentBinding(raw), [node], site))

      continue
    }

    result.push(compileUsage(node, site))
  }

  return result
}

function compileUsage(element: IXmlElement, site: ISite): IComponentUsage {
  const usage: IComponentUsage = {
    tag: element.tag,
  }

  const location = locateTagName(element, site)
  const name = element.attributes[NAME_ATTRIBUTE]

  if (name) {
    if (name.kind !== "literal") {
      throw new HeleonixComponentCompilerError(Errors.invalidName, element.tag)
    }

    if (name.value) {
      usage.name = name.value
    }

    if (location) {
      location.nameAttribute = shift({ start: name.nameStart, end: (name.valueEnd ?? name.nameEnd) + 1 }, site)
    }
  }

  record(site, usage, location)

  const overrides: IComponentOverride[] = []
  const properties = collectProperties(element, overrides, site)

  if (properties.length > 0) {
    usage.properties = properties
  }

  const children = compileElementChildren(element, overrides, site)

  if (children.length > 0) {
    usage.children = children
  }

  if (overrides.length > 0) {
    usage.overrides = overrides
  }

  return usage
}

function collectProperties(element: IXmlElement, overrides: IComponentOverride[], site: ISite): IComponentProperty[] {
  const properties: IComponentProperty[] = []

  for (const attrName in element.attributes) {
    if (attrName === NAME_ATTRIBUTE) {
      continue
    }

    const attribute = element.attributes[attrName]
    const target = getOverrideTarget(attrName)

    if (target !== undefined) {
      const override = compileOverrideValue(target, attribute)

      record(site, override, locateAttribute(attribute, site))
      addOverride(overrides, element.tag, target, override)

      continue
    }

    const property: IComponentProperty = { name: attrName, ...compileAttributeBinding(attrName, attribute) }

    record(site, property, locateAttribute(attribute, site))
    properties.push(property)
  }

  return properties
}

function compileAttributeBinding(name: string, attribute: IXmlAttributeValue): IBindingExpression {
  if (attribute.kind === "flag") {
    return parseBindingExpression(TRUE_LITERAL)
  }

  if (attribute.kind === "literal") {
    return createStringLiteralExpression(attribute.value)
  }

  const expression = attribute.value.trim()

  if (!isBindingExpression(expression)) {
    throw new HeleonixComponentCompilerError(Errors.invalidBinding, attribute.value, name)
  }

  return parseBindingExpression(expression)
}

function compileContentBinding(raw: string): IBindingExpression {
  const expression = parseSoleExpression(raw)

  if (expression === undefined) {
    return createStringLiteralExpression(raw)
  }

  const trimmed = expression.text.trim()

  if (!isBindingExpression(trimmed)) {
    throw new HeleonixComponentCompilerError(Errors.invalidContent, raw)
  }

  return parseBindingExpression(trimmed)
}

function compileElementChildren(element: IXmlElement, overrides: IComponentOverride[], site: ISite): IComponentUsage[] {
  const childElements: IXmlElement[] = []
  const texts: IXmlText[] = []

  for (const child of element.children) {
    if (child.type === "element") {
      const target = getOverrideTarget(child.tag)

      if (target !== undefined) {
        const override = compileOverrideElement(target, child, site)

        record(site, override, locateTagName(child, site))
        addOverride(overrides, element.tag, target, override)

        continue
      }

      childElements.push(child)
    } else if (child.value.trim()) {
      texts.push(child)
    }
  }

  if (childElements.length > 0 && texts.length > 0) {
    throw new HeleonixComponentCompilerError(Errors.mixedContent, element.tag)
  }

  if (texts.length > 0) {
    const raw = texts.map((text) => text.value.trim()).join(" ")

    return [createContentUsage(compileContentBinding(raw), texts, site)]
  }

  return childElements.map((child) => compileUsage(child, site))
}

function compileOverrideValue(target: string, attribute: IXmlAttributeValue): IComponentOverride {
  validateTarget(target)

  if (attribute.kind === "flag") {
    return { target }
  }

  const value = attribute.value.trim()

  if (value === "") {
    return { target }
  }

  if (attribute.kind === "literal") {
    return { target, binding: createStringLiteralExpression(value) }
  }

  if (!isBindingExpression(value)) {
    throw new HeleonixComponentCompilerError(Errors.invalidOverrideValue, target, attribute.value)
  }

  return { target, binding: parseBindingExpression(value) }
}

function compileOverrideElement(target: string, element: IXmlElement, site: ISite): IComponentOverride {
  validateTarget(target)

  for (const attrName in element.attributes) {
    if (Object.prototype.hasOwnProperty.call(element.attributes, attrName)) {
      throw new HeleonixComponentCompilerError(Errors.overrideAttributes, target)
    }
  }

  const children = compileChildren(element.children, site)
  const override: IComponentOverride = { target }

  if (children.length > 0) {
    override.children = children
  }

  return override
}

function addOverride(overrides: IComponentOverride[], tag: string, target: string, override: IComponentOverride): void {
  if (overrides.some((existing) => existing.target === target)) {
    throw new HeleonixComponentCompilerError(Errors.duplicateOverride, target, tag)
  }

  overrides.push(override)
}

function validateTarget(target: string): void {
  if (!OVERRIDE_TARGET.test(target)) {
    throw new HeleonixComponentCompilerError(Errors.invalidOverrideTarget, target)
  }
}

// A text is a `Content` carrying its value's binding itself.
function createContentUsage(binding: IBindingExpression, texts: readonly IXmlText[], site: ISite): IComponentUsage {
  const usage: IComponentUsage = { tag: CONTENT_TAG, ...binding }

  if (site.locations) {
    const span = shift({ start: texts[0].start, end: texts[texts.length - 1].end }, site)

    record(site, usage, { name: span, value: span })
  }

  return usage
}

function record(site: ISite, node: object, location: INodeLocation | undefined): void {
  if (site.locations && location) {
    site.locations.set(node, location)
  }
}

function locateTagName(element: IXmlElement, site: ISite): INodeLocation | undefined {
  return site.locations
    ? { name: shift({ start: element.start + 1, end: element.start + 1 + element.tag.length }, site) }
    : undefined
}

function locateAttribute(attribute: IXmlAttributeValue, site: ISite): INodeLocation | undefined {
  if (!site.locations) {
    return undefined
  }

  const location: INodeLocation = { name: shift({ start: attribute.nameStart, end: attribute.nameEnd }, site) }

  if (attribute.valueStart !== undefined) {
    location.value = shift({ start: attribute.valueStart, end: attribute.valueEnd ?? attribute.valueStart }, site)
  }

  return location
}

function shift(span: ISourceSpan, site: ISite): ISourceSpan {
  return { start: span.start + site.offset, end: span.end + site.offset }
}
