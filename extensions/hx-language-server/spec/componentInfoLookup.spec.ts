import type { IComponentInfo } from "@heleonix/hx-analyzer"
import {
  indexByName,
  getComponentDocs,
  getComponentSummary,
  findMember,
  getMemberSummary,
  formatMemberType,
} from "../src/languages/component/componentInfoLookup"

const button: IComponentInfo = {
  name: "button",
  open: true,
  docs: "* The button element represents a clickable button. ",
  members: [
    { name: "type", optional: true, kind: "enum", enumValues: ["button", "submit", "reset"], isFunction: false },
    { name: "disabled", optional: true, kind: "boolean", isFunction: false },
    { name: "id", optional: true, kind: "unknown", isFunction: false, docs: "A unique identifier." },
  ],
}

const greeting: IComponentInfo = {
  name: "Greeting",
  open: false,
  members: [
    {
      name: "variant",
      optional: true,
      kind: "enum",
      enumValues: ["primary", "secondary"],
      isFunction: false,
      docs: "Visual emphasis.",
    },
  ],
}

describe("componentInfoLookup", () => {
  describe("given the analyzer's component contracts", () => {
    const index = indexByName([button, greeting])

    describe("when a member is looked up on a tag", () => {
      it("then resolves the member", () => {
        expect(findMember(index, "button", "type")?.kind).toBe("enum")
        expect(findMember(index, "button", "missing")).toBeUndefined()
      })
    })

    describe("when a component's summary is read from its raw doc comment", () => {
      it("then strips the doc-comment convention to prose", () => {
        expect(getComponentSummary(button)).toBe("The button element represents a clickable button.")
        expect(getComponentDocs(button)?.summary).toBe("The button element represents a clickable button.")
        expect(getComponentSummary(greeting)).toBeUndefined()
      })
    })

    describe("when a member's type is rendered for display", () => {
      it("then shows an enum union or the bare kind", () => {
        expect(formatMemberType(button.members[0])).toBe("'button' | 'submit' | 'reset'")
        expect(formatMemberType(button.members[1])).toBe("boolean")
        expect(formatMemberType(button.members[2])).toBe("unknown")
      })
    })

    describe("when a member's summary is read", () => {
      it("then returns its documented prose, or undefined when undocumented", () => {
        expect(getMemberSummary(findMember(index, "button", "id"))).toBe("A unique identifier.")
        expect(getMemberSummary(findMember(index, "button", "type"))).toBeUndefined()
        expect(getMemberSummary(findMember(index, "Greeting", "variant"))).toBe("Visual emphasis.")
      })
    })
  })
})
