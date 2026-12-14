import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { Analyzer, createNodeTypeProgramHosts } from "@heleonix/hx-analyzer"
import { BUILTIN_META } from "./builtinMeta"
import { EXT_CONFIG, EXT_DICTIONARY, EXT_TEMPLATE } from "@heleonix/hx-language"

const dictionary = {
  path: "/src/Buttons.hxd",
  ext: EXT_DICTIONARY,
  name: "Buttons",
  dimension: {},
  source: `{ "save": "Save" }`,
}

const button = {
  path: "/src/Button.hxm",
  ext: EXT_TEMPLATE,
  name: "Button",
  dimension: {},
  source: `---
props: { variant?: 'primary' | 'default' }
---
<Component>
  <button>{@Buttons.save}</button>
</Component>`,
}

function createBuiltinAnalyzer(): Analyzer {
  const analyzer = new Analyzer()

  analyzer.addMeta(BUILTIN_META)

  return analyzer
}

function createAnalyzer(...files: (typeof button)[]): Analyzer {
  const analyzer = createBuiltinAnalyzer()

  // Stands in for the platform's generated hx.meta.json: native elements are
  // ordinary components in the metadata, so every tag is validated.
  analyzer.addMeta({
    schemaVersion: 1,
    components: ["button", "div", "span"].map((name) => ({ name, dimension: {}, open: true })),
  })

  for (const file of files) {
    analyzer.setFile(file)
  }

  return analyzer
}

describe("Analyzer", () => {
  describe("given a component named like a framework builtin", () => {
    for (const name of ["Item", "List", "Content"]) {
      it(`then reports ${name}, which would take the builtin's place`, async () => {
        const analyzer = createAnalyzer({
          path: `/src/${name}.en-US.hxm`,
          ext: EXT_TEMPLATE,
          name,
          dimension: { culture: "en-US" },
          source: `<Component><span /></Component>`,
        })

        expect(
          (await analyzer.analyze()).map(({ code, file, subject, message }) => ({ code, file, subject, message })),
        ).toEqual([
          {
            code: "HX_ANALYZER_0022",
            file: `/src/${name}.en-US.hxm`,
            subject: "<Component",
            message: jasmine.stringContaining(`'${name}'`) as unknown as string,
          },
        ])
      })
    }

    it("then reports nothing for a name builtins only start with", async () => {
      const analyzer = createAnalyzer({
        path: "/src/ItemRow.hxm",
        ext: EXT_TEMPLATE,
        name: "ItemRow",
        dimension: {},
        source: `<Component><span /></Component>`,
      })

      expect(await analyzer.analyze()).toEqual([])
    })
  })

  describe("given a consistent snapshot of a dictionary and components", () => {
    const usage = {
      path: "/src/Form.hxm",
      ext: EXT_TEMPLATE,
      name: "Form",
      dimension: {},
      source: `<Component><Button name="save" title={@Buttons.save} /></Component>`,
    }

    describe("when the snapshot is analyzed", () => {
      it("then reports no diagnostics", async () => {
        const result = await createAnalyzer(dictionary, button, usage).analyze()

        expect(result).toEqual([])
      })
    })
  })

  describe("given an unresolved dictionary reference", () => {
    const broken = { ...button, source: button.source.replace("@Buttons.save", "@Buttons.missing") }

    describe("when the snapshot is analyzed", () => {
      it("then reports the unknown dictionary entry", async () => {
        const result = await createAnalyzer(dictionary, broken).analyze()

        expect(result.map((entry) => entry.code)).toEqual(["HX_ANALYZER_0002"])
      })
    })
  })

  describe("given an unknown component tag", () => {
    const usage = {
      path: "/src/Form.hxm",
      ext: EXT_TEMPLATE,
      name: "Form",
      dimension: {},
      source: `<Component><Buttn /></Component>`,
    }

    describe("when the snapshot is analyzed", () => {
      it("then reports the unknown component", async () => {
        const result = await createAnalyzer(dictionary, button, usage).analyze()

        expect(result.map((entry) => entry.code)).toContain("HX_ANALYZER_0001")
      })
    })
  })

  describe("given a converter delivered from a dependency's hx.meta.json", () => {
    const usage = {
      path: "/src/Form.hxm",
      ext: EXT_TEMPLATE,
      name: "Form",
      dimension: {},
      source: `<Component><Button title={@Buttons.save | Lib(length: 3, size: 5)} /></Component>`,
    }

    function createMetaAnalyzer(): Analyzer {
      const analyzer = createBuiltinAnalyzer()

      analyzer.addMeta({
        schemaVersion: 1,
        components: [{ name: "button", dimension: {}, open: true }],
        converters: [{ name: "Lib", params: [{ name: "length", optional: false, kind: "number" }] }],
      })
      analyzer.setFile(dictionary)
      analyzer.setFile(button)
      analyzer.setFile(usage)

      return analyzer
    }

    describe("when the snapshot is analyzed", () => {
      it("then recognizes the library converter and validates its args from meta params", async () => {
        const result = await createMetaAnalyzer().analyze()

        expect(result.map((entry) => entry.code)).toEqual(["HX_ANALYZER_0010"])
      })
    })
  })

  describe("given an unknown converter", () => {
    const usage = {
      path: "/src/Form.hxm",
      ext: EXT_TEMPLATE,
      name: "Form",
      dimension: {},
      source: `<Component><Button title={@Buttons.save | truncat} /></Component>`,
    }

    describe("when the snapshot is analyzed", () => {
      it("then reports the unknown converter", async () => {
        const result = await createAnalyzer(dictionary, button, usage).analyze()

        expect(result.map((entry) => entry.code)).toEqual(["HX_ANALYZER_0009"])
      })
    })
  })

  describe("given the names of the controls in a component template", () => {
    async function collectFindings(body: string): Promise<{ code: string; subject?: string; start?: number }[]> {
      const analyzer = createBuiltinAnalyzer()

      analyzer.addMeta({
        schemaVersion: 1,
        components: ["span", "div", "Panel"].map((name) => ({ name, dimension: {}, open: true })),
      })
      analyzer.setFile({
        path: "/src/Form.hxm",
        ext: EXT_TEMPLATE,
        name: "Form",
        dimension: {},
        source: `<Component>${body}</Component>`,
      })

      return (await analyzer.analyze()).map(({ code, subject, start, end }) => {
        expect(`<Component>${body}</Component>`.slice(start, end)).toBe(subject!)

        return { code, subject, start }
      })
    }

    function duplicates(...starts: number[]): { code: string; subject: string; start: number }[] {
      return starts.map((start) => ({ code: "HX_ANALYZER_0106", subject: 'name="title"', start }))
    }

    describe("when every name is used once", () => {
      it("then reports no diagnostics", async () => {
        expect(await collectFindings(`<span name="title" /><div><span name="subtitle" /></div>`)).toEqual([])
      })
    })

    describe("when two controls share a name, however deeply either is wrapped", () => {
      it("then reports each use of the name, at its name attribute", async () => {
        expect(
          await collectFindings(
            `<span name="title" /><div><div><span name="title" /></div></div><span name="title" />`,
          ),
        ).toEqual(duplicates(17, 48, 81))
      })
    })

    describe("when each stands inside an If of its own", () => {
      it("then reports it all the same, as for any other wrapper", async () => {
        expect(
          await collectFindings(
            `<If value={isOpen}><span name="title" /></If><If value={isOpen} isNot><span name="title" /></If>`,
          ),
        ).toEqual(duplicates(36, 87))
      })
    })

    describe("when one is content passed into a component and the other is the template's own", () => {
      it("then reports it, since the passed content belongs to the template", async () => {
        expect(await collectFindings(`<Panel><span name="title" /></Panel><span name="title" />`)).toEqual(
          duplicates(24, 53),
        )
      })
    })

    describe("when one stands in an inline override, a template of its own", () => {
      it("then reports nothing for a name the enclosing template uses too", async () => {
        expect(
          await collectFindings(
            `<Panel name="panel"><heading:Component><span name="title" /></heading:Component></Panel><span name="title" />`,
          ),
        ).toEqual([])
      })

      it("then reports a name used twice within the override", async () => {
        expect(
          await collectFindings(
            `<Panel name="panel"><heading:Component><span name="title" /><span name="title" /></heading:Component></Panel>`,
          ),
        ).toEqual(duplicates(56, 77))
      })
    })
  })

  describe("given state reads and writes in a component template", () => {
    function createStateAnalyzer(body: string): Analyzer {
      const analyzer = createBuiltinAnalyzer()

      analyzer.addMeta({
        schemaVersion: 1,
        components: ["span", "input", "button"].map((name) => ({ name, dimension: {}, open: true })),
      })
      analyzer.setFile({
        path: "/src/Form.hxm",
        ext: EXT_TEMPLATE,
        name: "Form",
        dimension: {},
        source: `<Component>${body}</Component>`,
      })

      return analyzer
    }

    describe("when a read resolves to a state path written by an event capture", () => {
      it("then reports no diagnostics", async () => {
        const result = await createStateAnalyzer(
          `<input input.target.value={userName} /><span>{userName}</span>`,
        ).analyze()

        expect(result).toEqual([])
      })
    })

    describe("when a read resolves to a named child via control addressing", () => {
      it("then reports no diagnostics", async () => {
        const result = await createStateAnalyzer(
          `<button name="actionBtn" click.type={lastEvent} /><span>{actionBtn:click.type}</span>`,
        ).analyze()

        expect(result).toEqual([])
      })
    })

    describe("when a read resolves to nothing in the state pool", () => {
      it("then warns with the unknown-state-binding code", async () => {
        const result = await createStateAnalyzer(
          `<input input.target.value={userName} /><span>{usrName}</span>`,
        ).analyze()

        expect(result.map((entry) => entry.code)).toEqual(["HX_ANALYZER_0104"])
      })
    })

    for (const name of ["", ` name="greeter"`]) {
      describe(`when a read resolves to the event a ${name ? "named" : "unnamed"} Raise raises on the component`, () => {
        it("then reports no diagnostics", async () => {
          const result = await createStateAnalyzer(
            `<input input.target.value={userName} /><Raise${name} event="greeted" who={userName} /><span>{greeted.who}</span>`,
          ).analyze()

          expect(result).toEqual([])
        })
      })
    }

    describe("when a read resolves to a property an Update writes", () => {
      it("then reports no diagnostics", async () => {
        const result = await createStateAnalyzer(
          `<input input.target.value={userName} /><Update property="greeting.text" value={userName} /><span>{greeting.text}</span>`,
        ).analyze()

        expect(result).toEqual([])
      })
    })

    describe("when an OnUpdating handles a property that resolves to nothing", () => {
      it("then warns with the unknown-state-binding code", async () => {
        const result = await createStateAnalyzer(
          `<input input.target.value={userName} /><OnUpdating property="usrName"><Raise event="x" /></OnUpdating>`,
        ).analyze()

        expect(result.map((entry) => entry.code)).toEqual(["HX_ANALYZER_0104"])
      })
    })

    describe("when an Update writes the property of a control that does not exist", () => {
      it("then warns that the path reaches no control", async () => {
        const result = await createStateAnalyzer(
          `<input input.target.value={userName} /><Update property="card:title" value={userName} />`,
        ).analyze()

        expect(result.map(({ code, subject }) => ({ code, subject }))).toEqual([
          { code: "HX_ANALYZER_0026", subject: "card:title" },
        ])
      })
    })

    describe("when a read names an event no Raise raises on the component", () => {
      it("then warns with the unknown-state-binding code", async () => {
        const result = await createStateAnalyzer(
          `<input input.target.value={userName} /><Raise name="saver" event="saved" /><span>{sved}</span>`,
        ).analyze()

        expect(result.map((entry) => entry.code)).toEqual(["HX_ANALYZER_0104"])
      })
    })

    describe("when a List's inline Item template reads its item, its position and an Item: property", () => {
      it("then reads them as the item's own, not as state of the template", async () => {
        const result = await createStateAnalyzer(
          `<input input.target.value={users} /><List items={users} key="id" Item:selected={userName}><Item:Component><span title={item.name}>{index}{selected}</span></Item:Component></List>`,
        ).analyze()

        expect(result).toEqual([])
      })

      it("then warns on a read that is neither the item's, nor given to it, nor written in it", async () => {
        const result = await createStateAnalyzer(
          `<input input.target.value={users} /><List items={users} Item:selected={userName}><Item:Component><input input.target.value={draft} /><span title={draft}>{itme.name}</span></Item:Component></List>`,
        ).analyze()

        expect(result.map(({ code, subject, message }) => ({ code, subject, message }))).toEqual([
          {
            code: "HX_ANALYZER_0104",
            subject: "itme.name",
            message: jasmine.stringContaining("'Item:Component'") as unknown as string,
          },
        ])
      })

      it("then checks a template nested in it against the contract of what that one stands in for", async () => {
        const result = await createStateAnalyzer(
          `<input input.target.value={users} /><List items={users}><Item:Component><List items={item.tags}><Item:Component><span title={tag}>{item}</span></Item:Component></List></Item:Component></List>`,
        ).analyze()

        expect(result.map(({ code, subject }) => ({ code, subject }))).toEqual([
          { code: "HX_ANALYZER_0104", subject: "tag" },
        ])
      })

      it("then leaves unchecked an inline override standing in for a control, whose properties its usage sets", async () => {
        const analyzer = createStateAnalyzer(
          `<input input.target.value={users} /><Panel><heading:Component><span>{anything}</span></heading:Component></Panel>`,
        )

        analyzer.addMeta({ schemaVersion: 1, components: [{ name: "Panel", dimension: {}, open: true }] })

        expect(await analyzer.analyze()).toEqual([])
      })

      it("then still checks what the List itself reads", async () => {
        const result = await createStateAnalyzer(
          `<input input.target.value={users} /><List items={usrs}><Item:Component><span>{item}</span></Item:Component></List>`,
        ).analyze()

        expect(result.map((entry) => entry.code)).toEqual(["HX_ANALYZER_0104"])
      })
    })
  })

  describe("given the children of an OnRaising", () => {
    function analyzeHandler(body: string): Promise<{ code: string; message: string }[]> {
      const handler = {
        path: "/src/Form.hxm",
        ext: EXT_TEMPLATE,
        name: "Form",
        dimension: {},
        source: `<Component><button name="add" /><OnRaising event="add:click">${body}</OnRaising></Component>`,
      }

      return createAnalyzer(dictionary, button, handler).analyze()
    }

    describe("when they are statements, an If's among them", () => {
      it("then reports no diagnostics", async () => {
        const result = await analyzeHandler(
          `<Raise event="added" x={add:click.clientX} /><If value={add:click.shiftKey}><Raise event="addedMany" /></If>`,
        )

        expect(result).toEqual([])
      })
    })

    for (const [kind, body, tag] of [
      ["an element", "<span />", "span"],
      ["a template", "<Button />", "Button"],
      ["text", "Added", "Content"],
      ["another handler", `<OnRaising event="add:focus"><Raise event="x" /></OnRaising>`, "OnRaising"],
      ["an element inside an If", `<If value={add:click.shiftKey}><span /></If>`, "span"],
    ]) {
      describe(`when one is ${kind}`, () => {
        it("then warns that it would exist only while the event is handled", async () => {
          const result = await analyzeHandler(body)

          expect(result.map((entry) => entry.code)).toEqual(["HX_ANALYZER_0107"])
          expect(result[0].message).toContain(`'<${tag}>' inside '<OnRaising>'`)
        })
      })
    }
  })

  describe("given the children of an OnUpdating", () => {
    function analyzeHandler(body: string): Promise<{ code: string; message: string }[]> {
      const handler = {
        path: "/src/Form.hxm",
        ext: EXT_TEMPLATE,
        name: "Form",
        dimension: {},
        source: `<Component><button click.type={draft} /><OnUpdating property="draft">${body}</OnUpdating></Component>`,
      }

      return createAnalyzer(dictionary, button, handler).analyze()
    }

    describe("when they are statements writing other properties", () => {
      it("then reports no diagnostics", async () => {
        const result = await analyzeHandler(
          `<Update property="isDirty" value={true} /><If value={draft}><Update property="count" value={3} /></If>`,
        )

        expect(result).toEqual([])
      })
    })

    describe("when one is an element", () => {
      it("then warns that it would exist only while the handler runs", async () => {
        const result = await analyzeHandler(`<span />`)

        expect(result.map((entry) => entry.code)).toEqual(["HX_ANALYZER_0107"])
        expect(result[0].message).toContain(`'<span>' inside '<OnUpdating>'`)
      })
    })

    for (const [kind, body] of [
      ["the property it handles", `<Update property="draft" value="" />`],
      ["a path inside it, from an If", `<If value={draft}><Update property="draft.length" value={0} /></If>`],
    ]) {
      describe(`when an Update writes ${kind}`, () => {
        it("then warns that each update would be handled again", async () => {
          const result = await analyzeHandler(body)

          expect(result.map((entry) => entry.code)).toEqual(["HX_ANALYZER_0110"])
        })
      })
    }
  })

  describe("given an OnUpdating handling a path inside an object an Update writes whole", () => {
    it("then warns that each update would be handled again", async () => {
      const handler = {
        path: "/src/Form.hxm",
        ext: EXT_TEMPLATE,
        name: "Form",
        dimension: {},
        source: `---
props: { user?: { name: string } }
---
<Component><OnUpdating property="user.name"><Update property="user" value={user} /></OnUpdating></Component>`,
      }

      const result = await createAnalyzer(dictionary, button, handler).analyze()

      expect(result.map((entry) => entry.code)).toEqual(["HX_ANALYZER_0110"])
      expect(result[0].message).toContain(`'user', written inside '<OnUpdating>', changes 'user.name'`)
    })
  })

  for (const [tag, path] of [
    ["Update", "card:"],
    ["Update", "user..name"],
    ["OnUpdating", "1draft"],
    ["OnUpdating", "card:title:x"],
  ]) {
    describe(`given an ${tag} naming '${path}', not a property path`, () => {
      const usage = tag === "Update" ? `<Update property="${path}" value="x" />` : `<OnUpdating property="${path}" />`
      const handler = {
        path: "/src/Form.hxm",
        ext: EXT_TEMPLATE,
        name: "Form",
        dimension: {},
        source: `<Component>${usage}</Component>`,
      }

      it("then reports the property", async () => {
        const result = await createAnalyzer(dictionary, button, handler).analyze()

        expect(result.map((entry) => entry.code)).toEqual(["HX_ANALYZER_0109"])
        expect(result[0].message).toContain(`'<${tag}>'`)
      })
    })
  }

  for (const event of ["saved.id", "add:", "1add:click"]) {
    describe(`given an OnRaising handling '${event}', not an event path`, () => {
      const handler = {
        path: "/src/Form.hxm",
        ext: EXT_TEMPLATE,
        name: "Form",
        dimension: {},
        source: `<Component><OnRaising event="${event}"><Raise event="x" /></OnRaising></Component>`,
      }

      it("then reports the event", async () => {
        const result = await createAnalyzer(dictionary, button, handler).analyze()

        expect(result.map((entry) => entry.code)).toEqual(["HX_ANALYZER_0108"])
      })
    })
  }

  describe("given an open native element delivered with a typed enum attribute via meta", () => {
    function createNativeAnalyzer(usageSource: string): Analyzer {
      const analyzer = createBuiltinAnalyzer()

      analyzer.addMeta({
        schemaVersion: 1,
        components: [
          {
            name: "button",
            dimension: {},
            open: true,
            props: [
              {
                name: "type",
                optional: true,
                kind: "enum",
                enumValues: ["button", "submit", "reset"],
              },
            ],
          },
        ],
      })
      analyzer.setFile({
        path: "/src/Form.hxm",
        ext: EXT_TEMPLATE,
        name: "Form",
        dimension: {},
        source: usageSource,
      })

      return analyzer
    }

    describe("when a valid enum value is bound", () => {
      it("then reports no diagnostics", async () => {
        const result = await createNativeAnalyzer(`<Component><button type="submit" /></Component>`).analyze()

        expect(result).toEqual([])
      })
    })

    describe("when an out-of-enum value is bound to the typed attribute", () => {
      it("then reports the prop type mismatch", async () => {
        const result = await createNativeAnalyzer(`<Component><button type="toggle" /></Component>`).analyze()

        expect(result.map((entry) => entry.code)).toEqual(["HX_ANALYZER_0102"])
      })
    })

    describe("when an attribute outside the enumerated contract is bound", () => {
      it("then allows it (the element is open) and reports no diagnostics", async () => {
        const result = await createNativeAnalyzer(
          `<Component><button data-role="x" class="btn" /></Component>`,
        ).analyze()

        expect(result).toEqual([])
      })
    })
  })

  describe("given a meta document with events every component of it raises", () => {
    const event = (name: string) => ({ name, optional: true, kind: "object" as const })

    it("then reports them as events of each component, beside its own, and as its members", async () => {
      const analyzer = createBuiltinAnalyzer()

      analyzer.addMeta({
        schemaVersion: 1,
        events: [event("click")],
        components: [
          { name: "form", dimension: {}, open: true, events: [event("submit")] },
          {
            name: "span",
            dimension: {},
            open: true,
            props: [{ name: "title", optional: true, kind: "unknown" }],
          },
        ],
      })
      await analyzer.analyze()

      const [form, span] = ["form", "span"].map((name) => analyzer.getComponents().find((info) => info.name === name))

      expect(form?.events.map((entry) => entry.name)).toEqual(["click", "submit"])
      expect(span?.events.map((entry) => entry.name)).toEqual(["click"])
      expect(span?.members.map((entry) => entry.name)).toEqual(["title", "click"])
    })
  })

  describe("given a TypeScript program host and a component with an inline props type", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "hx-analyzer-ts-"))

    const typedButton = {
      path: path.join(root, "Button.hxm"),
      ext: EXT_TEMPLATE,
      name: "Button",
      dimension: {},
      source: `---
props: { variant?: 'primary' | 'default'; count?: number; active?: boolean }
---
<Component><button /></Component>`,
    }

    const labels = {
      path: path.join(root, "Labels.hxd"),
      ext: EXT_DICTIONARY,
      name: "Labels",
      dimension: {},
      source: `{ "count": "5" }`,
    }

    const settings = {
      path: path.join(root, "Settings.hxc"),
      ext: EXT_CONFIG,
      name: "Settings",
      dimension: {},
      source: `{ "max": 40, "title": "Home" }`,
    }

    function createTypedAnalyzer(usageSource: string): Analyzer {
      const analyzer = createBuiltinAnalyzer()

      analyzer.setTypeProgramHosts(createNodeTypeProgramHosts([root]))
      analyzer.addMeta({ schemaVersion: 1, components: [{ name: "button", dimension: {}, open: true }] })
      analyzer.setFile(typedButton)
      analyzer.setFile(labels)
      analyzer.setFile(settings)
      analyzer.setFile({
        path: path.join(root, "Form.hxm"),
        ext: EXT_TEMPLATE,
        name: "Form",
        dimension: {},
        source: usageSource,
      })

      return analyzer
    }

    beforeAll(() => {
      fs.writeFileSync(path.join(root, "tsconfig.json"), `{ "compilerOptions": { "strict": true, "noEmit": true } }`)
    })

    afterAll(() => {
      fs.rmSync(root, { recursive: true, force: true })
    })

    describe("when the component declares the events it raises", () => {
      it("then reports them as its events, apart from its props", async () => {
        const analyzer = createTypedAnalyzer(`<Component><Button /></Component>`)

        analyzer.setFile({
          ...typedButton,
          source: `---
props: { variant?: 'primary' | 'default' }
events: { pressed: { x: number } }
---
<Component><button /></Component>`,
        })
        await analyzer.analyze()

        const info = analyzer.getComponents().find((entry) => entry.name === "Button")

        expect(info?.events.map((entry) => entry.name)).toEqual(["pressed"])
        expect(info?.members.map((entry) => entry.name)).toEqual(["variant", "pressed"])
      })
    })

    describe("when a valid enum value and a known prop are bound", () => {
      it("then reports no diagnostics", async () => {
        const result = await createTypedAnalyzer(`<Component><Button variant="primary" /></Component>`).analyze()

        expect(result).toEqual([])
      })
    })

    describe("when an out-of-enum literal is bound", () => {
      it("then reports the prop type mismatch", async () => {
        const result = await createTypedAnalyzer(`<Component><Button variant="flashy" /></Component>`).analyze()

        expect(result.map((entry) => entry.code)).toEqual(["HX_ANALYZER_0102"])
      })
    })

    describe("when an undeclared prop is bound", () => {
      it("then reports the unknown prop", async () => {
        const result = await createTypedAnalyzer(`<Component><Button tone="x" /></Component>`).analyze()

        expect(result.map((entry) => entry.code)).toEqual(["HX_ANALYZER_0103"])
      })
    })

    describe("when a number literal matches a number prop", () => {
      it("then reports no diagnostics", async () => {
        const result = await createTypedAnalyzer(`<Component><Button count={5} /></Component>`).analyze()

        expect(result).toEqual([])
      })
    })

    describe("when a string literal is bound to a number prop", () => {
      it("then reports the value kind mismatch", async () => {
        const result = await createTypedAnalyzer(`<Component><Button count="5" /></Component>`).analyze()

        expect(result.map((entry) => entry.code)).toEqual(["HX_ANALYZER_0105"])
      })
    })

    describe("when a number literal is bound to a boolean prop", () => {
      it("then reports the value kind mismatch", async () => {
        const result = await createTypedAnalyzer(`<Component><Button active={1} /></Component>`).analyze()

        expect(result.map((entry) => entry.code)).toEqual(["HX_ANALYZER_0105"])
      })
    })

    describe("when a dictionary reference (always string) is bound to a number prop", () => {
      it("then reports the value kind mismatch", async () => {
        const result = await createTypedAnalyzer(`<Component><Button count={@Labels.count} /></Component>`).analyze()

        expect(result.map((entry) => entry.code)).toEqual(["HX_ANALYZER_0105"])
      })
    })

    describe("when a config reference whose value type matches the prop is bound", () => {
      it("then reports no diagnostics", async () => {
        const result = await createTypedAnalyzer(`<Component><Button count={#Settings.max} /></Component>`).analyze()

        expect(result).toEqual([])
      })
    })

    describe("when a config reference whose value type mismatches the prop is bound", () => {
      it("then reports the value kind mismatch", async () => {
        const result = await createTypedAnalyzer(`<Component><Button count={#Settings.title} /></Component>`).analyze()

        expect(result.map((entry) => entry.code)).toEqual(["HX_ANALYZER_0105"])
      })
    })

    describe("when a state binding is bound to a typed prop", () => {
      it("then stays gradual and reports no diagnostics", async () => {
        const result = await createTypedAnalyzer(`<Component><Button count={counter} /></Component>`).analyze()

        expect(result).toEqual([])
      })
    })

    describe("when a converter is declared as a discovered TypeScript class", () => {
      beforeAll(() => {
        fs.writeFileSync(
          path.join(root, "bases.ts"),
          `export abstract class Converter<V = unknown, R = unknown, P = object> {
             abstract format(value: V, params: P): Promise<R>
           }`,
        )
        fs.writeFileSync(
          path.join(root, "TruncateConverter.ts"),
          `import { Converter } from "./bases"
           interface TruncateParams { length: number; ellipsis?: 'dots' | 'none' }
           export class TruncateConverter extends Converter<string, string, TruncateParams> {
             static readonly hxName = "Truncate"
             async format(value: string, params: TruncateParams) { return value.slice(0, params.length) }
           }`,
        )
        fs.writeFileSync(
          path.join(root, "WrapConverter.ts"),
          `import { Converter } from "./bases"
           interface WrapParams { items: string[]; meta: { threshold: number } }
           export class WrapConverter extends Converter<string, string, WrapParams> {
             static readonly hxName = "Wrap"
             async format(value: string, params: WrapParams) { return value + params.items.length + params.meta.threshold }
           }`,
        )
        fs.writeFileSync(
          path.join(root, "MeasureConverter.ts"),
          `import { Converter } from "./bases"
           export class MeasureConverter extends Converter<string, number, { unit: string }> {
             static readonly hxName = "Measure"
             async format(value: string, params: { unit: string }) { return value.length + params.unit.length }
           }`,
        )
      })

      function createConverterAnalyzer(chain: string): Analyzer {
        const analyzer = createBuiltinAnalyzer()

        analyzer.setTypeProgramHosts(createNodeTypeProgramHosts([root]))
        analyzer.addMeta({ schemaVersion: 1, components: [{ name: "span", dimension: {}, open: true }] })
        analyzer.setFile({
          path: path.join(root, "Form.hxm"),
          ext: EXT_TEMPLATE,
          name: "Form",
          dimension: {},
          source: `<Component><span>{data | ${chain}}</span></Component>`,
        })

        return analyzer
      }

      it("then recognizes a valid call by its derived name with correct args", async () => {
        const result = await createConverterAnalyzer(`Truncate(length: 3, ellipsis: 'dots')`).analyze()

        expect(result).toEqual([])
      })

      it("then reports an unknown argument", async () => {
        const result = await createConverterAnalyzer(`Truncate(length: 3, size: 5)`).analyze()

        expect(result.map((entry) => entry.code)).toEqual(["HX_ANALYZER_0010"])
      })

      it("then reports a missing required argument", async () => {
        const result = await createConverterAnalyzer(`Truncate(ellipsis: 'dots')`).analyze()

        expect(result.map((entry) => entry.code)).toEqual(["HX_ANALYZER_0011"])
      })

      it("then reports an out-of-enum argument value", async () => {
        const result = await createConverterAnalyzer(`Truncate(length: 3, ellipsis: 'stars')`).analyze()

        expect(result.map((entry) => entry.code)).toEqual(["HX_ANALYZER_0102"])
      })

      it("then supports nested object and array params, staying gradual for bound values", async () => {
        const result = await createConverterAnalyzer(`Wrap(items: someState, meta: otherState)`).analyze()

        expect(result).toEqual([])
      })

      it("then still resolves nested params enough to require them", async () => {
        const result = await createConverterAnalyzer(`Wrap(items: someState)`).analyze()

        expect(result.map((entry) => entry.code)).toEqual(["HX_ANALYZER_0011"])
      })

      function createConvertedPropAnalyzer(value: string): Analyzer {
        const analyzer = createBuiltinAnalyzer()

        analyzer.setTypeProgramHosts(createNodeTypeProgramHosts([root]))
        analyzer.addMeta({ schemaVersion: 1, components: [{ name: "button", dimension: {}, open: true }] })
        analyzer.setFile(typedButton)
        analyzer.setFile(settings)
        analyzer.setFile({
          path: path.join(root, "Form.hxm"),
          ext: EXT_TEMPLATE,
          name: "Form",
          dimension: {},
          source: `<Component><Button count={${value}} /></Component>`,
        })

        return analyzer
      }

      it("then gives a typed prop what the chain gives, not what its source is", async () => {
        // '#Settings.title' is a string and 'count' a number: converting between
        // them is what the chain is there for, not a mismatch.
        const result = await createConvertedPropAnalyzer(`#Settings.title | Measure(unit: 'chars')`).analyze()

        expect(result).toEqual([])
      })

      it("then reports a chain giving what the typed prop does not take", async () => {
        const result = await createConvertedPropAnalyzer(`#Settings.title | Truncate(length: 3)`).analyze()

        expect(result.map(({ code, message }) => ({ code, message }))).toEqual([
          {
            code: "HX_ANALYZER_0105",
            message: jasmine.stringContaining("expected number, got string") as unknown as string,
          },
        ])
      })

      it("then reports a source a converter does not take", async () => {
        const result = await createConvertedPropAnalyzer(`1 | Measure(unit: 'chars')`).analyze()

        expect(result.map(({ code, subject }) => ({ code, subject }))).toEqual([
          { code: "HX_ANALYZER_0112", subject: "Measure" },
        ])
      })

      it("then still validates the chain of a converted value bound to a typed prop", async () => {
        const result = await createConvertedPropAnalyzer(`#Settings.title | Measure(size: 3)`).analyze()

        expect(result.map((entry) => entry.code)).toEqual(["HX_ANALYZER_0010", "HX_ANALYZER_0011"])
      })

      it("then still reports an unknown prop when the value is converted", async () => {
        const analyzer = createBuiltinAnalyzer()

        analyzer.setTypeProgramHosts(createNodeTypeProgramHosts([root]))
        analyzer.addMeta({ schemaVersion: 1, components: [{ name: "button", dimension: {}, open: true }] })
        analyzer.setFile(typedButton)
        analyzer.setFile({
          path: path.join(root, "Form.hxm"),
          ext: EXT_TEMPLATE,
          name: "Form",
          dimension: {},
          source: `<Component><Button tone={'x' | Truncate(length: 3)} /></Component>`,
        })

        expect((await analyzer.analyze()).map((entry) => entry.code)).toEqual(["HX_ANALYZER_0103"])
      })
    })

    describe("when an action is declared as a discovered TypeScript class", () => {
      beforeAll(() => {
        fs.writeFileSync(
          path.join(root, "actionBases.ts"),
          `export abstract class Action<P = object> {
             abstract execute(params: P): Promise<void>
           }`,
        )
        // \`readonly id\`/\`label\` are inputs (any source); mutable \`result\` is
        // in-out (must bind a writable state path).
        fs.writeFileSync(
          path.join(root, "SubmitAction.ts"),
          `import { Action } from "./actionBases"
           interface SubmitParams { readonly id: number; readonly label?: string; result: string }
           export class SubmitAction extends Action<SubmitParams> {
             static readonly hxName = "Submit"
             async execute(params: SubmitParams) { void params }
           }`,
        )
        fs.writeFileSync(
          path.join(root, "componentBases.ts"),
          `export abstract class Component<TProps = object, TEvents = object> {
             declare protected readonly __props?: TProps
             declare protected readonly __events?: TEvents
           }`,
        )
        fs.writeFileSync(
          path.join(root, "runBases.ts"),
          `import { Component } from "./componentBases"
           declare const actionNameBrand: unique symbol
           export type ActionName = string & { readonly [actionNameBrand]: "ActionName" }
           export abstract class Statement<TProps = object> extends Component<TProps> {}`,
        )
        fs.writeFileSync(
          path.join(root, "Run.ts"),
          `import { Statement, type ActionName } from "./runBases"
           export class Run extends Statement<{ [argument: string]: unknown; job: ActionName }> {
             static readonly hxName = "Run"
           }`,
        )
      })

      function createActionAnalyzer(body: string): Analyzer {
        const analyzer = createBuiltinAnalyzer()

        analyzer.setTypeProgramHosts(createNodeTypeProgramHosts([root]))
        analyzer.setFile(labels)
        analyzer.setFile({
          path: path.join(root, "Form.hxm"),
          ext: EXT_TEMPLATE,
          name: "Form",
          dimension: {},
          source: `<Component>${body}</Component>`,
        })

        return analyzer
      }

      function executeAnalyzer(attributes: string): Analyzer {
        return createActionAnalyzer(`<Execute ${attributes} />`)
      }

      it("then recognizes a valid call with a readonly input and a writable in-out param", async () => {
        const result = await executeAnalyzer(`action="Submit" id={1} result={output}`).analyze()

        expect(result).toEqual([])
      })

      it("then accepts a non-writable source (dictionary) for a readonly input", async () => {
        const result = await executeAnalyzer(`action="Submit" id={1} result={output} label="@Labels.count"`).analyze()

        expect(result).toEqual([])
      })

      it("then reports an unknown action", async () => {
        const result = await executeAnalyzer(`action="Nope"`).analyze()

        expect(result.map((entry) => entry.code)).toEqual(["HX_ANALYZER_0014"])
      })

      it("then reports an unknown action argument", async () => {
        const result = await executeAnalyzer(`action="Submit" id={1} result={output} bogus={2}`).analyze()

        expect(result.map((entry) => entry.code)).toEqual(["HX_ANALYZER_0015"])
      })

      it("then reports a missing required action argument", async () => {
        const result = await executeAnalyzer(`action="Submit" result={output}`).analyze()

        expect(result.map((entry) => entry.code)).toEqual(["HX_ANALYZER_0016"])
      })

      it("then reports a value kind mismatch on a data argument", async () => {
        const result = await executeAnalyzer(`action="Submit" id="x" result={output}`).analyze()

        expect(result.map((entry) => entry.code)).toEqual(["HX_ANALYZER_0105"])
      })

      it("then reports a non-writable binding for a mutable in-out param", async () => {
        const result = await executeAnalyzer(`action="Submit" id={1} result="frozen"`).analyze()

        expect(result.map((entry) => entry.code)).toEqual(["HX_ANALYZER_0017"])
      })

      it("then skips validation for a dynamic action name", async () => {
        const result = await executeAnalyzer(`action={state.action}`).analyze()

        expect(result).toEqual([])
      })

      it("then counts what the action writes back as state of the template, which other bindings read", async () => {
        const known = await createActionAnalyzer(
          `<Execute action="Submit" id={1} result={output} /><Execute action="Submit" id={1} label={output} result={saved} />`,
        ).analyze()
        const unknown = await executeAnalyzer(`action="Submit" id={count} result={output}`).analyze()

        expect(known).toEqual([])
        expect(unknown.map((entry) => entry.code)).toEqual(["HX_ANALYZER_0104"])
      })

      it("then types what the action writes back, so a read giving it to another parameter is checked", async () => {
        const result = await createActionAnalyzer(
          `<Execute action="Submit" id={1} result={output} /><Execute action="Submit" id={output} result={saved} />`,
        ).analyze()

        expect(result.map(({ code, message }) => ({ code, message }))).toEqual([
          {
            code: "HX_ANALYZER_0105",
            message: jasmine.stringContaining(
              "'id' on action 'Submit': expected number, got string",
            ) as unknown as string,
          },
        ])
      })

      it("then warns of a handler whose action writes back what the handler handles", async () => {
        const result = await createActionAnalyzer(
          `<OnUpdating property="output"><Execute action="Submit" id={1} result={output} /></OnUpdating>`,
        ).analyze()

        expect(result.map((entry) => entry.code)).toEqual(["HX_ANALYZER_0110"])
      })

      it("then checks the call of a component that names its action with `ActionName`, as for Execute", async () => {
        const mismatch = await createActionAnalyzer(`<Run job="Submit" id="x" result={output} />`).analyze()
        const unknown = await createActionAnalyzer(`<Run job="Nope" />`).analyze()

        expect(mismatch.map((entry) => entry.code)).toEqual(["HX_ANALYZER_0105"])
        expect(unknown.map((entry) => entry.code)).toEqual(["HX_ANALYZER_0014"])
      })
    })

    describe("when a programmatic component is declared as a discovered TypeScript class", () => {
      beforeAll(() => {
        fs.writeFileSync(
          path.join(root, "componentBases.ts"),
          `export abstract class Component<TProps = object, TEvents = object> {
             declare protected readonly __props?: TProps
             declare protected readonly __events?: TEvents
           }`,
        )
        fs.writeFileSync(
          path.join(root, "Card.ts"),
          `import { Component } from "./componentBases"
           interface CardProps { variant?: 'primary' | 'secondary'; count?: number }
           export class Card extends Component<CardProps> {
             static readonly hxName = "Card"
           }`,
        )
      })

      function createCardAnalyzer(attributes: string): Analyzer {
        const analyzer = createBuiltinAnalyzer()

        analyzer.setTypeProgramHosts(createNodeTypeProgramHosts([root]))
        analyzer.setFile({
          path: path.join(root, "Form.hxm"),
          ext: EXT_TEMPLATE,
          name: "Form",
          dimension: {},
          source: `<Component><Card ${attributes} /></Component>`,
        })

        return analyzer
      }

      it("then recognizes the tag (class name) and accepts a valid prop", async () => {
        const result = await createCardAnalyzer(`variant="primary" count={3}`).analyze()

        expect(result).toEqual([])
      })

      it("then reports an out-of-enum prop value", async () => {
        const result = await createCardAnalyzer(`variant="huge"`).analyze()

        expect(result.map((entry) => entry.code)).toEqual(["HX_ANALYZER_0102"])
      })

      it("then reports an undeclared prop", async () => {
        const result = await createCardAnalyzer(`bogus={1}`).analyze()

        expect(result.map((entry) => entry.code)).toEqual(["HX_ANALYZER_0103"])
      })

      it("then reports a value kind mismatch", async () => {
        const result = await createCardAnalyzer(`count="x"`).analyze()

        expect(result.map((entry) => entry.code)).toEqual(["HX_ANALYZER_0105"])
      })

      it("then exposes the component with its members and class location", async () => {
        const analyzer = createCardAnalyzer(`variant="primary"`)
        await analyzer.analyze()

        const card = analyzer.getComponents().find((info) => info.name === "Card")

        expect(card?.members.map((member) => member.name).sort()).toEqual(["count", "variant"])
        expect(card?.file).toContain("Card.ts")
        expect(card?.open).toBe(false)
      })

      describe("when it extends a generic intermediate base", () => {
        beforeAll(() => {
          fs.writeFileSync(
            path.join(root, "customComponentBase.ts"),
            `import { Component } from "./componentBases"
             export abstract class CustomComponent<TProps = object, TEvents = object> extends Component<TProps, TEvents> {}`,
          )
          fs.writeFileSync(
            path.join(root, "Panel.ts"),
            `import { CustomComponent } from "./customComponentBase"
             interface PanelProps { title?: string; collapsed?: boolean }
             interface PanelEvents { toggled?: boolean }
             export class Panel extends CustomComponent<PanelProps, PanelEvents> {
               static readonly hxName = "Panel"
             }`,
          )
        })

        function createPanelAnalyzer(attributes: string): Analyzer {
          const analyzer = createBuiltinAnalyzer()

          analyzer.setTypeProgramHosts(createNodeTypeProgramHosts([root]))
          analyzer.setFile({
            path: path.join(root, "Sidebar.hxm"),
            ext: EXT_TEMPLATE,
            name: "Sidebar",
            dimension: {},
            source: `<Component><Panel ${attributes} /></Component>`,
          })

          return analyzer
        }

        it("then accepts the props the base's type arguments declare", async () => {
          const result = await createPanelAnalyzer(`title="Filters" collapsed={true}`).analyze()

          expect(result).toEqual([])
        })

        it("then reports an undeclared prop", async () => {
          const result = await createPanelAnalyzer(`bogus={1}`).analyze()

          expect(result.map((entry) => entry.code)).toEqual(["HX_ANALYZER_0103"])
        })

        it("then exposes the props and events resolved through the base", async () => {
          const analyzer = createPanelAnalyzer(`title="Filters"`)
          await analyzer.analyze()

          const panel = analyzer.getComponents().find((info) => info.name === "Panel")

          expect(panel?.members.map((member) => member.name).sort()).toEqual(["collapsed", "title", "toggled"])
        })
      })

      describe("when its props type has a string index signature", () => {
        beforeAll(() => {
          fs.writeFileSync(
            path.join(root, "Signal.ts"),
            `import { Component } from "./componentBases"
             interface SignalProps { event: string; [field: string]: unknown }
             export class Signal extends Component<SignalProps> {
               static readonly hxName = "Signal"
             }`,
          )
        })

        function createSignalAnalyzer(attributes: string): Analyzer {
          const analyzer = createBuiltinAnalyzer()

          analyzer.setTypeProgramHosts(createNodeTypeProgramHosts([root]))
          analyzer.setFile({
            path: path.join(root, "Toolbar.hxm"),
            ext: EXT_TEMPLATE,
            name: "Toolbar",
            dimension: {},
            source: `<Component><Signal ${attributes} /></Component>`,
          })

          return analyzer
        }

        it("then accepts props its type does not name", async () => {
          const result = await createSignalAnalyzer(`event="saved" id={3} source="toolbar"`).analyze()

          expect(result).toEqual([])
        })

        it("then still checks the props it names", async () => {
          const result = await createSignalAnalyzer(`event={3}`).analyze()

          expect(result.map((entry) => entry.code)).toEqual(["HX_ANALYZER_0105"])
        })

        it("then exposes the component as open, with only the named members", async () => {
          const analyzer = createSignalAnalyzer(`event="saved"`)
          await analyzer.analyze()

          const signal = analyzer.getComponents().find((info) => info.name === "Signal")

          expect(signal?.open).toBe(true)
          expect(signal?.members.map((member) => member.name)).toEqual(["event"])
        })
      })
    })

    describe("when a component's props type declares a function member", () => {
      it("then reports the no-functions guardrail violation at the header", async () => {
        const analyzer = createBuiltinAnalyzer()

        analyzer.setTypeProgramHosts(createNodeTypeProgramHosts([root]))
        analyzer.setFile({
          path: path.join(root, "Fancy.hxm"),
          ext: EXT_TEMPLATE,
          name: "Fancy",
          dimension: {},
          source: `---
props: { onClick?: () => void }
---
<Component><span /></Component>`,
        })

        const result = await analyzer.analyze()

        expect(result.map((entry) => entry.code)).toContain("HX_ANALYZER_0101")
      })
    })

    describe("when a project writes its own statement and handler on the framework's bases", () => {
      beforeAll(() => {
        fs.writeFileSync(
          path.join(root, "componentBases.ts"),
          `export abstract class Component<TProps = object, TEvents = object> {
             declare protected readonly __props?: TProps
             declare protected readonly __events?: TEvents
           }`,
        )
        fs.writeFileSync(
          path.join(root, "statementBases.ts"),
          `import { Component } from "./componentBases"
           declare const statePathBrand: unique symbol
           declare const stateTargetBrand: unique symbol
           export type StatePath = string & { readonly [statePathBrand]: "StatePath" }
           export type StateTarget = string & { readonly [stateTargetBrand]: "StateTarget" }
           export abstract class Statement<TProps = object> extends Component<TProps> {}
           export abstract class Handler<TProps = object> extends Component<TProps> {}`,
        )
        fs.writeFileSync(
          path.join(root, "Reset.ts"),
          `import { Statement, type StateTarget } from "./statementBases"
           export class Reset extends Statement<{ target: StateTarget }> {
             static readonly hxName = "Reset"
           }`,
        )
        fs.writeFileSync(
          path.join(root, "OnPing.ts"),
          `import { Handler, type StatePath } from "./statementBases"
           export class OnPing extends Handler<{ readonly signal: StatePath }> {
             static readonly hxName = "OnPing"
           }`,
        )
      })

      function createPingAnalyzer(body: string): Analyzer {
        const analyzer = createBuiltinAnalyzer()

        analyzer.addMeta({
          schemaVersion: 1,
          components: ["button", "span"].map((name) => ({ name, dimension: {}, open: true })),
        })

        analyzer.setTypeProgramHosts(createNodeTypeProgramHosts([root]))
        analyzer.setFile({
          path: path.join(root, "Pinger.hxm"),
          ext: EXT_TEMPLATE,
          name: "Pinger",
          dimension: {},
          source: `<Component>${body}</Component>`,
        })

        return analyzer
      }

      it("then reads the role of each path its classes name from the marker types they declare", async () => {
        const analyzer = createPingAnalyzer(`<Reset target="draft" />`)
        await analyzer.analyze()

        const [reset, onPing] = ["Reset", "OnPing"].map((name) =>
          analyzer.getComponents().find((info) => info.name === name),
        )

        expect(reset?.members.map((member) => [member.name, member.role])).toEqual([["target", "stateTarget"]])
        expect(onPing?.members.map((member) => [member.name, member.role])).toEqual([["signal", "statePath"]])
      })

      it("then counts the path its statement writes as state of the template", async () => {
        const result = await createPingAnalyzer(
          `<button click.type={count} /><OnPing signal="count"><Reset target="draft" /></OnPing><span>{draft}</span>`,
        ).analyze()

        expect(result).toEqual([])
      })

      it("then checks the path its statement names", async () => {
        const result = await createPingAnalyzer(`<Reset target="1draft" />`).analyze()

        expect(result.map((entry) => entry.code)).toEqual(["HX_ANALYZER_0109"])
      })

      it("then expects statements among its handler's children", async () => {
        const result = await createPingAnalyzer(`<OnPing signal="count"><span /></OnPing>`).analyze()

        expect(result.map((entry) => entry.code)).toEqual(["HX_ANALYZER_0107"])
        expect(result[0].message).toContain(`'<span>' inside '<OnPing>'`)
      })

      it("then warns of a statement writing what its handler handles", async () => {
        const result = await createPingAnalyzer(`<OnPing signal="count"><Reset target="count" /></OnPing>`).analyze()

        expect(result.map((entry) => entry.code)).toEqual(["HX_ANALYZER_0110"])
        expect(result[0].message).toContain(`'count', written inside '<OnPing>'`)
      })
    })
  })
})
