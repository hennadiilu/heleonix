import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { Analyzer, TypeResolver, createNodeTypeProgramHosts } from "@heleonix/hx-analyzer"

describe("TypeResolver.discover (style qualifiers)", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hx-qualifiers-"))

  beforeAll(() => {
    fs.writeFileSync(path.join(root, "tsconfig.json"), `{ "compilerOptions": { "strict": true, "noEmit": true } }`)
    fs.writeFileSync(
      path.join(root, "bases.ts"),
      `export abstract class StyleQualifier<TArgs = object> {\n  protected declare args: TArgs\n}`,
    )
    fs.writeFileSync(
      path.join(root, "IfQualifier.ts"),
      `import { StyleQualifier } from "./bases"
       interface IfArgs {
         /** The condition subject. */
         value: string
         is?: 'primary' | 'danger'
       }
       export class IfQualifier extends StyleQualifier<IfArgs> {
         static readonly hxName = "If"
       }`,
    )
    fs.writeFileSync(
      path.join(root, "OnRaisingQualifier.ts"),
      `import { StyleQualifier } from "./bases"
       interface OnRaisingArgs { event: string; token?: string }
       export class OnRaisingQualifier extends StyleQualifier<OnRaisingArgs> {
         static readonly hxName = "OnRaising"
       }`,
    )
    fs.writeFileSync(
      path.join(root, "pulses.ts"),
      `import { StyleQualifier } from "./bases"
       export type StatePath = string & { readonly __path: 'state' }
       export type BindingSource = string & { readonly __source: 'binding' }
       export abstract class PulseQualifier<TArgs = object> extends StyleQualifier<TArgs> {}
       export class OnUpdatingQualifier extends PulseQualifier<{ property: StatePath }> {
         static readonly hxName = "OnUpdating"
       }
       export class WhenQualifier extends StyleQualifier<{ value: BindingSource; is?: BindingSource }> {
         static readonly hxName = "When"
       }`,
    )
    fs.writeFileSync(
      path.join(root, "Weird.ts"),
      `import { StyleQualifier } from "./bases"
       // Declares no static hxName.
       export class Weird extends StyleQualifier<{ n: number }> {}`,
    )
  })

  afterAll(() => {
    fs.rmSync(root, { recursive: true, force: true })
  })

  describe("when the project is scanned", () => {
    it("then reads declared names and resolves TArgs members", () => {
      const resolver = new TypeResolver(createNodeTypeProgramHosts([root]))
      const found = new Map(resolver.resolve().qualifiers.map((q) => [q.className, q]))

      const iff = found.get("IfQualifier")!
      expect(iff.name).toBe("If")
      expect(iff.hasHxName).toBeTrue()

      const ifArgs = new Map(iff.args.map((a) => [a.name, a]))
      expect(ifArgs.get("value")).toEqual(
        jasmine.objectContaining({ kind: "string", optional: false, docs: "The condition subject." }),
      )
      expect(ifArgs.get("is")).toEqual(
        jasmine.objectContaining({ kind: "enum", optional: true, enumValues: ["primary", "danger"] }),
      )

      const onRaising = found.get("OnRaisingQualifier")!
      expect(onRaising.name).toBe("OnRaising")

      const onArgs = new Map(onRaising.args.map((a) => [a.name, a]))
      expect(onArgs.get("token")).toEqual(jasmine.objectContaining({ kind: "string", optional: true }))
    })

    it("then tells a pulse qualifier by its base and reads the roles of its static texts", () => {
      const resolver = new TypeResolver(createNodeTypeProgramHosts([root]))
      const found = new Map(resolver.resolve().qualifiers.map((q) => [q.className, q]))
      const onUpdating = found.get("OnUpdatingQualifier")!

      expect(onUpdating.pulse).toBeTrue()
      expect(onUpdating.args).toEqual([
        jasmine.objectContaining({ name: "property", kind: "string", role: "statePath" }),
      ])
      expect(found.get("IfQualifier")!.pulse).toBeFalse()
      expect(found.has("PulseQualifier")).toBeFalse()
    })

    it("then reads a binding source argument by its marker type", () => {
      const resolver = new TypeResolver(createNodeTypeProgramHosts([root]))
      const when = resolver.resolve().qualifiers.find((q) => q.className === "WhenQualifier")!

      expect(when.args).toEqual([
        jasmine.objectContaining({ name: "value", kind: "string", optional: false, role: "bindingSource" }),
        jasmine.objectContaining({ name: "is", kind: "string", optional: true, role: "bindingSource" }),
      ])
    })

    it("then ships the pulse flag in the package manifest", async () => {
      const analyzer = new Analyzer()

      analyzer.setTypeProgramHosts(createNodeTypeProgramHosts([root]))
      await analyzer.analyze()

      const entries = new Map(analyzer.collectManifest().qualifiers.map((entry) => [entry.name, entry]))

      expect(entries.get("OnUpdating")!.pulse).toBeTrue()
      expect(entries.get("If")!.pulse).toBeUndefined()
    })

    it("then flags a qualifier declaring no static hxName and skips the abstract base", () => {
      const resolver = new TypeResolver(createNodeTypeProgramHosts([root]))
      const found = new Map(resolver.resolve().qualifiers.map((q) => [q.className, q]))

      expect(found.get("Weird")!.hasHxName).toBeFalse()
      expect(found.has("StyleQualifier")).toBeFalse()
    })
  })
})

describe("Analyzer.qualifiers (meta delivery)", () => {
  it("then exposes qualifier contracts delivered by a dependency's meta", async () => {
    const analyzer = new Analyzer()
    analyzer.addMeta({
      schemaVersion: 1,
      qualifiers: [
        {
          name: "If",
          args: [
            { name: "value", optional: false, kind: "boolean" },
            { name: "is", optional: true, kind: "enum", enumValues: ["primary"] },
          ],
        },
      ],
    })

    await analyzer.analyze()

    const qualifiers = analyzer.getQualifiers()
    expect(qualifiers.map((q) => q.name)).toEqual(["If"])
    expect(qualifiers[0].args.map((arg) => arg.name)).toEqual(["value", "is"])
  })
})
