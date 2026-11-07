# @heleonix/hx-compiler-themes

Compiler for Heleonix theme files (`*.hxt`).

A theme file is named after its theme (`Ocean.hxt`, with dimension overlays such as `Ocean.customer2.hxt`). Its
blocks are token groups and its `name: value;` declarations are tokens, in whatever structure the theme defines;
`@keyframes`, `@font-face` and `@counter-style` blocks compile beside the tokens. The frontmatter may carry `usage`
(`extend` | `override`, how the file merges with the theme's less specific files) and `base` (the theme this one is
built on). A file of frontmatter alone is valid - an overlay that only picks another base for its dimension.

```ts
import { ThemeCompiler } from "@heleonix/hx-compiler-themes"

const compiler = new ThemeCompiler()
const definition = await compiler.compile("---\nbase: Ocean\n---\nBrand { accent: #7c3aed; }", {}, { name: "Shop" })
// { name: "Shop", dimension: {}, base: "Ocean", tokens: { Brand: { accent: "#7c3aed" } } }
```

See the THEMES section of the repository README for the full format.
