import { ServerDocument } from "../../src/ServerDocument"
import { serializeAttributes } from "../../src/html/serializeAttributes"
import { serializeContent } from "../../src/html/serializeContent"

describe("serializeContent", () => {
  it("then escapes text so content cannot become markup", () => {
    const document = new ServerDocument()
    const node = document.createElement("p")

    document.insertChild(document.root, node, undefined)
    document.setText(node, "<script>alert(1)</script> & more")

    expect(serializeContent(document.root)).toBe("<p>&lt;script&gt;alert(1)&lt;/script&gt; &amp; more</p>")
  })

  it("then keeps a style sheet's text as CSS, only keeping it from closing the element", () => {
    const document = new ServerDocument()
    const node = document.createElement("style")

    document.insertChild(document.root, node, undefined)
    document.setText(node, '.a > .b { content: "</style>"; }')

    expect(serializeContent(document.root)).toBe('<style>.a > .b { content: "<\\/style>"; }</style>')
  })

  it("then renders a void element without content or closing tag", () => {
    const document = new ServerDocument()
    const node = document.createElement("input")

    document.insertChild(document.root, node, undefined)
    document.setAttribute(node, "type", "text")

    expect(serializeContent(document.root)).toBe('<input type="text">')
  })
})

describe("serializeAttributes", () => {
  it("then serializes classes, inline styles and attributes in write order", () => {
    const document = new ServerDocument()
    const node = document.createElement("div")

    document.setAttribute(node, "data-hx-1a2b", "")
    document.addClass(node, "hx-a")
    document.setStyleProperty(node, "--hx-p", "5")
    document.setStyleProperty(node, "color", "red")

    expect(serializeAttributes(node)).toBe('class="hx-a" style="--hx-p: 5; color: red" data-hx-1a2b=""')
  })

  it("then escapes values so state cannot break out of the markup", () => {
    const document = new ServerDocument()
    const node = document.createElement("div")

    document.setAttribute(node, "data-x", '"><script>')
    document.setStyleProperty(node, "--hx-title", '"Say \\"hi\\" <b>"')

    expect(serializeAttributes(node)).toBe(
      'style="--hx-title: &quot;Say \\&quot;hi\\&quot; &lt;b&gt;&quot;" data-x="&quot;&gt;&lt;script&gt;"',
    )
  })

  it("then leaves out a name that could not stand in markup", () => {
    const document = new ServerDocument()
    const node = document.createElement("div")

    document.setAttribute(node, 'x" onload="alert(1)', "")
    document.setAttribute(node, "title", "ok")

    expect(serializeAttributes(node)).toBe('title="ok"')
  })
})
