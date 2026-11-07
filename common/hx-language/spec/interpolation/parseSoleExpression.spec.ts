import { parseSoleExpression } from "@heleonix/hx-language"

describe("parseSoleExpression", () => {
  describe("given a value that is one braced expression", () => {
    describe("when the value is read", () => {
      it("then returns the inner text with the offsets it spans", () => {
        const result = parseSoleExpression("{userName}")

        expect(result).toEqual({ text: "userName", start: 1, end: 9 })
      })
    })
  })

  describe("given a braced expression padded with whitespace", () => {
    describe("when the value is read", () => {
      it("then reports the offsets of the inner text within the original value", () => {
        const value = "\n  {@Buttons.save}\n"
        const result = parseSoleExpression(value)!

        expect(value.slice(result.start, result.end)).toBe("@Buttons.save")
      })
    })
  })

  describe("given static text", () => {
    describe("when the value is read", () => {
      it("then returns undefined, since it binds as a string literal", () => {
        expect(parseSoleExpression("Save changes")).toBeUndefined()
      })
    })
  })

  describe("given text that only partly consists of a braced expression", () => {
    describe("when the value is read", () => {
      it("then returns undefined - a value is either static or one expression", () => {
        expect(parseSoleExpression("Hi {name}")).toBeUndefined()
        expect(parseSoleExpression("{a} {b}")).toBeUndefined()
      })
    })
  })

  describe("given an expression holding a closing brace inside a string literal", () => {
    describe("when the value is read", () => {
      it("then does not end the expression early", () => {
        const result = parseSoleExpression("{x | Pick(fallback: '}')}")

        expect(result?.text).toBe("x | Pick(fallback: '}')")
      })
    })
  })

  describe("given an unterminated expression", () => {
    describe("when the value is read", () => {
      it("then returns undefined", () => {
        expect(parseSoleExpression("{userName")).toBeUndefined()
      })
    })
  })
})
