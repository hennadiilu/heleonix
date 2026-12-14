import type { Component } from "@heleonix/hx-core"
import type { IBindingExpression, IComponentOverride, IComponentProperty, IComponentUsage } from "@heleonix/hx-language"
import { ComponentManager } from "../../src/components/ComponentManager"
import type { StateManager } from "../../src/state/StateManager"
import { Step, TestApplication, literal, property, setTemplate, settle, state, templates } from "./statementFakes"

interface User {
  id: string
  name: string
}

const ann: User = { id: "a", name: "Ann" }
const bob: User = { id: "b", name: "Bob" }
const cy: User = { id: "c", name: "Cy" }

// An item template logging its item's name and position as it is built.
const row: IComponentUsage = {
  tag: "Step",
  properties: [property("label", state("item.name")), property("value", state("index"))],
}

function list(
  items: IBindingExpression,
  options: { key?: string; extras?: IComponentProperty[]; item?: IComponentOverride } = {},
): IComponentUsage {
  const properties = [property("items", items), ...(options.extras ?? [])]

  if (options.key !== undefined) {
    properties.push(property("key", literal(options.key)))
  }

  return {
    tag: "List",
    name: "users",
    properties,
    overrides: [options.item ?? { target: "Item", children: [row] }],
  }
}

describe("List", () => {
  let app: TestApplication

  function findList(): Component {
    return app.getRoot()!.children[0]
  }

  // The items, by key: an item is named by its key, after the marker the list
  // starts each item's name with.
  function readNames(): (string | undefined)[] {
    return findList().children.map((child) => child.usage.name?.slice(1))
  }

  // The items updated from now on, by key.
  function watchUpdates(): () => (string | undefined)[] {
    const update = spyOn(ComponentManager.prototype, "update").and.callThrough()

    return () =>
      update.calls
        .allArgs()
        .filter(([child]) => child.usage.tag === "Item")
        .map(([child]) => child.usage.name?.slice(1))
  }

  beforeEach(() => {
    templates.clear()
    templates.set("Step", { tag: "Step", dimension: {}, type: "Step" })
    Step.log = []
    Step.gate = undefined
    app = new TestApplication()
  })

  afterEach(() => {
    app.stop()
  })

  describe("given items with a key", () => {
    beforeEach(() => {
      setTemplate("TestApplication", [list(state("users"), { key: "id" })])
      app.write("users", [ann, bob])
    })

    it("then renders each item with its Item, in order, reading the item and its position", async () => {
      await app.start()

      expect(Step.log).toEqual(["Ann=0", "Bob=1"])
      expect(readNames()).toEqual(["a", "b"])
      expect(app.read("users.$b:item")).toEqual(bob)
    })

    it("then builds only an added item and destroys only a removed one", async () => {
      await app.start()
      Step.log = []

      app.write("users", [ann, cy])
      await settle()

      expect(Step.log).toEqual(["Cy=1", "Bob destroyed"])
      expect(readNames()).toEqual(["a", "c"])
    })

    it("then moves an item with its component, giving it its new position without updating it", async () => {
      await app.start()
      Step.log = []
      const updated = watchUpdates()

      app.write("users", [bob, ann])
      await settle()

      expect(Step.log).toEqual([])
      expect(readNames()).toEqual(["b", "a"])
      expect(app.read("users.$a:index")).toBe(1)
      expect(app.read("users.$a:item")).toEqual(ann)
      expect(updated()).toEqual([])
    })

    it("then never hands a moving item another's value, not even before the list renders the move", async () => {
      app.write("users", [ann, bob, cy])
      await app.start()
      const seen = app.watch("users.$c:item")

      app.write("users", [ann, cy])

      expect(app.read("users.$c:item")).toEqual(cy)
      expect(app.read("users.$c:index")).toBe(1)
      expect(seen).toEqual([])

      await settle()

      expect(readNames()).toEqual(["a", "c"])
      expect(seen).toEqual([])
    })

    for (const [kind, readId] of [
      ["strings", (index: number) => `u${index}`],
      ["numbers", (index: number) => index],
    ] as const) {
      it(`then follows an item keyed by ${kind} moved farther than it is looked for around where it stood`, async () => {
        const users = Array.from({ length: 80 }, (_, index) => ({ id: readId(index), name: `U${index}` }))

        app.write("users", users)
        await app.start()

        app.write("users", [...users.slice(1), users[0]])

        expect(app.read(`users.$${readId(0)}:index`)).toBe(79)
        expect(app.read(`users.$${readId(0)}:item`)).toEqual(users[0])
        expect(app.read(`users.$${readId(1)}:index`)).toBe(0)
      })
    }

    it("then removes an item from among many, each after it keeping its component and taking its new position", async () => {
      const users = Array.from({ length: 30 }, (_, index) => ({ id: `u${index}`, name: `U${index}` }))

      app.write("users", users)
      await app.start()
      Step.log = []
      const updated = watchUpdates()

      app.write("users", [...users.slice(0, 5), ...users.slice(6)])
      await settle()

      expect(Step.log).toEqual(["U5 destroyed"])
      expect(updated()).toEqual([])
      expect(readNames()).toEqual(users.filter((_, index) => index !== 5).map((user) => user.id))
      expect(app.read("users.$u6:index")).toBe(5)
      expect(app.read("users.$u29:index")).toBe(28)
      expect(app.read("users.$u29:item")).toEqual(users[29])
    })

    it("then writes what an item writes inside its item at the position it moved to", async () => {
      app.write("users", [ann, bob, cy])
      await app.start()

      app.write("users", [cy, ann, bob])
      await settle()
      app.write("users.$a:item.name", "Anna")
      await settle()

      expect(app.read("users")).toEqual([cy, { id: "a", name: "Anna" }, bob])
      expect(readNames()).toEqual(["c", "a", "b"])
    })

    it("then reorders the items without updating any of them", async () => {
      app.write("users", [ann, bob, cy])
      await app.start()
      const updated = watchUpdates()

      app.write("users", [ann, cy, bob])
      await settle()

      expect(readNames()).toEqual(["a", "c", "b"])
      expect(app.read("users.$b:index")).toBe(2)
      expect(updated()).toEqual([])
    })

    it("then leaves every item as it is when a field of one changes", async () => {
      await app.start()
      const updated = watchUpdates()

      app.write("users", [ann, { ...bob, name: "Bobby" }])
      await settle()

      expect(updated()).toEqual([])
      expect(app.read("users.$b:item.name")).toBe("Bobby")
    })

    it("then writes what an item writes inside its item back into the items, leaving the old ones as they were", async () => {
      const users = [ann, bob]

      app.write("users", users)
      await app.start()

      app.write("users.$a:item.name", "Anna")
      await settle()

      expect(app.read("users")).toEqual([{ id: "a", name: "Anna" }, bob])
      expect(users).toEqual([ann, bob])
      expect(ann.name).toBe("Ann")
      expect(readNames()).toEqual(["a", "b"])
    })

    it("then updates every item when a dimension switch updates it", async () => {
      await app.start()
      const updated = watchUpdates()

      await app.changeDimension({ culture: "uk-UA" })
      await settle()

      expect(updated()).toEqual(jasmine.arrayContaining(["a", "b"]))
    })
  })

  describe("given items without a key", () => {
    it("then matches each item by its position", async () => {
      setTemplate("TestApplication", [list(state("users"))])
      app.write("users", [ann, bob])

      await app.start()
      Step.log = []

      app.write("users", [bob, ann])
      await settle()

      expect(Step.log).toEqual([])
      expect(readNames()).toEqual(["0", "1"])
      expect(app.read("users.$0:item.name")).toBe("Bob")
    })
  })

  describe("given items that are not an array", () => {
    it("then renders nothing until they are", async () => {
      setTemplate("TestApplication", [list(state("users"), { key: "id" })])

      await app.start()

      expect(Step.log).toEqual([])

      app.write("users", [ann])
      await settle()

      expect(Step.log).toEqual(["Ann=0"])
    })
  })

  describe("given other Item: properties", () => {
    it("then gives each of them to every item, both ways", async () => {
      setTemplate("TestApplication", [
        list(state("users"), { key: "id", extras: [property("Item:selected", state("selectedId"))] }),
      ])
      app.write("users", [ann, bob])
      app.write("selectedId", "b")

      await app.start()

      expect(app.read("users.$a:selected")).toBe("b")
      expect(app.read("users.$b:selected")).toBe("b")

      app.write("users.$a:selected", "a")
      await settle()

      expect(app.read("selectedId")).toBe("a")
      expect(app.read("users.$b:selected")).toBe("a")
    })

    it("then has every item reach them at the list's own node, binding none of them per item", async () => {
      setTemplate("TestApplication", [
        list(state("users"), {
          key: "id",
          extras: [property("Item:selected", state("selectedId"))],
          item: {
            target: "Item",
            children: [
              {
                tag: "Step",
                properties: [property("label", state("item.name")), property("value", state("selected"))],
              },
            ],
          },
        }),
      ])
      app.write("users", [ann, bob])
      app.write("selectedId", "b")

      await app.start()

      const store = (app as unknown as { state: StateManager }).state
      const node = store.findInterestNode("TestApplication.users.Item:selected")

      expect(Step.log).toEqual(['Ann="b"', 'Bob="b"'])
      expect(node).toBeDefined()
      expect(store.findInterestNode("TestApplication.users.$a:selected")).toBe(node)
      expect(store.findInterestNode("TestApplication.users.$b:selected")).toBe(node)
    })
  })

  describe("given selected", () => {
    const selectRow: IComponentUsage = {
      tag: "Step",
      properties: [property("label", state("item.name")), property("value", state("isSelected"))],
    }

    function selectList(selected: IBindingExpression, isKeyed = true): IComponentUsage {
      return list(state("users"), {
        key: isKeyed ? "id" : undefined,
        extras: [property("selected", selected)],
        item: { target: "Item", children: [selectRow] },
      })
    }

    it("then tells each item whether it is selected, only the items changing when the selection does", async () => {
      setTemplate("TestApplication", [selectList(state("selectedId"))])
      app.write("users", [ann, bob, cy])
      app.write("selectedId", "b")

      await app.start()

      const changed = [
        app.watch("users.$a:isSelected"),
        app.watch("users.$b:isSelected"),
        app.watch("users.$c:isSelected"),
      ]

      app.write("selectedId", "a")
      await settle()

      expect(Step.log).toEqual(["Ann=false", "Bob=true", "Cy=false"])
      expect(changed).toEqual([[true], [false], []])
    })

    it("then selects an item writing its isSelected in place of the one selected, and none once it takes itself out", async () => {
      setTemplate("TestApplication", [selectList(state("selectedId"))])
      app.write("users", [ann, bob, cy])
      app.write("selectedId", "b")

      await app.start()

      app.write("users.$c:isSelected", true)
      await settle()

      expect(app.read("selectedId")).toBe("c")
      expect(app.read("users.$b:isSelected")).toBeFalse()

      app.write("users.$c:isSelected", false)
      await settle()

      expect(app.read("selectedId")).toBeUndefined()
    })

    it("then adds items to an array of the selected and takes them out, as they write their isSelected", async () => {
      setTemplate("TestApplication", [selectList(state("selectedIds"))])
      app.write("users", [ann, bob, cy])
      app.write("selectedIds", ["a"])

      await app.start()

      app.write("users.$b:isSelected", true)
      app.write("users.$a:isSelected", false)
      await settle()

      expect(app.read("selectedIds")).toEqual(["b"])

      app.write("selectedIds", ["c"])
      await settle()

      expect([
        app.read("users.$a:isSelected"),
        app.read("users.$b:isSelected"),
        app.read("users.$c:isSelected"),
      ]).toEqual([false, false, true])
    })

    it("then selects the items themselves without a key", async () => {
      setTemplate("TestApplication", [selectList(state("selectedUser"), false)])
      app.write("users", [ann, bob])
      app.write("selectedUser", bob)

      await app.start()

      expect(Step.log).toEqual(["Ann=false", "Bob=true"])

      app.write("users.$0:isSelected", true)
      await settle()

      expect(app.read("selectedUser")).toBe(ann)
    })
  })

  describe("given no Item:Component", () => {
    it("then gives every bare Item its item and its position, rendering nothing", async () => {
      setTemplate("TestApplication", [{ ...list(state("users"), { key: "id" }), overrides: [] }])
      app.write("users", [ann, bob])

      await app.start()

      expect(Step.log).toEqual([])
      expect(readNames()).toEqual(["a", "b"])
      expect(findList().children[1].constructor.name).toBe("Item")
      expect(app.read("users.$b:item")).toEqual(bob)
      expect(app.read("users.$b:index")).toBe(1)
    })
  })

  describe("given Item:Component naming a component", () => {
    it("then renders each item with that component", async () => {
      setTemplate("UserRow", [row])
      setTemplate("TestApplication", [
        list(state("users"), { key: "id", item: { target: "Item", binding: literal("UserRow") } }),
      ])
      app.write("users", [ann, bob])

      await app.start()

      expect(Step.log).toEqual(["Ann=0", "Bob=1"])
    })
  })

  describe("given an item keyed the way a part of the list is named", () => {
    it("then renders it with Item, not with that part", async () => {
      setTemplate("TestApplication", [
        {
          ...list(state("users"), { key: "id" }),
          overrides: [
            { target: "Item", children: [row] },
            { target: "Empty", children: [{ tag: "Step", properties: [property("label", literal("empty"))] }] },
          ],
        },
      ])
      app.write("users", [{ id: "Empty", name: "Ann" }])

      await app.start()

      expect(Step.log).toEqual(["Ann=0"])
    })
  })

  describe("given items whose keys do not tell them apart", () => {
    it("then fails on two items sharing a key", async () => {
      setTemplate("TestApplication", [list(state("users"), { key: "id" })])
      app.write("users", [ann, { ...bob, id: "a" }])

      await expectAsync(app.start()).toBeRejectedWith(jasmine.objectContaining({ code: "HX_CORE_0210" }))
    })

    it("then fails on an item without its key", async () => {
      setTemplate("TestApplication", [list(state("users"), { key: "id" })])
      app.write("users", [ann, { name: "Nobody" }])

      await expectAsync(app.start()).toBeRejectedWith(jasmine.objectContaining({ code: "HX_CORE_0210" }))
    })
  })
})
