import { findContentBinding, TextProperties } from "@heleonix/hx-language"
import type { IBindingExpression, IComponentUsage } from "@heleonix/hx-language"

describe("TextProperties", () => {
  it("then reads a text's binding as its value property, made once, and back to the text", () => {
    const text: IComponentUsage = { tag: "Content", type: "dictionary", value: "Labels.save" }
    const properties = TextProperties.read(text)

    expect(properties).toEqual([{ name: "value", type: "dictionary", value: "Labels.save", converters: undefined }])
    expect(TextProperties.read(text)).toBe(properties)
    expect(TextProperties.findUsage(properties[0])).toBe(text)
  })

  it("then reads any other usage's properties as they are", () => {
    const usage: IComponentUsage = { tag: "input", properties: [{ name: "type", type: "literal", value: '"email"' }] }

    expect(TextProperties.read(usage)).toBe(usage.properties!)
    expect(TextProperties.read({ tag: "div" })).toEqual([])
  })
})

describe("findContentBinding", () => {
  it("then finds a text's binding in the text itself, and a Content's in its value property", () => {
    const text: IComponentUsage = { tag: "Content", type: "state", value: "count" }
    const content: IComponentUsage = { tag: "Content", properties: [{ name: "value", type: "state", value: "count" }] }

    expect(findContentBinding(text)).toBe(text as IBindingExpression)
    expect(findContentBinding(content)).toBe(content.properties![0])
  })
})
