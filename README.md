# Heleonix

Flexible declarative framework for web sites and web applications.

## Install

TBD

## TODO

### IMPLEMENT

    - @heleonix/testing wrapped mocks, auto deep mocks, auto shallow mocks, manual mocks
        ○ @heleonix/testing-jasmine
        ○ @heleonix/testing-jest
    - Store full path to each view being rendered in the presenter and pass it to an exception if any
    - Review all implementation and implement validation functions which throw exceptions for all components and all cases
    - Use Object.is to compare values in setters of data, property, state decorators

### DIMENSION

Dimension is an object with string values, which splits resources of applications:

```json
{
  "env": "dev",
  "customer": "customer1",
  "culture": "uk-UK"
}
```

In webpack plugins dimensions are specified as below:

```javascript
;[
  {
    name: "customer",
    values: ["customer1", "customer2", "customer3"],
  },
  {
    name: "culture",
    values: ["en-US", "uk-UK"],
  },
  {
    name: "env",
    values: ["dev", "test", "prod"],
  },
]
```

Dimension-specific files are named in format:

MyFile.ext
MyFile.uk-UK.customer1.dev.ext
MyFile.uk-UK.ext
MyFile.dev.ext
MyFile.customer1.ext

A file applies only when the application declares every dimension and value its name carries; a file for any other
dimension or value is never picked up. A package may therefore ship variants for dimensions an application does not
support, and the application simply does not see them.

### MERGEABLE

Mergeable resources for more specific dimensions can just override or add less specific dimensions to avoid full re-definitions and duplicates.

Mergeable are:

- dictionaries
- configs
- themes
- styles

### DICTIONARIES (Mergeable): \*.hxd

Mergeable means dictionaries for more specific dimensions can just override or add less specific dimensions to avoid
full re-definitions and duplicates.

Buttons.en-US.hxd
Buttons.en-US.customer1.hxd
Buttons.en-GB.customer1.hxd

Buttons.en-US.customer2.hxd:

```jsonc
---
usage: override
---
{
  "Add": "Add",
  "Remove": "Remove",
  // comments
  "Ok": "Ok {usertitle}",
  /*
  comments
  here
  */
  "OkOrCancel": "Hi {username}! Are you {@Buttons.Ok} or {@BaseControls.Cancel}?"
}
```

Compiled into:

```json
{
  "name": "Buttons",
  "dimension": {
    "culture": "en-US",
    "customer": "customer2"
  },
  "usage": "override",
  "items": {
    "Add": "Add",
    "Remove": "Remove",
    "Ok": "OK {usertitle}",
    "OkOrCancel": "Hi {username}! Are you {@Buttons.Ok} or {@BaseControls.Cancel}?"
  }
}
```

Buttons.en-US.customer2.test.hxd

```jsonc
---
usage: extend
---
{
  "Add": "Add Test"
}
```

Compiled into:

```json
{
  "name": "Buttons",
  "dimension": {
    "culture": "en-US",
    "customer": "customer2",
    "env": "test"
  },
  "usage": "extend",
  "items": {
    "Add": "Add Test"
  }
}
```

An entry's references and parameters are checked by builds and editors: a `{@Dictionary.entry}` no dictionary has is
an error (`HX_ANALYZER_0002`), and a `{param}` reads the state of the templates reading the entry - one none of them
has is reported (`HX_ANALYZER_0027`, a warning), a control path (`{card:title}`) naming a control none of them
builds as well (`HX_ANALYZER_0026`, a warning).

### CONFIGS (Mergeable): \*.hxc

```jsonc
---
usage: extend
---
{
  "Cfg1": 111,
  // comments
  /*
  comments
  */
  "Array": [1, 2, 3]
}
```

### METADATA: hx.meta.json

Each package ships **one** compiled metadata manifest under the `hxmeta` export condition — the compile-time channel
consumed by build validation, editors and docs generation. It is never a runtime payload, and there are no per-file
sidecars: metadata's consumers always need the whole package index, and one artifact cannot drift against itself.

```jsonc
{
  "schemaVersion": 1,
  "package": "@acme/ui",
  "version": "1.0.0",
  // doc comments of every kind, joined to definitions by kind + name + dimension
  "docs": [{ "kind": "component", "name": "Greeting", "dimension": {}, "docs": { "summary": "..." } }],
  // component contracts: props/events resolved to member facts (see below), per dimension file.
  // `open` marks a component that also accepts attributes beyond its enumerated set (native elements).
  "components": [
    {
      "name": "Greeting",
      "dimension": {},
      "docs": "* Greets the current user.",
      "props": [
        {
          "name": "variant",
          "optional": true,
          "kind": "enum",
          "enumValues": ["primary", "default"],
          "isFunction": false,
        },
      ],
      // what its template builds in its own scope, which an override on a usage of it can target, and what each
      // part is given, typed as the template's state types it
      "parts": [
        {
          "tag": "Row",
          "name": "first",
          "props": [{ "name": "label", "optional": false, "kind": "string", "isFunction": false }],
          "overrides": { "label": "FancyLabel" },
        },
      ],
    },
    {
      // a programmatic component's type parameters, inferred at each usage from what it binds
      "name": "List",
      "dimension": {},
      "typeParameters": ["T"],
      "props": [
        {
          "name": "items",
          "optional": false,
          "kind": "array",
          "element": { "kind": "unknown", "parameter": "T" },
          "isFunction": false,
        },
      ],
      "parts": [
        {
          "tag": "Item",
          "props": [{ "name": "item", "optional": false, "kind": "unknown", "parameter": "T", "isFunction": false }],
        },
      ],
    },
  ],
  // events every component of the manifest raises besides its own `events` - the global event handlers
  // native elements share, listed once rather than per element
  "events": [{ "name": "click", "optional": true, "kind": "object", "isFunction": false }],
  // converter/action contracts from discovered TypeScript classes: name + resolved params; a converter's value and
  // result types too, when its TValue/TReturn say more than `unknown`
  "converters": [
    {
      "name": "Truncate",
      "params": [{ "name": "length", "optional": false, "kind": "number", "isFunction": false }],
      "value": { "kind": "string" },
      "result": { "kind": "string" },
    },
  ],
  "actions": [
    { "name": "Submit", "params": [{ "name": "id", "optional": false, "kind": "number", "isFunction": false }] },
  ],
}
```

- Every section is optional; consumers read the facets they understand. `schemaVersion` is first so consumers can
  detect incompatible manifests.
- A component's events are named as they are bound, without an `on` prefix: `click.clientX={x}`,
  `<OnRaising event="add:click">`. Editors complete them apart from props - as captures, as reads of a control, and as
  the event a handler handles.
- **Member facts** (`props`/`events`/`params` entries) are resolved from the TypeScript types at the _producing_
  package's build time — `{ name, optional, kind, enumValues?, members?, open?, element?, parameter?, isFunction,
readonly?, role?, docs? }` where `kind` is one of `string | number | boolean | enum | object | array | unknown`. They
  are recursive: an object's `members` and an array's `element` are facts in turn (`open` marks an object taking
  members it does not name), down to a depth and never into a library type such as `Date`, which stays an opaque
  `object`. `parameter` names the type parameter a generic contract leaves open (`T`). Shipping resolved facts (not raw
  type text) lets a consuming package validate usages without re-resolving the library's TypeScript sources.
- `role` is what a member's text stands for, from the type it is declared with: static text naming something -
  `StatePath` → `statePath`, `StateTarget` → `stateTarget`, `EventPath` → `eventPath`, `EventName` → `eventName`,
  `StatePattern` → `statePattern`, `EventPattern` → `eventPattern`, `ActionName` → `actionName` (see _Statements and
  handlers_) - a style qualifier's `BindingSource` → `bindingSource`, a `{...}` source or literal text (see _Styles_) -
  or what a handler writes of an occurrence it handles, `HandledValue` → `handledValue`, typed by what its pattern
  reaches. A component entry's `statement: true` / `handler: true` mark a class extending `Statement` / `Handler`.
  Builds and editors check and complete by these facts alone, never by a tag name, so a package's own statements and
  handlers are checked like the framework's.
- hx-core ships its builtins' contracts the same way, in its own `hx.meta.json` generated at its build, so every package
  depending on it checks `<If>`, `<List>`, `<Item>`, `<Raise>`, `<Update>`, `<Execute>`, `<OnRaising>`, `<OnUpdating>`
  as it checks any component, and `@hx-if`, `@hx-on-raising`, `@hx-on-updating` as it checks any style qualifier
  (`qualifiers`, a pulse qualifier's entry marked `pulse: true`). Their names are reserved: a component file named like one, `Item.hxm` or
  `List.en-US.hxm`, would take the builtin's place in every template, so the analyzer rejects it (`HX_ANALYZER_0022`).
- Every template has a component entry, a contract or not: without `props` and `events` it takes any property, as a
  template without a header does, while `"props": []` is a contract taking none.
- `parts` lists each usage a template builds in its own scope - `{ tag, name?, props?, overrides? }`, `props` what the
  usage gives it, typed as the package's analysis types the template's state (left out when the manifest is built
  without one), `overrides` what each override the usage gives puts in place: a component's name, `""` for nothing, an
  inline template's parts, or `null` for a dictionary or config entry, which only the running application resolves. A
  consuming package resolves override targets into the component through it, and types what a component it puts in a
  part's place receives (see _Component overrides_ and _Typed state_). A programmatic component's `parts` come from its
  part contracts (`TParts`); one declaring none has no `parts`, and overrides on it go unchecked.
- Authority is per-facet: contracts validate at error grade, docs never affect compilation — stripping any facet only
  degrades tooling, never behavior.
- Emitted by the build plugin (`emitMeta: true` -> `hx.meta.json` in `output.path`); sections are sorted so the
  artifact doesn't churn with scan order. A package's manifest describes its own sources only.
- Editors read a package inside the open workspace from its TypeScript sources instead (every `tsconfig.json` project
  there), so its converters, actions, qualifiers and programmatic components are live without a rebuild. A dependency
  linked in from outside the workspace can be read the same way on request; its manifest's
  `converters`/`actions`/`qualifiers` are then superseded, every other section still applies. What is found about a
  class's contract - a function in a component's props, a class without `hxName` - shows in its TypeScript source, at
  the declaration at fault, once its package is analyzed: one of its templates is open, or one of its sources saved.
- Editors validate a file the way its package's build does: against the package and what it depends on (workspace
  packages read live, installed ones through their manifests) - a library never sees the components, dictionaries,
  converters or theme tokens of the applications using it. Usage-wide facts (find references, unused entries) still
  span the workspace, since a package's users are its dependents.

Shared, reusable prop/param types are ordinary **TypeScript** types in `.ts` modules (enums, string-literal unions,
interfaces), referenced from a component/converter/action — there is no separate DSL type format. See _Typings
frontmatter_ under COMPONENTS and the CONVERTERS/ACTIONS sections.

### CONFIGURATION: hx.config.json

One file read alike by builds (the bundler plugins), editors (the language server) and tooling, so a package compiles
and validates the same everywhere. It holds the project's decisions only - which packages exist and what they depend
on still come from `package.json` and the workspace's own manifests. Without one, conventions apply.

```jsonc
// apps/web/hx.config.json
{
  "extends": "../../hx.config.json", // a path, or a file of an installed package
  "include": ["src"], // the directories holding the sources to compile (default: this file's directory)
  "exclude": ["fixtures"], // folder names, or paths; replaces the default ["node_modules"]
  "dimensions": "./hx.dimensions.json", // or the definitions inline
  "typescript": {
    "projects": ["**/tsconfig.json"], // where editors find converters, actions, qualifiers, components
    "exclude": ["**/*.spec.ts"], // sources left out of that discovery (and of the package's hx.meta.json)
    "linkedPackages": false, // also read dependencies linked in from outside the workspace
  },
  "diagnostics": {
    "severity": { "HX_ANALYZER_0002": "warning", "HX_LANGUAGE_SERVER_0001": "off" },
    "failOnWarnings": false,
  },
}
```

- **Lookup**: the nearest `hx.config.json` at or above a package governs it. A file merges over the one it `extends`
  key by key (`diagnostics.severity` code by code); relative paths resolve against the file declaring them, as in
  `tsconfig`. A monorepo keeps shared policy (dimensions, severities) in a root file, and each package's own file
  extends it and declares its `include`.
- **Severity**: a level per diagnostic code - the code an editor shows and a build prints - replaces the diagnostic's
  own in builds and editors alike. Builds fail on `error` and report `warning` (failing on it too with
  `failOnWarnings`); `information` and `hint` show in editors only; `off` silences a diagnostic everywhere. Editor-only
  checks have codes too (`HX_LANGUAGE_SERVER_0001`: an entry nothing references, which only the workspace-wide view of
  an editor can tell).
- **Precedence**: a bundler plugin's explicit options win over the file; editor settings apply only where no file
  sets a value. A file that fails to load counts as none - the defaults apply - and is reported as an error on the
  file at fault (a build error in a build, a diagnostic in an editor).
- **Live**: every reader watches the files a configuration was read from (the dimensions file it names included)
  and where one may yet appear: a watching build rebuilds, an editor re-reads - applying unsaved edits as typed.
- **Format**: JSON with comments and trailing commas - no code runs to read it, so editors read it in untrusted
  workspaces and tooling can rewrite it.
- **Workspace**: a monorepo's packages are those its manifest declares (`pnpm-workspace.yaml`, `package.json`
  `workspaces`, `lerna.json`); without one, every folder holding a `package.json`. Each package depends on the
  others by name.

### STYLES (Mergeable): \*.hxs

Style is applied as class="auto generated classes" to the root native html elements only, i.e.:

```xml
<div class="auto generated classes">
	<button />
	<button />
	<button />
</div>
```

OR

```xml
<li class="auto generated classes">one</li>
<li class="auto generated classes">two</li>
<li class="auto generated classes">three</li>
```

`*.hxs` uses a **custom CSS-subset syntax** (not XML), parsed by a dependency-free grammar shared with `*.hxt`. A
`{...}` interpolation is a **binding source** — the same grammar as a `*.hxm` braced attribute value, plus theme tokens:
`{someProp}` (a component property / state path), `{@Dictionary.key}` (a dictionary reference), `{#Config.path}` (a
config reference) and `{$Theme.token}` (a theme token). Both **CSS declaration values and qualifier arguments** use it.
When a bound source changes — a property, or a dictionary/config/theme under a culture/dimension switch — the style
re-renders automatically.

Syntax rules:

- **Declarations are CSS**: `padding: {$Spacing.xs};`. Values are raw CSS text with optional `{...}` binding-source
  interpolations — `{prop}` (state), `{@Dict.key}` (dictionary), `{#Config.path}` (config), `{$Theme.token}` (theme);
  the surrounding text is literal. A source inside a quoted string is inserted as text (`content: '{@Labels.required}'`,
  `content: 'Hi, {name}'`); outside quotes it is a raw CSS value (`gap: {#Layout.gap}`, `width: {size}px`).
- **Native CSS spelling for what CSS already has**: pseudo-classes/elements (`:hover`, `::before`), media
  (`@media (...)`), keyframes (`@keyframes`). They are recognized and compiled to platform-neutral signatures.
- **`@hx-*(named: args)` blocks for framework qualifiers** - concepts CSS has no syntax for: `@hx-if` (property
  conditions), `@hx-style` (component-scoped rules), `@hx-on-raising` / `@hx-on-updating` (a pulse on an event or a
  change) and a project's own. The `@hx-` namespace never collides with a current or future CSS at-rule.
- A block is introduced by a pseudo (`:hover`) or an at-rule (`@media (...)`, `@hx-*(...)`); after an identifier `:`
  begins a declaration and `{` begins a block, so the two never clash.
- Nesting means AND: `:hover { @media (...) { ... } }` applies on hover AND matching media.
- `@hx-if(value: {subject})` applies its declarations while the subject is truthy. The subject is the `value:` argument — a `{...}` binding source, with `*.hxm` addressing
  (`{sub.subsub:isInvalid}`) — the same argument name as the `<If value={...}>` / `<Switch value={...}>` builtins in
  \*.hxm, so the condition grammar is identical across both formats. Comparison arguments test it against an operand:
  `@hx-if(value: {variant}, is: {'primary'})`, `@hx-if(value: {variant}, isNot: {'danger'})`. Operands are one value
  expression each: a literal (`3`, `true`, a string literal `'primary'` checked against the subject's enum, raw CSS
  text — equality is strict lexical/numeric, never unit-aware, so `12px` != `1em`), or any `{...}` binding source —
  `{other.prop}` (another property, for selected-item/active-state styling), `{@Dict.key}`, `{#Config.path}` or
  `{$Theme.token}`. Braces are what make a binding source: bare argument text is always a literal — a number or
  boolean as typed, anything else the raw text itself — so `is: primary` is the text `primary`, never a property.
  Sources resolve relative to the component exactly as `*.hxm` bindings do, so the rule re-evaluates when any property
  it reads changes — including one a dictionary or config entry interpolates — and dictionary/config/theme operands
  re-resolve under a culture/dimension switch. A **boolean** operand is the
  one that does not compare strictly: it tests the subject's truthiness, so `is: {true}` is the bare condition spelled
  out and `is: {false}` / `isNot: {true}` is its negation, for a subject of any type. (Strict equality against a
  boolean would be dead for every non-boolean subject, so nothing is given up.) That is the whole of negation — there is
  no separate negated qualifier. One subject per qualifier; multiple conditions nest (nesting means AND). No operators or
  expressions inside braces — anything more is computed state authored in \*.hxm. On web the runtime toggles a `data-`
  attribute on the root element, selected via `[data-...]` - no class regeneration.
- `@hx-style(for: path)` scopes declarations to child components, with the same name resolution as in \*.hxm. Each path
  segment steps one template level - the elements a control stands in add none, so a control inside an element of the
  template is reached by its own name - and is either a control name (a specific instance) or a component type (every
  instance assignable to that type - is-a matching, so a type also covers components derived from it), so instances and
  types mix freely: `for: add` targets the child named `add`, `for: CustomSubCmpnt.Button` targets all Buttons inside
  the sub-component, `for: some.descendant.Button.text` targets the `text` component inside every Button inside the
  `descendant` inside `some`. A control named the same as a component type at the same level is an error, as in \*.hxm.
  `*` stands for every control of a level: `@hx-style(for: *)` targets every component the template builds, whatever
  elements it stands in, and mid-path `for: some.*.text` targets the `text` inside every control of `some`. Scopes always target component boundaries, never raw DOM
  inside a child.
- `Children` (the content-projection component) is an ordinary type segment too. `for: Children` targets the components
  projected into this component at its usage site - for `<MyCmpnt><div /><span /><SomeCmpnt /></MyCmpnt>` the `div`,
  `span` and `SomeCmpnt` receive the classes: the slot renders no element of its own, so per the component-boundary
  rule the styling lands on the projected children's roots. `for: sub.Children` targets the content projected into the
  `sub` component, and further segments resolve within that projected content, like after any other segment:
  `for: sub.Children.subsub` targets the component named `subsub` among the children passed to `sub`. Merge usage is file-level only (frontmatter): scoped groups always merge per-declaration across
  dimensions; use CSS reset values (`none`, `unset`, `initial`) to drop inherited declarations.
- Comments are `/* block */` and `// line` (part of the grammar shared with \*.hxt). Inside quoted strings and balanced
  parens they are value text, not comments - `url(https://...)` and `content: '/*'` are safe.
- A style is a function of state: events are handled in \*.hxm and update properties, and styles react to properties
  via `@hx-if` and `{prop}` bindings, so a lasting change always comes from state and merges cleanly across dimensions.
  What an event or a change adds on its own is a passing effect: `@hx-on-raising` and `@hx-on-updating` apply their
  rules for a pulse, after which the component settles back to the styling its state gives it (see Pulses below).
- Since CSS cannot concatenate `var()` with a unit, `{someProp}px` compiles to `calc(var(--hx-<hash>) * 1px)`.

Multiple roots (when a component definition has several root elements or components):

- `for` paths resolve against the component's own definition, and roots are part of it: `@hx-style(for: header)`
  targets the root named `header` itself. A control inside a root element stands in the same template, so it is reached
  by its own name (`for: menu`); one inside a root component, through that component (`header.menu`), like any other
  scope path.
- Bare top-level declarations (outside any `@hx-style`) apply to every root - this is where common styles live. `{prop}`
  CSS variables and `@hx-if` `data-*` attributes are likewise set on every root, so conditions and bindings behave
  identically on each root.
- Bind a whole block to one root with `@hx-style(for: header) { ... }`; `for` paths nested inside resolve relative to it
  (`@hx-style(for: menu.item)` inside targets `header.menu.item`). A root name that does not exist in the \*.hxm is a
  compile error.
- A root that is itself a component receives the classes on its own root elements, recursively, per the
  component-boundary rule. `@hx-style(for: *)` includes component roots: they are among the components the definition builds.
- There is no implicit wrapper box around multiple roots: a declaration like `display: flex` applies to each root
  individually, not around them. When a single box is needed, add a wrapper root element in the \*.hxm.

```xml
<!-- MyComponent.hxm -->
<Component>
    <Header name="head" />
    <section name="body">...</section>
</Component>
```

MyComponent.hxs:

```css
color: {$Colors.Text.default};
font-family: {$Type.Body.family};

@hx-style(for: head) {
  position: sticky;
  /* 'item' inside the 'menu' the Header named 'head' builds */
  @hx-style(for: menu.item) { padding: {$Spacing.xs}; }
}

@hx-style(for: body) { overflow: auto; }

/* 'text' inside every Button the template builds - those inside the 'body' section too */
@hx-style(for: Button.text) { font-size: {$Type.Body.size}; }
```

Compiled into (a nested `@hx-style` `for` path resolves relative to its parent, so `menu.item` inside `for: head`
becomes `head.menu.item`):

```json
{
  "rules": [
    "",
    ["color", "{$Colors.Text.default}", "font-family", "{$Type.Body.family}"],
    "Style(for:head)",
    ["position", "sticky"],
    "Style(for:head.menu.item)",
    ["padding", "{$Spacing.xs}"],
    "Style(for:body)",
    ["overflow", "auto"],
    "Style(for:Button.text)",
    ["font-size", "{$Type.Body.size}"]
  ]
}
```

Media queries use native CSS `@media`:

- The prelude is a raw CSS media query: media types (`print`), features (`(orientation: landscape)`), `and`, `,` lists
  (OR), `not`, `only`, and range syntax like `(400px <= width <= 700px)`. The compiler captures it as the `query`
  argument of the neutral `Media` signature.
- Binding sources are allowed inside the query: `{$Theme.token}`, `{@Dict.key}`, `{#Config.path}` and `{prop}`;
  breakpoints are referenced explicitly: `@media (max-width: {$Breakpoints.mobile})`,
  `@media (max-width: {maxWidth}px)`. A `{prop}` must sit inside the query's parentheses - a bare `{` after `@media`
  opens the block - while `$@#` sources may stand alone (`@media {#Layout.compact}`).
- A media condition cannot read a CSS variable, so every source's value (theme aliases followed through, a dictionary
  entry's own `{prop}` interpolations applied) is resolved into the query when the rule is composed. The rule
  recomposes - under a new class - when a dimension switch changes the theme, dictionaries or configs, and, for a
  query that reads a property, whenever that property changes; instances whose queries resolve alike share one
  rule. A value that could escape the condition into the stylesheet (a brace, `;`, a comment, `</`), or a source
  left unresolved, makes the condition `not all`: the rule never applies.
- Nesting `@media` inside other blocks (or another `@media`) combines with `and`.

```css
@media (max-width: {$Breakpoints.mobile}) and (orientation: landscape) { color: #123; }
@media print { display: none; }
@media (prefers-color-scheme: dark) { background-color: {$Colors.Bg.inverse}; }
@media (400px <= width <= 700px), print { font-size: 12px; }
```

Compiled into (queries are canonicalized - whitespace normalized, `and` operands sorted alphabetically - so the same
query always produces the same rule key and dimension overlays merge correctly):

```json
{
  "rules": [
    "Media(query:(max-width:{$Breakpoints.mobile}) and (orientation:landscape))",
    ["color", "#123"],
    "Media(query:print)",
    ["display", "none"],
    "Media(query:(prefers-color-scheme:dark))",
    ["background-color", "{$Colors.Bg.inverse}"],
    "Media(query:(400px <= width <= 700px),print)",
    ["font-size", "12px"]
  ]
}
```

Pseudo-classes and pseudo-elements use native CSS spelling (all of CSS is available):

- `:hover`, `:focus-within`, `:placeholder-shown`, `:checked`, `::before`, `::placeholder`, `::selection`, ... are
  recognized against the same CSS dataset used to validate declaration names and compiled to PascalCase signatures
  (`:hover` -> `Hover`, `::before` -> `Before`). Two data-driven qualifiers - `PseudoClassQualifier` and
  `PseudoElementQualifier` - cover all of them, so new pseudos arriving in CSS are a dataset update, not new code.
- Functional pseudos keep CSS's positional argument: `:nth-child(2n+1)` -> `NthChild(2n+1)`, `:lang(en)`, `:dir(rtl)`,
  `:not(:hover)`. The argument is passed through as written.
- Pseudo-elements are sub-targets, not conditions: at most one per rule (a compile error otherwise), and always
  serialized last in the rule key regardless of nesting order - `:hover { ::before { ... } }` compiles to `Hover&Before`
  (`:hover::before` on web).
- Like all selector qualifiers, pseudos resolve to plain CSS on web with zero runtime cost; other platforms map the
  subset they support and report the rest as unsupported.

```css
:focus-within { outline: {$BorderWidths.medium} solid {$Colors.Border.focus}; }
:disabled { opacity: {$Opacity.disabled}; }
:nth-child(2n) { background-color: {$Colors.Bg.surfaceSunken}; }
::before { content: '*'; color: {$Colors.Roles.Primary.bg}; }
:hover { ::before { color: {$Colors.Roles.Primary.bgHovered}; } }
```

Compiled into:

```json
{
  "rules": [
    "FocusWithin",
    ["outline", "{$BorderWidths.medium} solid {$Colors.Border.focus}"],
    "Disabled",
    ["opacity", "{$Opacity.disabled}"],
    "NthChild(2n)",
    ["background-color", "{$Colors.Bg.surfaceSunken}"],
    "Before",
    ["content", "'*'", "color", "{$Colors.Roles.Primary.bg}"],
    "Hover&Before",
    ["color", "{$Colors.Roles.Primary.bgHovered}"]
  ]
}
```

Animations:

- Transitions need no special syntax - `transition` is a regular declaration:
  `transition: background-color {$Motion.fast} {$Motion.easeOut};`.
- Keyframes use native CSS `@keyframes`; frame selectors are `from`/`to`/percentages (`50%`, or multiple stops
  `20%, 80%`), and frame declarations carry the same `{prop}` / `{$Theme.token}` bindings as anywhere else.
- A timeline is referenced by name from the regular `animation` / `animation-name` declaration:
  `animation: pulse {$Motion.slow} infinite;`. Names resolve against component-local timelines first, then the merged
  theme's shared timelines (see THEMES: `@keyframes` in \*.hxt) - a local timeline shadows a theme timeline of the same
  name. Every timeline a component plays, local or from the theme, is emitted under a name taken from its frames alone
  (`hx-<hash>`) and references are rewritten to it, so names cannot clash across components or across applications on
  one page, identical timelines share one, and a dimension overlay retuning the frames gets a timeline of its own.
- State-triggered animations are just `@hx-if` + `animation`: the animation runs while the property is truthy.
  Keyframes merge across dimension overlays per frame, like rules.

```css
@keyframes pulse {
  from { transform: scale(1); }
  50%  { transform: scale({pulseScale}); }
  to   { transform: scale(1); }
}

@hx-if(value: {isSaving}) { animation: pulse {$Motion.slow} {$Motion.easeOut} infinite; }
```

Compiled into:

```json
{
  "rules": ["If(value:{isSaving})", ["animation", "pulse {$Motion.slow} {$Motion.easeOut} infinite"]],
  "keyframes": {
    "pulse": {
      "from": ["transform", "scale(1)"],
      "50%": ["transform", "scale({pulseScale})"],
      "to": ["transform", "scale(1)"]
    }
  }
}
```

Pulses:

- `@hx-on-raising(event: path) { ... }` applies its rules for a pulse each time an event is raised, and
  `@hx-on-updating(property: path) { ... }` each time a property changes - the style-side counterparts of `<OnRaising>`
  and `<OnUpdating>`, with the same argument named the same way: as static text, the way a binding in the component's
  template reads it. An event is `saved` for the template's own, `save:click` for an element's, `form.save:click`
  through a path of controls; a property is `count`, `user.name`, `card:title`. The paths are not binding sources, so
  they take no braces, and they name controls by name alone: a pulse plays on the component it styles, so the tags and
  wildcards of `<OnRaising>` and `<OnUpdating>` (see _Handled paths_) have no place in its path. A change of anything inside the property is a change of it; its initial value is not.
- A pulse lasts as long as the animations and transitions its rules start; then the rules drop and the component settles
  back to the styling its state gives it. Only the pulse's own animations count - those playing a timeline its rules
  name, and transitions of properties its rules declare - so anything else running on the element (a spinner) neither
  holds a pulse nor ends it. A `transition` declared outside the pulse plays both ways: into the pulse's values and back
  once it ends. An `infinite` animation never ends, so neither does its pulse. A pulse belongs to the element: a style
  re-applied while it plays - its template restyling as children come and go - leaves it to play on, and a pulse whose
  rules a dimension switch removed ends a frame later.
- Rules starting no animation show for a single frame, so the analyzer warns about a pulse whose rules declare no
  `animation` while its style - in none of its dimension files - declares a `transition` either (`HX_ANALYZER_0028`).
  An animation disabled under `@media (prefers-reduced-motion: reduce)` ends its pulse a frame later.
- Occurrences written to the page together make one pulse - a frame shows one state, so a burst of events or writes costs one - and
  one arriving while a pulse still plays restarts its animations from the start. That is the whole difference from
  `<OnRaising>`, which handles every raise.
- A pulse block nests and scopes like any other: `:hover`, `@media`, `@hx-if` and `@hx-style(for: ...)` inside it
  apply only during the pulse, the last one pulsing the targeted components on the styled component's event.
- A lasting change belongs in state: handle the event in the template, write the state with `<Update>`, and style it
  with `@hx-if`.

```css
@keyframes pop { 50% { transform: scale(1.08); } }

@hx-on-raising(event: save:click) { animation: pop 200ms {$Motion.easeOut}; }

transition: background-color {$Motion.fast};
@hx-on-updating(property: count) { background-color: {$Colors.Bg.highlight}; }
```

Compiled into:

```json
{
  "rules": [
    "",
    ["transition", "background-color {$Motion.fast}"],
    "OnRaising(event:save:click)",
    ["animation", "pop 200ms {$Motion.easeOut}"],
    "OnUpdating(property:count)",
    ["background-color", "{$Colors.Bg.highlight}"]
  ],
  "keyframes": {
    "pop": {
      "50%": ["transform", "scale(1.08)"]
    }
  }
}
```

Reusable styling (shared through the theme - see also THEMES for `@keyframes` / `@font-face` / `@counter-style`):

- `@hx-apply(token: Type.Body);` expands a theme group as declarations. The group's leaf names are read as CSS property
  names _at the apply site_ (the theme itself stays semantics-free), so groups meant for applying use CSS property
  names as leaf names: `Type { Body { font-family: {$FontFamilies.sans}; font-size: {$FontSizes.md}; } }` - a leaf name
  that is not a valid CSS property is a compile/LSP error at the apply site. Values ride the usual `var()` chains, and
  expansion happens at class-generation time against the merged theme, so a dimension overlay that changes or adds
  group entries is fully honored.
- Conflicts follow document order: a later explicit declaration overrides an applied one, and applying two groups with
  overlapping keys - the later application wins. `@hx-apply` may appear at top level and inside any block.
- Named media conditions are plain tokens holding query text (theme interpolation in queries already allows this):
  `Media { compact: (max-width: {$Breakpoints.mobile}) and (orientation: portrait); }` used as
  `@media {$Media.compact} { ... }` - consistent responsive behavior across components with no extra syntax.
- There are deliberately **no cross-component style includes**, no mixins carrying selectors/conditions, and no utility
  classes: shared values are theme tokens, shared declaration groups are `@hx-apply`, shared named CSS artifacts are
  theme `@`-blocks, shared visual patterns are components.
- Global element selectors (resets, universal `box-sizing`, body defaults) are intentionally inexpressible - a scoped
  rule can never leak across a component boundary. The outlets: the application root component's own \*.hxs
  (inheritable properties like font and color cascade down naturally), `@hx-style(for: *)` for direct children,
  and the web platform's documented base sheet for true universals.

Style qualifiers:

Every conditioning construct is interpreted by a qualifier. Native CSS spellings (`:hover`, `::before`, `@media`,
`@keyframes`) are built-in qualifiers; framework concepts are `@hx-*(named: args)` blocks. A qualifier is a class
provided through `IApplicationBootstrap.qualifiers` at runtime only, like other framework elements - its rule-key
segment name is the class name minus the required `Qualifier` suffix, and a custom class of a built-in name replaces
that built-in. Neither the compiler nor the build has a qualifier code API, and the style system hardcodes no
conditions. One qualifier can claim many spellings (the pseudo families each claim hundreds).

- Signatures are mechanical, produced by the compiler without qualifier code: each construct serializes to one segment
  - `Name` with no arguments, `Name(name:value,...)` for named args (sorted, comma-joined), or `Name(value,...)` for
    the positional args of native functional pseudos - and nesting (AND) joins segments with `&`. `:hover` -> `Hover`,
    `@media (...)` -> `Media(query:...)`, `@hx-if(value: {variant}, is: {'primary'})` -> `If(is:{'primary'},value:{variant})`, `@hx-style(for: x.y)` ->
    `Style(for:x.y)`, `@hx-style(for: *)` -> `Style(for:*)`. Rule keys are the merge identity across dimension files,
    platform-neutral and free of CSS syntax.
- Values are opaque and may contain `:` `,` `/` `()` (a media query is `Media(query:(400px <= width <= 700px),print)`,
  an aspect ratio is `16/9`), so keys are read paren-depth-aware: only a top-level `&` separates segments (`&` never
  occurs in canonical CSS value text, unlike `/`), only a
  top-level `,` separates a segment's arguments, and the first `:` of each named argument splits its name from the
  value - anything inside balanced parens is value text.
- `@hx-*` arguments are named-only, so each maps 1:1 to a typed parameter and canonicalizes by sorting on name — the
  condition qualifiers' subject is the ordinary named argument `value:`, same as the `<If value={...}>` builtin in
  \*.hxm. Positional arguments exist only in native functional pseudos (`:nth-child(2n+1)`), which are CSS, not
  `@hx-*`. There are no reserved arguments: every argument of every qualifier is signature material. Merge `usage`
  exists only in file frontmatter, like the other mergeable formats.
- Canonicalization that affects merge identity stays in the compiler as built-in normalizers driven by metadata flags
  (e.g. media query normalization) - not qualifier code.
- Tooling comes from the qualifier's TypeScript surface, split by concern:
  - **Syntax highlighting** is grammar-driven and generic: the TextMate/semantic-token grammar tokenizes CSS
    declarations, pseudo selectors and any `@hx-word(args) { }` block, so new qualifiers need no grammar change.
  - **Completion, hover, signature-help and validation** come from the qualifier's `.d.ts` + JSDoc. Its parameters and
    docs drive arg-name completion and hover text; a `{...}` source in an argument is completed like every source in
    a style (the component's properties, `{@...}`, `{#...}`, `{$...}`) - an argument declared `BindingSource` says it
    takes one, or literal text, and hover names that type - the statement marker types (`EventPath`,
    `StatePath`) complete brace-less static text exactly as a template's `event="..."` and `property="..."` are
    completed, and string-literal unions (e.g. a custom qualifier's `mode?: "in" | "out"`) give free enum completion
    inside the braces. Without a `.d.ts` a custom `@hx-*` still compiles mechanically, but typos surface at runtime
    instead of in the editor.
  - The LSP reads these types the way it already reads `hx-compiler-core` - via built dist types / a generated
    manifest; live TS resolution over the project is an optional upgrade.
- Qualifiers extend `StyleQualifier<TArgs>` and provide behavior by overriding one or both of its optional hooks:
  - Selector qualifiers (`build`) return the platform's static mapping: on web `Hover` -> `:hover`, `Media(query:...)` ->
    `@media (...)`; another platform maps the same signatures to its own state/viewport mechanisms.
  - Runtime qualifiers (`attach`) attach per component instance: they receive the rule's usage, a binding scope that resolves
    and watches any `{...}` source relative to the component and hears the events its template reads (`listen`), and an
    effect that opens, closes or pulses the gate its rules sit behind (on the web a `data-hx-*` attribute). `@hx-if`
    is one: it watches the sources its subject and operand read and keeps its gate open while the condition holds.
    Attaching may be asynchronous (a dictionary loads on first use); the component mounts only once its initial state
    is applied.
  - Pulse qualifiers extend `PulseQualifier<TArgs>`, which does both: it gates the rules and pulses the gate, and a
    subclass only implements `observe(usage, scope, pulse)` - start observing, call `pulse()` per occurrence, return
    how to stop. The frame-merging, the restarts and the end come with the base. `@hx-on-raising` and
    `@hx-on-updating` are two; one pulsing on a timer or on an element entering the view is a few lines more.
- There is one code path: the definition -> styling generator is a pure isomorphic function over the registered
  qualifiers. It runs at app startup on the client, on the server for SSR, and in Node during build for static CSS
  extraction - "build-time CSS" is the same runtime generator executed early, not a second qualifier API.

Built-in qualifiers ship registered by default: `PseudoQualifier` (every CSS pseudo-class/element), `MediaQualifier`
(`@media`), `IfQualifier` (`@hx-if`), `OnRaisingQualifier` (`@hx-on-raising`) and `OnUpdatingQualifier`
(`@hx-on-updating`); `@hx-style` scoping is resolved by the style manager itself. The builtins type their arguments
like any qualifier - `IfQualifier` `value`, `is`, `isNot` as `BindingSource`; the pulse qualifiers `event: EventPath` and
`property: StatePath`, the marker types statements use - so editors read their contracts the same way as a project's
own converters and actions: from TypeScript sources within the workspace, and from an installed package's
build-generated `hx.meta.json` (hx-core's own lists them, a pulse qualifier's entry marked `pulse: true`). An argument
typed with a marker is static text, completed and checked as in a template: `event: save:` offers the element's events,
an invalid path is an error (`HX_ANALYZER_0108`/`0109`), and a property the component's state lacks is a warning
(`HX_ANALYZER_0104`). Natively spelled qualifiers (`@media`, `:hover`) are never offered as `@hx-*`. Not every construct
is a qualifier: `@keyframes` emits a named `keyframes` timeline, and the `@hx-apply(token: ...);` statement expands
declarations at class-generation time - neither produces a rule-key segment. A custom qualifier is a runtime class plus
its `.d.ts`.

MyComponent.hxs
MyComponent.customer1.hxs
MyComponent.en-US.customer1.hxs

MyComponent.hxs:

```css
width: 8px;
box-shadow: 10px {someProp}px {$Colors.Roles.Primary.bg};

:hover { padding: {$Spacing.xs}; background-color: {$Colors.Roles.Primary.bgHovered}; }
:visited { background-color: red; }

@media (max-width: {$Breakpoints.mobile}) { width: 4px; }

@hx-if(value: {isInvalid}) { border-color: {$Colors.Border.danger}; }

@hx-if(value: {variant}, is: {'primary'}) { background-color: {$Colors.Roles.Primary.bg}; }

:hover { @media (max-width: 600px) { color: #123; } }

/* all child buttons in this component */
@hx-style(for: CustomSubCmpnt.Button) {
  background-color: {$Colors.Roles.Primary.bg};
  @media (max-width: 600px) { color: #123; }
}

/* 'descendant' component inside 'some' inside this component */
@hx-style(for: some.descendant) {
  background-color: {$Colors.Roles.Primary.bg};
  @media (max-width: 600px) { color: #123; }
}

/* every component this component's template builds */
@hx-style(for: *) {
  background-color: {$Colors.Roles.Primary.bg};
  @media (max-width: 600px) { color: #123; }
}
```

Compiled into rules, each a canonical qualifier signature followed by its declarations (`""` root, `Hover`, `Media(query:...)`,
`If(value:{property})` / `If(is:{'member'},value:{property})`, `Style(for:component.path)` scope, `Style(for:*)` all first-level children,
joined with `&` for AND; no CSS syntax in definitions), so dimension overlays merge per rule and per declaration, a
rule or property written again keeping its place:

```json
{
  "name": "MyComponent",
  "dimension": {},
  "usage": "override",
  "rules": [
    "",
    ["width", "8px", "box-shadow", "10px {someProp}px {$Colors.Roles.Primary.bg}"],
    "Hover",
    ["padding", "{$Spacing.xs}", "background-color", "{$Colors.Roles.Primary.bgHovered}"],
    "Visited",
    ["background-color", "red"],
    "Media(query:(max-width:{$Breakpoints.mobile}))",
    ["width", "4px"],
    "If(value:{isInvalid})",
    ["border-color", "{$Colors.Border.danger}"],
    "Hover&Media(query:(max-width:600px))",
    ["color", "#123"],
    "Style(for:CustomSubCmpnt.Button)",
    ["background-color", "{$Colors.Roles.Primary.bg}"],
    "Style(for:CustomSubCmpnt.Button)&Media(query:(max-width:600px))",
    ["color", "#123"],
    "Style(for:some.descendant)",
    ["background-color", "{$Colors.Roles.Primary.bg}"],
    "Style(for:some.descendant)&Media(query:(max-width:600px))",
    ["color", "#123"],
    "Style(for:*)",
    ["background-color", "{$Colors.Roles.Primary.bg}"],
    "Style(for:*)&Media(query:(max-width:600px))",
    ["color", "#123"]
  ]
}
```

MyComponent.customer1.hxs:

```css
---
usage: extend
---
:hover { padding: {$Spacing.sm}; }
```

Compiled into:

```json
{
  "name": "MyComponent",
  "dimension": {
    "customer": "customer1"
  },
  "usage": "extend",
  "rules": ["Hover", ["padding", "{$Spacing.sm}"]]
}
```

Codegen/runtime:

- The compiled definition is platform-neutral data: rule keys are qualifier signatures, declarations are name/value
  pairs, and no CSS text, selectors or vendor prefixes appear in it. Declarations use the CSS property vocabulary as
  the common language: web maps it 1:1, another platform maps the subset it implements and reports unsupported
  declarations. Turning definitions into actual styling (CSS classes, native style objects) is platform codegen in
  `platforms/*`.
- Rules and declarations are arrays, not objects - each rule key followed by its declarations, each property by its
  value, in the order written - and so are the declarations of timelines, font faces and counter styles. Every rule
  names its own set of properties, and objects shaped that differently would each cost the runtime a shape of its own.
- Every name the runtime generates is an opaque id, `hx-<hash>`, hashed from what it names: a rule's resolved
  conditions and declarations, a timeline's frames, a token's path, a source together with whether it sits inside a
  quoted string. Ids carry no platform syntax, so every platform uses them as they are (web: `.hx-<hash>` classes,
  `@keyframes hx-<hash>`, `--hx-<hash>` custom properties), and the hash alone decides what shares an id, so a property
  can never shadow a theme token of the same name, nor the quoted and unquoted forms of one source share a variable. The
  runtime core rewrites every source in a declaration to the id of the variable that carries it before a platform sees
  it, so no platform parses binding syntax. A development build puts a readable hint from the source or token path
  before a variable's hash (`--hx-some-prop-<hash>`, `--hx-colors-primary-<hash>`); the hint never changes what shares
  an id. All of these names are internal: CSS outside the framework cannot rely on them.
- On web, static values and `{$theme}` references become static CSS classes generated once. Themes publish one CSS
  variable per token, so switching a theme or dimension is a variable swap with zero per-component work.
- Every other source is a per-instance variable: `{prop}` references become `var(--hx-<hash>)` set via
  `style.setProperty` on each of the component's root elements when the property changes - per-instance, no class
  regeneration. `{@Dict.key}` and `{#Config.path}` work the same way: they re-resolve under a dimension switch and
  whenever a property their entry interpolates changes. A source inside a quoted string becomes a CSS-string variable
  and the literal splits around it (`'Hi, ' var(...)`, which `content` concatenates); an unquoted theme token is the one
  source read straight from the theme's published variables.
- `@hx-if` conditions toggle `data-*` attributes on every root element.
- A pulse sets a `data-*` attribute on every root element as the page is written to - once per frame, or within the
  task of the user's event that changed it. Right after all of those writes, the platform reads the animations its
  rules started, once (`getAnimations()`), and restarts them for a repeated pulse by seeking them to their start - no
  forced layout. Once they finish, a later write removes the attribute. The browser runs the animations, `transform` and `opacity` on the compositor thread, so a pulse costs an
  attribute write and the style recalculation that frame does anyway. A page in the background stops its animations,
  so its pulses end once it is shown again.
- Scoped rules (`Style(for:path)`, `Style(for:*)`) are resolved through the component tree, not through CSS
  descendant/child combinators: each scope group compiles to its own class, and the runtime applies that class to the
  root native elements of the matched child components (to every root, when a component renders multiple root elements,
  like the `<li>` example above). `Style(for:*)` matches direct child components regardless of how deep their root
  elements sit in
  this component's own DOM. Since no combinator selectors are generated, a scoped rule can never leak into a child
  component's internal DOM.
- Browser-specific prefixing belongs to web codegen, not to definitions: the web platform emits vendor-prefixed
  declarations (`-webkit-`, `-moz-`, `-ms-`) next to the standard one where needed, driven by a built-in prefix table
  (generated at build time of the package itself, since framework packages are dependency-free). Prefixing happens
  when CSS is generated - never per-update at runtime and never in the compiled definition.
- SSR: generated names are deterministic - the runtime core derives every id from what it names and hands the platform
  only ids - so the server and the client produce byte-identical CSS and class attributes, provided both are built in
  the same mode (development ids carry readable hints), and hydration only attaches subscriptions - no style
  recomputation, no DOM writes. Initial `@hx-if` states render as `data-*` attributes and `{prop}` values as
  inline CSS variables directly in the HTML. Selector qualifiers are pure functions and SSR-safe by construction;
  runtime qualifiers must derive their initial state deterministically - from properties and the current dimension's
  dictionaries, configs and theme, which resolve identically on server and client - one more reason core qualifiers
  stay state-pure. A pulse starts in no state at all: a server renders no animation, so a pulse there ends within the
  render and never reaches the HTML.
- Sanitization: declaration names are validated at compile time against the known CSS property list, and static values
  are validated to be well-formed CSS values (unbalanced quotes/parens, `;`, `}` and rule/at-rule injection are
  compile errors). Bound raw values (`{prop}`, `{@...}`, `{#...}`) are sanitized by the runtime before
  `style.setProperty`: values that could escape the declaration or inject behavior (`;`, `{`, `}`, `!important`, `url(`,
  `expression(`) are rejected, leaving the variable unset so the declaration falls back, and user data flowing into
  bindings cannot inject CSS. Text values (sources inside quotes) are escaped into CSS strings instead, so any text is
  safe. SSR escapes every value it writes into element attributes.

### THEMES (Mergeable): \*.hxt

A theme is a tree of design tokens with **arbitrary, consumer-defined structure**: any groups, nesting and token names.
The framework attaches no semantics to any name - different consumers invent their own design systems. `*.hxt` uses the
same **block-style CSS-subset syntax** as `*.hxs` (shared parser); only the format is fixed:

- **Blocks are groups, `name: value;` declarations are tokens.** Multi-facet tokens are sibling declarations in a block
  (a color role with `bg`/`bgHovered`/`fg`, a type role with family/size/weight/line-height); flat scales fit on one
  compact line (`Spacing { xs: 4px; sm: 8px; md: 12px; }`).
- **`{$Path.to.token}` references a token by its dot-path** - from styles, and from other theme values (aliasing).
  References resolve against the merged theme (with its base chain, across dimension overlays and package/app
  sources), must resolve to an existing token and must not form cycles (compile/LSP errors).
- Token names are identifiers, so numeric scale steps use a letter prefix by convention (e.g. `t0`...`t100`).
- Comments are `/* block */` and `// line`, like in \*.hxs; `/** ... */` doc comments document the theme, a group or a
  token (see DOCUMENTATION COMMENTS).
- **Bare identifier blocks are the arbitrary token tree; `@`-blocks are well-known CSS artifacts** with fixed semantics
  - the same two-namespace split as \*.hxs. Supported: `@keyframes` (animation timelines), `@font-face` (font
    registrations), `@counter-style` (counter styles). They are theme-owned, dimension-mergeable and inherited like everything else
    (`@keyframes` per frame, the others per descriptor) and compiled into the theme definition beside `tokens`. Font
    faces and counter styles are emitted once per application, a timeline once a component plays it. Styles reference
    them by name (`animation: pulse ...`, `font-family: 'Inter'`, `list-style: my-counter`); a component-local
    `@keyframes` shadows a theme timeline of the same name. Like a timeline, a counter style is emitted under an opaque
    id (`hx-<hash>`), taken from its name and the theme's counter styles as a whole, since one may extend or fall back
    to another. References are rewritten to it - in `list-style` / `list-style-type`, in the style argument of
    `counter()` / `counters()`, and in `system: extends`, `fallback` and `speak-as` between counter styles - so
    applications on one page cannot clash over a counter style name. Timeline and counter style names are resolved
    where a declaration writes them: one supplied through a bound value or a token is used as is, so switch between
    them with `@hx-if` instead.
  - A `@font-face` has no name of its own, so it is identified by its `font-family`, `font-weight`, `font-style`,
    `font-stretch` and `unicode-range` (compared ignoring case, quotes and spacing; an absent one counts as absent).
    An overlay face with the same identity merges into it per descriptor - repeating the identity and adding only
    `font-display: swap;` retunes the face without restating its `src` - while a face of any other identity is added
    (another weight, style or subset of the family). Two faces with the same identity in one file are a compile error.
- Theme timelines may be parametrized with `{prop}` interpolation: the property resolves against each component
  instance that _plays_ the animation (on web, `var()` inside keyframes resolves per animated element, so one shared
  timeline serves per-instance values). Parameters are the timeline's API - document them with `/** @param ... */`;
  the LSP warns when a consuming component does not provide the property, because an unset parameter invalidates that
  frame's declaration at computed-value time - there is no implicit default.

**Themes are named by their files.** Like every other kind, the filename base is the theme name and its dot segments
are dimensions: a theme is one file per dimension (`Ocean.hxt`, `Ocean.customer2.hxt`), organized by the groups inside
it rather than split across files. A repository or package may hold any number of themes - a package can ship several
ready-made ones under neutral names (`Ocean`, `Slate`). `{$...}` references still never carry a theme name: an
application has one active theme at a time, and a style resolves against whichever it is.

- **An application uses the theme named after it** - the name it passes to `Application`, which also names its root
  component - so every application in a monorepo or package has its own. A definition source receives that name in
  `loadDefinitions(name, dimension)`, so an origin serving several applications (a CMS) tells their themes apart.
- **`base:` in the frontmatter builds a theme on another one**, typically a package's:

  ```css
  ---
  base: Ocean
  ---
  Brand { logo: {$Colors.Roles.Primary.bg}; }
  ```

  The base resolves completely first - across its sources and dimension overlays, its own base in turn - and the
  theme is laid over it per token, `@keyframes` frame, `@font-face` and `@counter-style` descriptor. A theme's own
  token therefore wins over a dimensioned token of its base, and aliases resolve against the whole chain, so a theme
  may alias its base's tokens.

- **The base is resolved per dimension, like a token**: the most specific matching file declaring `base:` wins, and
  every theme of the chain resolves for the same dimension. A dimension overlay may therefore pick another base - one
  way to let users choose among several color themes, switched like culture through the dimension manager:

  ```
  Shop.hxt          base: Ocean    the application's own tokens, on Ocean by default
  Shop.slate.hxt    base: Slate    frontmatter alone is enough
  ```

- **`usage` and `base` answer different questions.** `usage: extend | override` decides how a file merges with the
  less specific files and lower sources of the _same_ theme; `base:` names _another_ theme beneath it. An `override`
  file starts the theme over from itself, its base included, so it restates `base:` to keep one - `Shop.slate.hxt` with
  `usage: override` and `base: Slate` means "Slate as it is, without the application's tokens".
- An unknown base, and themes built on each other in a cycle, are errors - reported by the analyzer at build time and
  thrown as a `HeleonixError` at runtime.

Merge rules:

- Across dimension specificity: least- to most-specific with per-file `usage`, unchanged.
- Within one source, a theme has one file per dimension: two files of the same theme for the same dimension (the same
  name in two folders) are an error.
- Across sources, the later-registered source wins per leaf: an application source shipping `Ocean.hxt` patches the
  package's Ocean for that application, without needing a dimension - same "defaults first, overrides later" direction
  as the DI bootstrap. Patching keeps the name; deriving with `base:` gives a new one. Source order beats specificity,
  so an application's undimensioned token beats a package's dimensioned one - dimension the override to limit it.

The LSP derives everything from the indexed theme files, not from a schema. Styles complete and validate `{$...}`
against the tokens of every theme together, since a style does not know which theme will be active. Each theme file
is checked against its own base chain under every dimension its theme's files name: its aliases must resolve there
and must not cycle, and its base must exist and must not lead back to it - so an alias only an unrelated theme
satisfies is reported. Hover shows the resolved value/alias chain, go-to-definition lists every theme file defining
the token, and find-references (from styles and theme aliases; a group's references include the `@hx-apply` sites
expanding it) work for whatever structure the themes define. A package's `hx.meta.json` carries its themes file by
file (name, dimension, `usage`, `base`, tokens), so workspace themes build on and validate against them.

Everything below is **one possible design system** built on these rules (used for the framework's own UI components) -
not a structure the framework prescribes. It organizes tokens into two tiers, each a theme of its own - `Semantic`
built on `Primitives` - so ready-made themes can be built on `Semantic` and swap primitives only:

1. **Primitives** - raw values with no meaning (palettes, font scales, spacing, shadows, motion). Never referenced by
   styles or components directly.
2. **Semantic tokens** - roles with meaning (surfaces, text, borders, color roles, type roles, elevation). Reference
   primitives via `{$...}` aliases. This is the tier styles consume and the tier a brand (dimension) overlay swaps;
   the dark/light scheme lives _inside_ values via `light-dark()`.

There is no component-token tier: per-component overrides are `*.hxs` overlays (styles merge per-declaration across
dimensions and layer across package/app sources), so structural/rule changes go into a style overlay and value
re-skinning goes into theme tokens. When one component-specific value fans out into several style rules, a theme may
define a component-named group (e.g. `Button { accent: ...; }`) - that is the theme author's convention.

Conventions this example follows (again, not framework rules): interaction states are explicit tokens (`bgHovered`,
`bgPressed`) rather than shades computed at runtime, and every background role carries its guaranteed-contrast
foreground (`bg`/`fg`, `container`/`onContainer`).

Primitives.hxt (tier 1):

```css
Palette {
  /* one block per ramp; referenced as {$Palette.Blue.t60} */
  Neutral {
    t0: #ffffff;
    t10: #f4f4f5;
    t20: #e4e4e7;
    t30: #d4d4d8;
    t40: #a1a1aa;
    t50: #71717a;
    t60: #52525b;
    t70: #3f3f46;
    t80: #27272a;
    t90: #18181b;
    t100: #09090b;
  }
  Blue {
    t10: #edf5ff;
    t20: #d0e2ff;
    t30: #a6c8ff;
    t40: #78a9ff;
    t50: #4589ff;
    t60: #0f62fe;
    t70: #0043ce;
    t80: #002d9c;
    t90: #001d6c;
    t100: #001141;
  }
  Red {
    t10: #fff1f1;
    t60: #da1e28;
    t70: #a2191f;
    t90: #520408;
  }
  Green {
    t10: #defbe6;
    t60: #198038;
    t70: #0e6027;
    t90: #022d0d;
  }
  Amber {
    t10: #fff8e1;
    t60: #b28600;
    t70: #8e6a00;
    t90: #3d2f00;
  }
}

FontFamilies {
  sans: "Inter", system-ui, sans-serif;
  serif: Georgia, serif;
  mono: "JetBrains Mono", monospace;
}
FontSizes {
  xs: 0.75rem;
  sm: 0.875rem;
  md: 1rem;
  lg: 1.125rem;
  xl: 1.375rem;
  xxl: 1.75rem;
  xxxl: 2.25rem;
}
FontWeights {
  regular: 400;
  medium: 500;
  semibold: 600;
  bold: 700;
}
LineHeights {
  tight: 1.2;
  snug: 1.35;
  normal: 1.5;
  relaxed: 1.65;
}

Spacing {
  none: 0;
  xxs: 2px;
  xs: 4px;
  sm: 8px;
  md: 12px;
  lg: 16px;
  xl: 24px;
  xxl: 32px;
  xxxl: 48px;
  gutter: 64px;
}
Sizing {
  controlsm: 24px;
  controlmd: 32px;
  controllg: 40px;
  iconsm: 16px;
  iconmd: 20px;
  iconlg: 24px;
}
Radii {
  none: 0;
  sm: 3px;
  md: 6px;
  lg: 12px;
  full: 9999px;
}
BorderWidths {
  thin: 1px;
  medium: 2px;
  thick: 3px;
}

Shadows {
  raised: 0 1px 2px rgba(0, 0, 0, 0.12);
  overlay: 0 4px 12px rgba(0, 0, 0, 0.16);
  modal: 0 12px 32px rgba(0, 0, 0, 0.24);
}
ZIndex {
  sticky: 100;
  dropdown: 200;
  overlay: 300;
  modal: 400;
  toast: 500;
}

Motion {
  instant: 0ms;
  fast: 100ms;
  normal: 200ms;
  slow: 400ms;
  easeout: cubic-bezier(0.2, 0, 0, 1);
  easein: cubic-bezier(0.4, 0, 1, 1);
  spring: cubic-bezier(0.2, 0, 0, 1.2);
}
Opacity {
  disabled: 0.4;
  muted: 0.65;
  scrim: 0.5;
}

Breakpoints {
  mobile: 480px;
  tablet: 768px;
  desktop: 1024px;
  wide: 1440px;
}

/* fonts are primitives too: registered once, referenced from FontFamilies */
@font-face {
  font-family: "Inter";
  src: url("/fonts/Inter.woff2") format("woff2");
  font-weight: 400 700;
}
```

Semantic.hxt (tier 2 - built on tier 1, references only tier-1 tokens, never raw values):

```css
---
base: Primitives
---
Colors {
  /* surfaces: nested containers step through layers (canvas -> surface -> raised/overlay).
     Scheme-dependent values are inline: light-dark(lightValue, darkValue) - no dark overlay file exists. */
  Bg {
    canvas:  light-dark({$Palette.Neutral.t10}, {$Palette.Neutral.t100});
    surface: light-dark({$Palette.Neutral.t0}, {$Palette.Neutral.t90});
    surfaceHovered: light-dark({$Palette.Neutral.t10}, {$Palette.Neutral.t80});
    surfaceSunken:  light-dark({$Palette.Neutral.t20}, {$Palette.Neutral.t100});
    surfaceRaised:  light-dark({$Palette.Neutral.t0}, {$Palette.Neutral.t90});
    surfaceOverlay: light-dark({$Palette.Neutral.t0}, {$Palette.Neutral.t80});
    inverse: light-dark({$Palette.Neutral.t90}, {$Palette.Neutral.t0});
  }
  Text {
    default: light-dark({$Palette.Neutral.t90}, {$Palette.Neutral.t10});
    subtle:  light-dark({$Palette.Neutral.t60}, {$Palette.Neutral.t40});
    placeholder: {$Palette.Neutral.t40}; disabled: {$Palette.Neutral.t40};
    inverse: light-dark({$Palette.Neutral.t0}, {$Palette.Neutral.t90});
    link: light-dark({$Palette.Blue.t60}, {$Palette.Blue.t40});
    linkHovered: light-dark({$Palette.Blue.t70}, {$Palette.Blue.t30});
  }
  Border { subtle: {$Palette.Neutral.t20}; default: {$Palette.Neutral.t30}; strong: {$Palette.Neutral.t50}; focus: {$Palette.Blue.t60}; danger: {$Palette.Red.t60}; }

  Roles {
    /* dark variants of the remaining roles elided for brevity */
    Primary { bg: light-dark({$Palette.Blue.t60}, {$Palette.Blue.t50}); bgHovered: light-dark({$Palette.Blue.t70}, {$Palette.Blue.t40}); bgPressed: {$Palette.Blue.t80}; fg: {$Palette.Neutral.t0}; container: light-dark({$Palette.Blue.t10}, {$Palette.Blue.t90}); onContainer: light-dark({$Palette.Blue.t90}, {$Palette.Blue.t10}); }
    Neutral { bg: {$Palette.Neutral.t20}; bgHovered: {$Palette.Neutral.t30}; bgPressed: {$Palette.Neutral.t40}; fg: {$Palette.Neutral.t90}; container: {$Palette.Neutral.t10}; onContainer: {$Palette.Neutral.t90}; }
    Danger  { bg: {$Palette.Red.t60}; bgHovered: {$Palette.Red.t70}; fg: {$Palette.Neutral.t0}; container: {$Palette.Red.t10}; onContainer: {$Palette.Red.t90}; }
    Success { bg: {$Palette.Green.t60}; fg: {$Palette.Neutral.t0}; container: {$Palette.Green.t10}; onContainer: {$Palette.Green.t90}; }
    Warning { bg: {$Palette.Amber.t60}; fg: {$Palette.Neutral.t100}; container: {$Palette.Amber.t10}; onContainer: {$Palette.Amber.t90}; }
  }
}

/* type roles: composite tokens (display/headline/title/body/label scale) */
Type {
  Display  { family: {$FontFamilies.sans}; size: {$FontSizes.xxxl}; weight: {$FontWeights.bold}; lineHeight: {$LineHeights.tight}; tracking: -0.02em; }
  Headline { family: {$FontFamilies.sans}; size: {$FontSizes.xxl}; weight: {$FontWeights.semibold}; lineHeight: {$LineHeights.tight}; }
  Title    { family: {$FontFamilies.sans}; size: {$FontSizes.lg}; weight: {$FontWeights.semibold}; lineHeight: {$LineHeights.snug}; }
  Body     { family: {$FontFamilies.sans}; size: {$FontSizes.md}; weight: {$FontWeights.regular}; lineHeight: {$LineHeights.normal}; }
  Label    { family: {$FontFamilies.sans}; size: {$FontSizes.sm}; weight: {$FontWeights.medium}; lineHeight: {$LineHeights.snug}; tracking: 0.01em; }
  Code     { family: {$FontFamilies.mono}; size: {$FontSizes.sm}; weight: {$FontWeights.regular}; lineHeight: {$LineHeights.normal}; }
}

/* elevation: shadow + z-index (+ scrim) bundled by purpose, not by number */
Elevation {
  Raised  { shadow: {$Shadows.raised}; z: {$ZIndex.sticky}; }
  Overlay { shadow: {$Shadows.overlay}; z: {$ZIndex.overlay}; }
  Modal   { shadow: {$Shadows.modal}; z: {$ZIndex.modal}; scrim: rgba(0,0,0,{$Opacity.scrim}); }
}

/* shared motion timelines, defined once per design system */
/** Attention pulse. @param pulseScale Peak scale factor of the pulsing element. */
@keyframes pulse {
  from, to { transform: scale(1); }
  50%      { transform: scale({pulseScale}); }
}
```

In this design system, styles and components reference **semantic tokens only, never primitives**. A ready-made theme
is built on `Semantic` and overrides only primitives - `Ocean.hxt` with `base: Semantic` and its own `Palette` ramps -
and since semantic tokens reach primitives through `var()` chains, every role follows. An application's own theme is
then built on one of them.

**Dark/light is a styling concern, not a dimension**: the scheme is a per-user browser/OS setting that can flip
mid-session, so it is expressed _inside_ token values via native `light-dark(lightValue, darkValue)` rather than as an
overlay file. Both values ship in the CSS and the browser resolves them - SSR-safe by construction (the server never
needs to know the visitor's preference), no duplicated token set (unlike Material/Carbon dark themes), and the merged
theme stays a flat single-value map.

A brand overlay (e.g. `Primitives.customer2.hxt`) _is_ a dimension - a build-level choice: it overrides just the brand
ramp in `Palette` and maybe `Radii`, and every semantic token downstream follows, in every theme built on `Primitives`
that does not set those tokens itself.

Rule of thumb: **dimensions for build-level variation** (brand, culture, env); **`light-dark()` + `color-scheme` for
the color scheme**; **\*.hxs `@media` for other environmental adaptation** (`prefers-reduced-motion`,
`prefers-contrast`; `forced-colors` is browser-automatic).

Runtime/compilation:

- The application's theme loads by its name for the dimension current when the load starts: each theme of the chain
  resolves across sources and dimension overlays for that dimension, and the chain merges base first. The merged
  theme is cached per dimension, so switching back to a dimension does not load it again.
- Color scheme: scheme-dependent tokens use `light-dark()` values, and the application root component controls the
  scheme with an ordinary property-bound declaration in its own \*.hxs - `color-scheme: {scheme};` (`light dark` =
  follow the OS, `light`/`dark` = forced by an in-app setting). Scoped to the root host, so application instances on
  one page can hold different schemes; also switches UA-rendered UI (scrollbars, form controls). No framework
  machinery: no mode API, no attribute gating - the toggle is one existing `{prop}` binding.
- Each token becomes a CSS variable named by the opaque id of its path: `{$Colors.Roles.Primary.bg}` -> `--hx-<hash>`
  (`--hx-colors-roles-primary-bg-<hash>` in a development build); style references compile to `var(...)`. The names are
  internal, so CSS outside the framework cannot read tokens by name.
- Aliases resolve as `var()` chains, not values: the variable of `Colors.Roles.Primary.bg` holds `var(--hx-<hash>)`,
  a reference to the variable of `Palette.Blue.t60`. Switching a dimension at runtime swaps only the overridden
  variables, scoped to the application's root host element - no style recomputation, and DevTools shows the token chain
  (readably in a development build). Since `@keyframes` frames reference tokens through the same `var()` chains, a dimension switch
  retunes running animations too.
- Registering `--hx-*` variables via CSS `@property` (typed tokens: enables smoothly _transitioning_ a token's value,
  e.g. animated dark-mode color changes) is reserved as a web-codegen enhancement - it is derivable from the theme, not
  theme syntax.

### COMPONENTS: \*.hxm

```xml
<!--CustomAddButton-->
<Component>
    <div>
        <button />
    </div>
    <div>{@MyDictionary.myText}</div>
    <div>{#MyConfig.myValue}</div>
    <div>{somePropertyOfCustomAddButton}</div>

    <OnUpdating property="add:extraValueForCustomComponents" name="handleUpdate">
        ...
    </OnUpdating>
</Component>

<Component>
    <FromToList name="roleSelector"
        isReadonly={#UIConfig.isReadonly | Converter1}
        from2:items={availableItems}
        from2.Item:Component=""
        to:items={selectedItems}
        add:Component={@MyComponents.CustomAddButtonTemplateName - for exactly the component with the 'add' name}
        Button:Component={@MyComponents.CustomAddButtonTemplateName - for all buttons used in FromToList.hxm component definition file, but not definitions of its child components. If there is a control with name 'Button' and Button component, handle it as an error}
        subComponentName.Button:Component={@MyComponents.CustomAddButtonTemplateName - for all buttons in the 'subComponentName' instance component definition}
        subComponentName.Button.text:Component={@MyComponents.CustomTextTemplateName - for named 'text' component inside all Button components in the 'subComponentName' instance component definition}
        add:text={@Buttons.add | Converter1}
        add:extraValueForCustomComponents={extraValue}
    >
        <from:Component>
            <div><List name="from2"/></div>
        </from:Component>
        <Button:Component></Button:Component>
    </FromToList>
    <OnAdding property="roleSelector.from:items" name="doSomethingOnAdding">
        <Update property="roleSelector:prop1" value={roleSelector.add:prop2} />
        <Add />
        <Remove />
        <Move />
        <Raise event="someEvent" />
        <Execute action="FetchSomething" prop1={prop1} prop2={prop2} prop3={prop3} />
    </OnAdding>
    <OnRaising event="roleSelector.add:click" name="handleAdding">
        <!--...-->
    </OnRaising>
</Component>
```

FromToList.hxm:

```xml
<Component>
	<div>
		<List name="from" />
		<Button name="add">{text}</Button>
    <dic>{@MyDictionary.myText}</div>
		<Button name="remove">{#MyConfig.myValue}</Button>
		<List name="to" />
	</div>
</Component>
```

#### Component overrides: `target:Component`

A `target:Component` on a component usage replaces the component the `target`
resolves to inside the used component's definition. It comes in two forms:

- **By name** — an attribute whose value is empty, a component name, or a
  dictionary/config reference:
  - `add:Component="CustomAddButton"` — the value is the replacement component's
    name.
  - `add:Component={@MyComponents.CustomAddButton}` /
    `add:Component={#UIConfig.AddButton}` — the dictionary/config entry's value
    is the component name (so the replacement can vary per dimension).
  - `add:Component=""` — the target renders nothing.
- **Inline** — a `<target:Component>…</target:Component>` child element whose
  children are the replacement definition (an empty element renders nothing).
  Inline overrides carry no attributes and must be a direct child of the usage
  they apply to. Their bindings resolve against the inline definition's own
  scope, not the enclosing component's — use the by-name form to reuse a
  component that reads the surrounding state.

**Targeting.** The `target` is a dot-separated chain resolved inside the used
component's definition file:

- Every segment matches either a named control (`add`) or a component tag
  (`Button`, i.e. _all_ usages of that component at that level — but not inside
  nested component definitions).
- The **last** segment is what the override replaces; every **earlier** one
  descends one definition scope deeper, into each component it matches:
  `subComponentName.Button:Component` targets all `Button`s inside the
  `subComponentName` instance's definition; `subComponentName.Button.text`
  targets the `text` component inside each of those buttons, and
  `Item.title:Component` on a `<List>` the `title` inside every item.

A `name` match takes precedence over a `tag` match at every segment:
`first.label` outranks `Row.label` for the `Row` named `first`, whichever the
usage gives first. Overrides are resolved
at build time and are not stored in state, so they do not swap dynamically as
state changes; use the dictionary/config value form for dimension-driven
selection.

**Checking.** Builds and editors resolve every target as the runtime does and
reject one that reaches nothing (`HX_ANALYZER_0023`), and one with a segment
naming _both_ a control and a component tag at the same level
(`HX_ANALYZER_0024`) - rename the control. A segment another override replaces
descends into the replacement, whether the usage gives that override
(`first:Component="Fancy"` beside `first.glow:Component`) or the template reached
does (`<List name="todos" Item:Component="TodoRow" />` in `TodoPage.hxm`, so
`todos.Item.title` reaches into `TodoRow`). Past a replacement a dictionary or
config entry names, the rest of the target goes unchecked, since only the running
application resolves it.

What a builtin builds is part of its contract: a `<List>` builds its items,
reached as `Item` - never by their keys, which only its data knows - while
`<If>`, statements, handlers and a bare `<Item>` build nothing of their own, their
children being their usage's content, part of the template holding them. So
`Item.title:Component` on a list needs an `Item:Component` giving a `title`, and
an override on an `<If>` reaches nothing.

A component put in a target's place receives what the part there is given - the
properties its usage sets, or what a programmatic component's part contract gives
it - with the `target:` properties of the usage giving the override. What it
declares is checked against that; what it does not declare lands as its state,
typed (see _Typed state_).

Simple property binding in nameless components:

```xml
Login.hxm
<Input value={loginUsername}/>
<Input value={loginPassword}/>

Home.hxm
<Login loginUsername={data.user} loginPassword={data.password}/>
```

#### Reaching named controls

A named control is reached through the templates that define it, never through the elements around it: its name
extends the name of the component whose template it stands in, so the unnamed elements wrapping it - a `div`, an
`<If>`, a component used without a name that it is passed into - add no level.

```xml
<!--Cmpnt1.hxm-->
<div>
    <Cmpnt2 name="c2" p="1" />
</div>

<!--Cmpnt.hxm-->
<SomeUnnamed>
    <Cmpnt1 name="c1" />
</SomeUnnamed>

<!--MyForm.hxm-->
<Cmpnt name="c" c1.c2:p="2" />
<span>{c.c1.c2:p}</span>

<!--where MyForm is used-->
<MyForm name="form" c.c1.c2:p="3" />
```

Each segment of `c1.c2` names a control of the next template down: `c1` in `Cmpnt.hxm`, then `c2` in `Cmpnt1.hxm`. A
component used without a name ends the chain - had `Cmpnt.hxm` used `<Cmpnt1 />`, nothing in `Cmpnt1.hxm` would be
reachable from `MyForm.hxm`. Content passed into a component (`<Panel><span name="title" /></Panel>`) belongs to the
template it is written in: it binds there and is reached there by its own name (`{title:text}`), apart from any
`title` inside `Panel.hxm`.

When several templates set one property of a control, the outermost one wins: above, `p` is `3`, `2` without the
outermost usage, `1` without either. An inner value comes back once the outer one goes away, as when a dimension
switch drops it. Captures of an event (`c1.c2:click.type={lastClick}`) do not override one another: every template's
capture receives the event, so watching a control from outside never silences its own template's handling of it.

Names are unique within a template, since two controls of one name would be one control: wherever each stands - in an
`<If>`, in content passed into a component - a repeated name is an error (`HX_ANALYZER_0106`). The content of an
inline `<target:Component>` override is a template of its own, so its names are apart from the enclosing template's.

#### Component roots: declarative vs programmatic

An `*.hxm` file is **always a declarative component** — a template. A **programmatic component** is a TypeScript
class extending the framework's `Component` base; it has no `*.hxm` file at all. The two are distinguished by file
type, not by a root attribute: `<Component>` roots a template, a `Component` subclass is code. Both share one tag
namespace (a declarative `Button.hxm` and a `class Button` collide — a duplicate-definition error).

A programmatic component's contract is its base's type arguments: `Component<TProps, TEvents, TParts>`. `TParts` -
its _part contracts_ - names what it builds in its own scope, by tag, and what each part is given, which only its code
knows otherwise; builds and editors check overrides on its usages against it, as they check a template's, and type
what a component put in a part's place receives. The contracts may be generic, the part contracts sharing the class's
type parameters, which each usage infers from what it binds:

```ts
export class List<T = unknown> extends Component<
  { items: readonly T[]; key?: string },
  object,
  { Item: { item: T; index: number } }
> {}
```

`<List items={users}>` with `users` a `User[]` gives each item an `item` that is a `User`. `NoParts` declares building
nothing; `Statement` and `Handler` declare it, so every statement and handler inherits it. Without `TParts`, overrides
on the component go unchecked.

#### Typings frontmatter

Component prop and event contracts are **TypeScript types**, not a DSL type grammar. The analyzer reads them at
build/dev-time through the TypeScript compiler; compilers stay per-file and TS-free, and runtime/on-the-fly
compilation is unaffected (typings never reach compiled definitions). A component declares its contract in a
frontmatter header via `props:` / `events:`, whose value is a TypeScript type — **either** a reference to a named
type **or** an inline type literal:

```
---
props: DataTableProps
---
<Component>...</Component>
```

```
---
props: {
  /** Visual emphasis of the table. @default 'default' */
  variant?: 'primary' | 'secondary' | 'default'
  fullWidth?: boolean
  columns: ColumnDef[]
}
events: {
  /** Raised after a row is committed. */
  rowSaved: RowData
}
---
<Component>...</Component>
```

Rules:

- **The DSL never parses the TypeScript.** The frontmatter parser captures a `props:` / `events:` / `params:` value
  as opaque text (a bare type name or a brace-balanced `{ … }` body) and hands it to the TypeScript compiler, which
  resolves and checks it. This is the line between _delegating to TypeScript_ (supported) and a fake-TypeScript
  subset grammar (never).
- **Reference vs inline.** `props: SomeType` resolves the named type through the TS program, including whatever it
  imports — use it for shared or imported types. An inline `props: { … }` body has no imports, so any named type it
  mentions (`ColumnDef`) must be **ambient/global**; a module-exported type belongs in the reference form (a `.ts`
  module that imports it). Inline is for self-contained or global contracts, co-located with the component.
- **Props are data.** Component prop types must be data-like — the analyzer rejects a function anywhere in them, a
  member of a member included, reported by its path (`HX_ANALYZER_0101`) - in a header at the member, in a class's
  TypeScript at the member's declaration, however far its props type is declared. TypeScript leaves a contract's
  members open (`ComponentData`) so contracts can be generic; the analyzer is where data-only holds. Provenance
  is not part of the type: a prop typed `string` accepts a dictionary reference, a config value, a literal or state,
  and the analyzer checks the _resolved value type_ of whatever source is bound against the declared type, regardless
  of source. (The framework no longer constrains a prop to be dictionary-sourced; inline string values are allowed.)
- **Enums** are ordinary TypeScript string or numeric enums / unions (`'a' | 'b'`), inline or referenced. An inline
  string value at a usage site (`variant="primary"`) is checked against the prop's union/enum.
- **Docs are TSDoc.** Prose and `@default` / `@example` / `@deprecated` live in `/** */` TSDoc on the type's members,
  read back through the TS symbol API — one docs source shared with converters and actions. There is no separate
  frontmatter doc convention for props.
- **Defaults** are documented with TSDoc `@default` and applied by the implementation (a template that seeds the
  value when unset, or the component class); the type itself carries no default value.

The same applies to `events:` (payload types). Converter and action parameter types are not declared in a header at
all — they come directly from the implementing TypeScript class's `TParams` (see CONVERTERS and ACTIONS).

#### Typed state

Every template's state is typed - an inline override's template's too - from what declares it, gives it and writes it,
so builds and editors check reads and bindings against types, not only names:

- **Declared**: the template's frontmatter `props` type.
- **Given**: a component's properties are not frozen to its contract, and whatever reaches it types its state - a
  usage's properties (`<Badge label="Hi" />`), `target:` properties however deep they reach
  (`<Shell card.badge:label="Hi" />`), what a part is given once a component is put in its place
  (`Item:Component="UserRow"`: `UserRow` receives what each item is given), and a programmatic component's part
  contracts, their type parameters inferred from what the usage binds. A value is typed by its source - a literal, a
  dictionary entry (a string), a config value, a state path - through its converters: a converter gives its
  `TReturn`, whatever it converts.
- **Written**: what an action writes back is typed as the action's parameter.

A declared type is authoritative: whatever gives or writes the state is checked against it. Otherwise the state's
type is what everything giving and writing it gives; where one of them is not known - a capture of an event
(`input.target.value={draft}`), a statement's write, an untyped source - the type is unknown, and nothing is checked
against a guess. A write into a member (`property="item.title"`) leaves the state's type as it is; the path written is
checked against it instead.

Checked against the types:

- every path read - in a binding, element text, a path a contract declares (`StatePath`/`StateTarget`) - member by
  member: a member its type has not is reported (`HX_ANALYZER_0111`, a warning); an array and a string have `length`;
- a value given to a declared property - a `target:` one, what a replacement receives and an action's argument
  included (`HX_ANALYZER_0105`). A property a contract does not declare stays an error where the component is used
  directly (`HX_ANALYZER_0103`), and lands as its state when it reaches it otherwise;
- a converter's source, against its `TValue` (`HX_ANALYZER_0112`);
- the controls a path names (`card:title`, `form.card:title`) - in a binding, a `target:` property, a path a
  contract declares - against the controls built there (`HX_ANALYZER_0026`, a warning).

Every value is typed by its source wherever it is given - a literal, a dictionary entry, a config value (an object's
members included), a state path, a converter's result - so a property, an action and a converter argument are checked
the same way.

Editors show a state path's type on hover - a control's property (`card:title`) included - with its docs and where
its type comes from, and complete its members after a dot. Not typed yet: the payloads events give captures, and the values statements write.

#### Attribute values

**How a value is written is what decides its meaning** — one spelling per concept, so no value is ambiguous and none
needs a second reading:

- **quoted text is static**: `variant="primary"`, `label='Save changes'`. Single and double quotes are fully
  interchangeable — the quote character carries no meaning of its own, so a consumer normalizes to whichever its lint
  rules prefer. Static text is valid only where the target declares a `string` or an enum/union type (an inline
  `'a' | 'b'` union or a referenced TypeScript enum/union) and is type-checked against it — which keeps arbitrary
  hardcoded translations inexpressible (a free-form string prop has nowhere to land) while letting enum values be
  written inline;
- **a value-less attribute is `true`**: `isVisible` is the short form of `isVisible={true}`;
- **braces hold an expression**: `value={userName}`, `title={@Buttons.save | Truncate(length: 40)}`. Braces are
  **required** for every expression, never optional, so adding a converter never reshapes a binding and a dynamic value
  is always visible as one;
- **the brace short form** binds a property to the state of the same name: `{userName}` is `userName={userName}`, and
  it takes converters like any other expression (`{userName | Truncate(length: 40)}`).

Element text follows the same split: `Save` is static text, `{@Buttons.save}` is a binding.

#### Binding sources

Inside `{...}` — and equally in converter arguments and `@hx-*` qualifier arguments, which share one grammar — a
source's kind is decided by its **lexical form alone**:

- a bare identifier/path is a **property path**: `{loginUsername}`, `{data.user}`;
- `@Dictionary.key` is a dictionary reference, `#Config.path` a config reference;
- `true`, `false` and numbers (`0`, `1.5`, `-2`) are **literals**: `{true}`, `{0}`. Booleans and numbers may be
  literal because their type cannot carry content — they never need translation and never vary by customer;
- a **quoted string** is a **string literal**: `{'primary'}` or `{"primary"}`, type-checked like static text;
- converters chain with `|` (see CONVERTERS).

Because a bare token is always a reference and a string literal is always quoted, the source a converter chain reads
is never in doubt: `{'circle' | Pick}` converts a string literal, `{circle | Pick}` converts the state at `circle`.

Compiled binding sources are discriminated by type — `{ "type": "state" | "dictionary" | "config" | "literal", ... }`
— with literals carrying valid JSON in `value` (a quoted string is normalized to its JSON form, `'primary'` →
`"primary"`, coerced by one `JSON.parse`; the static text of a quoted attribute compiles to that same literal). All
sources keep their reactivity as before; literals are static.

In a compiled template a property is its binding under its name - `{ "name": "title", "type": "dictionary",
"value": "Labels.title" }` - and a text is a `Content` carrying its binding itself - `{ "tag": "Content", "type":
"state", "value": "user.name" }` - so a template holds one object per property and one per text. A `Content` given
its `value` as a property stays valid, as do definitions written by hand or received over the network in either form.

Switch:

```xml
<Switch value={variant}>
    <Case is="primary">...</Case>
    <Case is="danger">...</Case>
    <Default>...</Default>
</Switch>
```

If:

```xml
<If value={isSaving}>...</If>
<If value={isSaving} isNot>...</If>
<If value={variant} is="primary">...</If>
<If value={rows} is={3}>...</If>
<If value={selectedId} is={id}>...</If>
```

The condition vocabulary is identical to `@hx-if` in \*.hxs: the subject is the `value` argument in both formats,
comparison arguments are the same `is`/`isNot` names with the same operand grammar (binding sources — properties,
enum string literals, boolean/number literals, dictionary/config references), and truthiness is the subject alone.
A non-boolean operand compares strictly (`is={0}` does not match `false`); a **boolean** operand tests the subject's
truthiness, so negation goes through the operand in both formats alike: `<If value={items.length} isNot>` (a
value-less attribute is `true`) renders while the subject is falsy, as `@hx-if(value: {x}, is: {false})` applies.
Learn the condition grammar once, use it in both formats. (`<Unless>` is a planned shorthand for the negation; not
implemented yet.)

`<If>` is structural: it adds no element and no name level of its own, so its children are addressed
(`{title:text}`) and styled (`@hx-style(for: title)`) as if they stood in its place. Its children are built when
the condition starts to hold and destroyed when it stops - the state they kept is released with them. For a
frequent purely visual toggle, prefer hiding in the component's \*.hxs -
`@hx-if(value: {x}, is: {false}) { display: none; }` - which keeps the children and their state.

Element events:

```xml
<button name="add" click.clientX={lastX} />
<input name="search" input.target.value={query} />
<span>{add:click.shiftKey}</span>
<span>{add:click.native.offsetX}</span>
```

An element's event is captured and read like any of its properties, by the event's name without the `on` prefix. Its
payload holds the fields of the event's DOM interface, copied as it is dispatched - `click` carries `clientX`,
`button`, `shiftKey`, `pointerId` and every other field of `PointerEvent` and the interfaces it extends - with
`currentTarget` set to the element raising it. A field holding an object keeps that object: `target` is the element
the event was dispatched at, so `input.target.value` reads the input's value. The dispatched event itself is
`native`, for what the copy leaves out: fields that force a layout (`offsetX`, `offsetY`, `layerX`, `layerY`), fields
that only describe the moment of dispatch (`eventPhase`, `defaultPrevented`), deprecated fields (`keyCode`, `which`)
and those of one browser alone.

An event dispatched inside an element is an event of the element as well, as it bubbles; one that does not bubble
(`focus`, `mouseenter`, `scroll`) is an event of its target alone. An element raises an event only while something is
interested in it - a binding to the event or to one of its fields, a handler - and the web platform hears every event
once per application, at its root element, so no element listens on its own. Handling an event never cancels it: a
handler runs once the event is dispatched. What a user's event changes - a click, a key, an edit, a focus - reaches the
page within the event's own task, so the frame that follows it shows it; other changes, and a stream of events like
pointer moves, scrolls or drags over an element, reach it once per frame.

Raise:

```xml
<!--DataTable.hxm, whose header declares `events: { rowSaved: { id: number; source: string } }`-->
<span>{rowSaved.id}</span>
<If value={isSaved}>
    <Raise name="saver" event="rowSaved" id={rowId} source="toolbar" />
</If>

<!--where DataTable is used-->
<DataTable name="table" rowSaved.id={savedId} />
<span>{table:rowSaved.id}</span>
```

`<Raise>` raises an event once, when it is built, and renders nothing. `event` names the event - an identifier,
usually static text; every other property is a field of the payload, bound like any component property
(`id={rowId}`, `source="toolbar"`, `title={@Labels.saved}`) and read at the moment it raises. Dotted and
control-addressed properties stay captures, as on any component, not payload fields. Its props type is open (an index
signature), so the analyzer accepts any field name while still checking `event`.

A Raise always raises its event on the component whose template it stands in - that is how a template raises the
events its `events:` header declares. Inside the template the event is read as that component's own state
(`{rowSaved.id}`); where the component is used it is captured (`rowSaved.id={savedId}`) and read as
`{table:rowSaved.id}`.

A name does not change where the event is raised. As for any control, it addresses the Raise itself: `{saver:id}`
reads one of its properties, and the component's users override it the usual way - `saver:Component=""` silences it,
`saver:Component="AuditedSaver"` replaces it.

Being built is what runs it. Inside `<If>` it raises each time the condition starts to hold, inside `<OnRaising>`
each time the handled event is raised; directly in a template it raises once, when the component is built. A
dimension switch updates it without raising again. Every binding to the event is notified once per raise, however many
of its fields are captured both ways - and on every raise, a field that reads as it did the raise before included,
since each raise is a new occurrence: a field read through an element, as `input.target.value` is, reads the same in
both payloads.

As with every event, the payload stays in state while anything is interested in the event - a binding to it or to
one of its fields, a handler while it handles the raise - one copy, the latest raise's, two-way like any property, so a
binding made after the raise still reads its fields. An event nothing is interested in when it is raised keeps no payload, so a read in the template sees a Raise built after it, and a
capture of a template's event belongs on its usage, which binds before the template's children build.

OnRaising:

```xml
<!--Toolbar.hxm-->
<button name="add">{@Labels.add}</button>
<DataTable name="table" />
<OnRaising event="add:click">
    <If value={add:click.shiftKey}>
        <Raise event="addedMany" x={add:click.clientX} />
    </If>
    <Execute action="Add" id={selectedId} />
</OnRaising>
<OnRaising name="onSaved" event="table:rowSaved">
    <Raise event="saved" id={table:rowSaved.id} />
</OnRaising>
```

`<OnRaising>` handles an event. Each time the event is raised, it builds its children - statements - one after another,
each waiting for the one before it, and destroys them once the last is done. A statement acts as it is built: a
`<Raise>` raises, an `<Update>` writes, an `<Execute>` runs its action, and an `<If>` builds the
statements inside it only while its condition holds. So a handler holds nothing between raises: an event is matched
as it is raised, by the handlers of the raising control's own template first, then of the template it stands in, and
so on outward, each told in that order. A handler standing directly in a template and given only a literal `event`
is not even built before an event it handles comes - it is built then, for that instance of the template, and kept
until the instance is updated or destroyed - so a template repeated a thousand times, as a list's items are, pays
nothing for its handlers until one is used.

`event` names the handled event the way a binding in the template reads it: `saved` for the template's own,
`add:click` for an element's, `table:rowSaved` for one a control's template raises - or many events at once, with tags
and wildcards among the controls (see _Handled paths_ below). The statements read the event's latest payload the same
way - `{add:click.clientX}` - and every field of it is there for them, though none of them is built before the event
is raised.

An event raised again while the statements still run is handled once they are done - raise after raise, never two at
once, each statement reading the payload current when it is built. A dimension switch updates the handler without
handling anything. It renders nothing and adds no name level; a name addresses it as any control, so
`onSaved:Component=""` silences it. Since the children exist only while an event is handled, the analyzer warns about
an element, a template, text or another handler among them. A passing visual effect on an event needs no handler:
`@hx-on-raising(event: add:click)` in the component's \*.hxs plays it (see Pulses under STYLES).

Update:

```xml
<!--Editor.hxm-->
<input name="field" value={draft} input.target.value={draft} />
<button name="clear">{@Labels.clear}</button>
<Card name="card" title={heading} />
<OnRaising event="clear:click">
    <Update property="draft" value="" />
    <Update property="card:title" value={@Labels.untitled} />
</OnRaising>
<Update property="count" value={0} />
```

`<Update>` writes `value` into `property` once, when it is built, and renders nothing: inside `<OnRaising>` and
`<OnUpdating>` on each pulse, inside `<If>` each time the condition starts to hold, directly in a template once, when the
component is built. A dimension switch updates it without writing again. `property` names the path as static text,
the way a binding in the template reads it - `count`, `user.name` for a path inside a value, `card:title` for a
control's property - and `value` is any binding source, read at the moment it writes. A value that resolves to
`undefined` clears the path.

A write inside a value writes a new value: writing `user.name` copies `user` and each object along the path, so
whatever holds the old `user` - a binding at the other end, a payload, a component - keeps it as it was, and
everything bound to the path or reading through it sees the change. An object of a class of its own, an element for
one, is not copied but changed in place.

The write is an ordinary state write, so it flows through two-way bindings like any other: above, writing
`card:title` reaches `heading`, which the card's usage bound `title` to, and writing `draft` empties the input bound to
it. A name addresses the Update itself, as for any control: an `<Update name="resetter" ... />` is
silenced where its component is used with `resetter:Component=""`.

OnUpdating:

```xml
<!--Editor.hxm-->
<OnUpdating property="draft">
    <Update property="isDirty" value={true} />
    <Raise event="edited" text={draft} />
</OnUpdating>
<OnUpdating property="card:title">
    <Update property="edits" value={edits | Increment} />
</OnUpdating>
```

`<OnUpdating>` handles a change of a property: each time its value changes it builds its children - statements - one
after another and destroys them once the last is done, as `<OnRaising>` does for an event. `property` names the
handled path as `<Update>` does, and the statements read the new value the same way, `{draft}`. A change of anything
inside the value is a change of it - writing `user.name` changes `user` - and so is a write of the whole value it is
inside. The value it starts with is not a change, and neither is a dimension switch that leaves the value as it was.

State is a value, not a stream of events, so changes collapse: those made in one go are handled once, and those made
while the statements still run are handled once more when they are done, with the value current then - each path on
its own, when a pattern reaches several (see _Handled paths_ below). There is no old
value to read; keep one in state when it is needed. A statement that writes the handled property, a path inside it or
a value it is inside would change what the handler handles and be handled again without end, so the analyzer warns
about it (`HX_ANALYZER_0110`). It renders nothing and adds no name level; a name addresses it as any control. In a
style, `@hx-on-updating(property: draft)` pulses on the same changes (see Pulses under STYLES).

Handled paths:

```xml
<!--App.hxm-->
<Shell name="shell" />
<OnRaising name="log" event="**.button:click">
    <Execute action="LogClick" source={log:source} x={log:payload.clientX} />
</OnRaising>
<OnUpdating name="edits" property="shell.*.Field:value">
    <Execute action="Track" field={edits:source.path} value={edits:value} />
</OnUpdating>
```

The path a handler handles names controls the way a binding does - each segment before `:` one level of the templates
defining them - and each segment may also be a component's tag, `*` or `**`:

- `cmpnt.MyCmpnt.sub:event` - the control named `sub` in every `MyCmpnt` the control `cmpnt` builds;
- `cmpnt.*.sub:event` - `sub` in any component one level inside `cmpnt`;
- `cmpnt.MyForm.*:event` - every control of every `MyForm` inside `cmpnt`;
- `cmpnt.**.MyForm.*:event` - the same for the `MyForm`s at any depth inside `cmpnt`;
- `**:event` - the template itself and every control at any depth; `*.**:event` the controls alone.

The part after `:` is what a binding names there: an event for `<OnRaising>`, a property path - `some.prop` - for
`<OnUpdating>`. A segment matches a control by its name, or else by its tag - case plays no part, a segment naming a
control and a tag at one level is ambiguous - and `**` stands for any number of levels, none included, so `a.**`
reaches `a` too; `**` never stands beside another. A level is a template, as for named controls: unnamed elements, an
`<If>`, a handler add none, content passed into a component is of the template it is written in, and a list's items are
its `Item` level, named by their keys. A tag or a wildcard reaches unnamed controls as well, which a path of names never
does. A path reaches only into the template the handler stands in: the root template's `**` reaches the whole
application. Statements and handlers are controls like any other, but a handler never handles what it writes itself.

A named handler writes what it handles before its statements are built, so they read it as its properties: `payload`
for an event and `value` for a change - typed by editors as what its path reaches - and `source`, where it comes
from: `path`, the control as the template reaches it (its name at each level it has one, its tag where not, `""` for
the template itself), its `name` and its `tag` - and for an event, `state`: the state of the template the event comes
from, the one the raising element or `<Raise>` is written in, read live as a statement reads it. A handler of
`**.remove:click` over a list reads the clicked item's index as `{log:source.state.index}`, current when the statement
reads it, an earlier removal included; editors type it as the state of the templates the path reaches. Each occurrence
keeps its own: two events raised in one go are handled
one after the other, each with its payload and source, while `{add:click.clientX}` reads the latest. Changes collapse
per path: changes of three controls made in one go are handled three times, and changes of one made while its
handling waits, once, with the latest value.

Events cost nothing until they are raised: whatever its path, a handler of events is matched as an event is raised,
walking up from the raising control, so a path of tags or wildcards costs what a path of names does. Where a path of
events reaches an unnamed node of the static content a platform renders in place of plain elements, that content
renders as components, since an unnamed static node raises nothing; a named one raises its own. A path of changes of
names is listened to at its one path; one of tags or wildcards follows the controls it reaches as they are built and
destroyed, and static content it reaches renders as components; the bound properties of an unnamed element, written
straight to the element while nothing else reads them, are kept in state once such a path reaches it. `**:click` in
the root template handles the clicks of every element, each matched as it is raised. Builds and editors
check the syntax (`HX_ANALYZER_0108`, `HX_ANALYZER_0109`), warn of a segment nothing matches (`HX_ANALYZER_0026`) and
of a statement writing a path the handler's own path reaches (`HX_ANALYZER_0110`), and complete names, tags, `*` and
`**` level by level.

#### Statements and handlers

A project writes its own statements and handlers on the bases the builtins use, and builds and editors check them
like the builtins - nothing in either knows a builtin by its tag name.

```ts
import { Handler, Statement } from "@heleonix/hx-core"
import type { StatePath, StateTarget } from "@heleonix/hx-language"

/** Clears a path, as a binding in the template reads it. */
export class Clear extends Statement<{ target: StateTarget }> {
  public static readonly hxName = "Clear"

  protected act(): void {
    this.context.state.setValue(this.resolvePath(String(this.readProperty("target"))), undefined)
  }
}

/** Handles each change of a signal. */
export class OnSignal extends Handler<{ readonly signal: StatePath }> {
  public static readonly hxName = "OnSignal"

  protected listen(): void {
    /* subscribe to this.resolvePath(...), calling this.handle() or this.handleLatest() */
  }

  protected stopListening(): void {
    /* unsubscribe */
  }
}
```

- A `Statement` acts once, when it is built: its properties are bound, then `act()` runs; a dimension switch rebinds them
  without acting again. That is `<Raise>`, `<Update>` and `<Execute>`.
- A `Handler` builds its children one after another each time it handles something and destroys them once the last is
  done, as `<OnRaising>` and `<OnUpdating>` do. It starts listening once its properties are bound and again after each
  update; `handle()` handles every occurrence, `handleLatest()` collapses the occurrences arriving before their
  handling starts into one. Handlings run one after another, never two at once. `listenToEvents(pattern)` and
  `listenToChanges(pattern)` listen to what a handled path names, tags and wildcards included, writing each
  occurrence's `payload` or `value` and `source` for a named handler, as `<OnRaising>` and `<OnUpdating>` do.
  A component raises its own events with `context.components.raiseEvent(this, event, createPayload)`, as `<List>`
  does, so they reach every handler whose path reaches it; `context.state.emitEvent` writes a payload at a path and
  tells what is bound there, but no handler.
- A property naming something as static text says what it names with its type, and builds and editors check and
  complete it accordingly: `StatePath` a path the component reads or watches, `StateTarget` a path it writes (counted
  as the template's state), `EventPath` an event it handles, `StatePattern` / `EventPattern` the paths or events it
  handles with tags and wildcards among the controls (see _Handled paths_), `HandledValue` what it writes of an
  occurrence, `EventName` an event it raises on the component whose
  template it stands in (its undeclared properties are the payload's fields), `ActionName` an action it executes (its
  undeclared properties are the action's parameters, checked as `<Execute>`'s are). A path is written as a binding in
  the template reads it - `count`, `user.name`, `card:title` - and resolved with `resolvePath`.
- Static text is checked and completed; a bound value (`target={pathName}`) names the path at runtime, so it is only
  read then.
- Inside a handler the analyzer expects statements (`HX_ANALYZER_0107`), and it warns when one of them writes what the
  handler handles (`HX_ANALYZER_0110`).

List:

```js
users = [
  { id: 1, fullname: "full name 1" },
  { id: 2, fullname: "full name 2" },
]
```

```xml
<!--Team.hxm-->
<div>
    <List name="team" items={users} key="id" Item:Component="UserRow" Item:selected={selectedId} />
</div>
<List items={users} key="id">
    <Item:Component>
        <span>{index}. {item.fullname}</span>
        <input value={item.fullname} input.target.value={item.fullname} />
    </Item:Component>
</List>
```

```xml
<!--UserRow.hxm-->
<Component>
    <div name="full">{item.fullname}</div>
    <If value={selected} is={item.id}>
        <em>{@Labels.selected}</em>
    </If>
</Component>
```

`<List>` renders each of its `items` with its `Item`, in order, and follows the items as they change. Each item is an
`<Item>`, given what the list's part contract for `Item` says - `item` and `index` - with `item` an element of what
`items` is bound to: with `users` typed `User[]`, each item's `{item}` is a `User` (see _Typed state_). `Item` is a control of the
list like any other: `Item:Component` gives it a component - by name, through a dictionary or config entry, or as an
inline template - and without one an item is a bare `<Item>`, which renders nothing. Each item reads the item as
`{item}` and its position as `{index}`; every other `Item:` property is given to every item under its own name, so
`Item:selected={selectedId}` is `{selected}` in each of them (`item` and `index` are the list's own). Every item reads
the list's one binding of such a property, so a thousand items cost one binding, not a thousand. The list adds
no element: its items stand in its place. A name addresses the list as any control, and its items are named by their
keys.

`selected` is the key of the selected item, or an array of keys for several, and each item reads whether it is among
them as `{isSelected}` - its own, as `item` and `index` are. A change of the selection tells only the items entering
or leaving it. It is bound both ways: an item writing `{isSelected}` adds or removes its key, writing a new array when
`selected` is one, so `<List items={rows} key="id" selected={selectedId}>` with a row writing `isSelected` on a click
selects it. Without `key`, an item's key is the item itself.

An item is bound to its place in the items both ways, so a write inside it - an input bound to `{item.fullname}` -
writes a new item and a new array of items, reaching whatever the list's `items` is bound to, while the old ones stay
as they were. An `Item:` property is bound both ways as well, so an item writing `{selected}` writes `selectedId`.

`key` names the field telling items apart, so an item keeps its component - what was typed into it, its focus, its
own state - while it moves. Of the items that change, those that move are updated with their new place, those added
are built, those removed destroyed, and the rest are left as they are. Each key is a string or number of its own,
without `.` or `:` (`HX_CORE_0210`). Without `key`, an item is its position. Items that are not an array render
nothing.

**Rendering only what is in view.** Given its items' size, a list renders only the items in view and `overscan` more
on each side (3 by default), in whatever scrolls it - an element, nested elements, or the page:

```xml
<div style="height: 240px; overflow-y: auto">
  <List name="feed" items={posts} key="id" estimatedItemSize={120} loading={isLoading}
        Item:Component="Post" Loading:Component="Spinner" />
</div>
<OnRaising event="feed:endReached"><Execute action="LoadPosts" posts={posts} loading={isLoading} /></OnRaising>
```

- `itemSize` says every item is as big (along the list's axis, in pixels on the web); `estimatedItemSize` says how big
  an item is taken to be until it is laid out and measured. A measured size above what is in view moves what is in
  view, so the list scrolls by as much to keep it still. With `key`, a measured size is the item's, kept with it as it
  moves and forgotten once it is gone; without it, the size is its position's. `orientation="horizontal"` lays the
  items along the other axis.
- With `itemSize`, an item scrolled out of view lends its component to one scrolled in: rebound to that item and its
  position, the component shows it, so scrolling builds and destroys no components. What a component holds of its own
  beyond its `item`, `index` and `Item:` properties - what was typed into it, its focus - goes with the component, so
  items keeping such state of their own take `estimatedItemSize`, each item scrolled in building its own component.
  Items moving while in view keep their components either way.
- The list stays without an element of its own: two spacers framing the rendered items keep the room of the others,
  each valid where the items stand (a list item in a list, a row in a table). What is in view is the list's part of the
  page's view within every element scrolling it, so an element growing with its content instead of scrolling still
  leaves only the items in the page's view to render, and a list below the fold renders only its overscan.
- Until it knows what is in view - a server rendering the page, the first frame - it renders the first `initialCount`
  items (10 by default), on the client and the server alike.
- Without a size, or on a platform measuring no layout, every item renders, as above.

**Loading more.** Near the end of its positions - within `threshold` of it, 5 by default - the list raises
`endReached` (`count`: the positions so far), near the start `startReached`, each once, again only after the view left
that edge or the count changed, and neither while `loading`. A list in view with no items is at its end, so its first
page loads the same way. `rangeChanged` (`first`, `last`) follows the positions in view; capture it like any event:
`rangeChanged.first={firstShown}`. `total` says how many positions there are when not all items are loaded yet: a
position in view whose item is missing (`undefined`) shows the `Placeholder` part, given its `index`; without a
`Placeholder:Component` the list renders up to the first missing item, its spacer keeping the room of the rest.

**Keeping the view still.** With `key`, items added or removed before those in view leave them where they are: the
item first in view keeps its place, so older messages loading above a chat's, or items removed above a feed's, move
nothing on screen. A change reordering the items rendered - sorting, reversing - is no adding or removing, so the
view stays at its position and shows what is there now. Without `key`, an item is its position, so nothing tells an
added item from a moved one, and the view stays at its position.

**Scrolling to a position.** `scrollTo={index}` scrolls to a position each time it changes, rendering what is there
before it scrolls. `scrollAlign` says where the position lands: at the `start` of the view (the default), its `center`,
its `end`, or - `nearest` - wherever scrolling least brings it in view, not scrolling when it already is, as a
browser's `scrollIntoView` does.

**Following the end.** `stickToEnd` keeps the list's end in view, as a chat or a log does:

```xml
<div style="height: 400px; overflow-y: auto">
  <List name="messages" items={messages} key="id" estimatedItemSize={48} stickToEnd={true} Item:Component="Message" />
</div>
<OnRaising event="messages:startReached"><Execute action="LoadOlder" messages={messages} loading={isLoading} /></OnRaising>
```

- It starts at its end: until it knows what is in view, it renders the last `initialCount` items, on the server as
  well, and then scrolls to its end.
- While its end is in view, items added at the end, or growing as they are measured, keep it there.
- Scrolled back from the end, it stays where it was scrolled to, so older messages loading above (`startReached`) move
  nothing on screen; scrolled to the end again, it follows it again.

**Parts beyond the items.** `Empty` renders while there are no items and none are loading, `Loading` after the items
while loading, and `Placeholder` once per missing position - each only once a component is given for it
(`Empty:Component="NoPosts"`, an inline `<Loading:Component>`), so these names claim nothing from the application's
own components. Like `Item`, each is given the list's `Empty:`, `Loading:` and `Placeholder:` properties under their
own names.

An inline `Item:Component` is a template of its own, as any inline override is, given what the `<Item>` it stands in
for is given: the list's part contract for `Item`, typed, and the list's `Item:` properties. Editors complete `{item}`,
`{index}` and those properties there - `{item.}` with the item's members - and the analyzer warns on a read that is
none of them nor written in the template itself (`HX_ANALYZER_0104`), not on state of the template holding the list.
Any inline override is given what the part it stands in for is given the same way, and a component put in a part's
place by name - `Item:Component="UserRow"` - receives it as well, checked against what it declares.

For now platform components cannot have properties like "some.property" if they are not supported, i.e. in Web HTML although the framework supports it, so it is up to a developer.

Every component gets its properties by itself from StateManager because it depends on its logic, i.e. some property is used as name and doesn't need value.
Every component subscribes to updates by itself as well because of the above

Lifecycle functions:
-build(usage, definition, context, parent, etc.)
-mount()
-update()
-unmount()
-destroy()
Every component implementation subscribes to needed notifications in states, dictionaries etc. by itself according to its logic

Create a package "web" with implementation of PlatformComponent for web

### DOCUMENTATION COMMENTS

All source formats except \*.hxs support doc comments: markdown text plus a small tag set (`@param`,
`@example`, `@deprecated`, `@see`). A doc comment is `/** ... */` — a regular comment whose inner text starts with
`*` — everywhere: JSONC bodies, the CSS-like format, and frontmatter headers. XML bodies carry no doc comments;
everything documentable about a component lives in its header.

Placement per format:

- `*.hxm`: the leading `/** */` in the frontmatter header documents the component. Per-member prose is **TSDoc** on
  the `props:` / `events:` type members (`/** */` inside the type text, read back through the TS symbol API), the same
  one docs source shared with converter and action parameters — there is no separate frontmatter doc convention for
  props.
- `*.hxs`: no doc comments for now - styles are bound to their component by filename and are never referenced by
  name, so there is no reference site to surface docs at. Plain `/* */` and `//` comments annotate sections and
  rules; editor tooling derives hover/override info from the rules themselves. Revisit if named reusable style
  fragments are introduced (they would be a referencable API).
- `*.hxt`: inline doc comments above a token declaration or a group block, keyed by the dot-joined path (e.g.
  `Colors.Bg.canvas`, `Colors.Roles.Primary`); a detached doc comment at the top of the file (followed by a blank
  line before the first group) documents the theme itself. A doc comment above an `@`-artifact documents it by name;
  `@param name text` documents a `@keyframes` timeline's `{prop}` parameters, like dictionary entry parameters.
- `*.hxd` / `*.hxc`: inline doc comments above individual entries; `@param name text` documents an entry's
  interpolation `{param}`s; a comment above the root `{` documents the file's definition.

```
---
/**
 * A confirmation dialog with OK/Cancel actions.
 * @example <ConfirmDialog title={@Dialogs.DeleteTitle} />
 */
props: {
  /** Text shown in the dialog header. */
  title: string
}
---
<Component>...</Component>
```

```jsonc
{
  /** Shown when deletion needs confirmation. @param name The item being deleted. */
  "DeleteWarning": "Delete {name}?",
}
```

```css
/** The framework's default design system. */

Colors {
  Bg {
    /** Base surface color for cards and panels. */
    canvas: {$Palette.Neutral.t10};
  }
}
```

Docs never reach runtime payloads: compilers emit them as separate sidecar artifacts (`Name.docs.json`, an
`IDocsManifest`), which packages ship under the `hxdocs` export condition next to the per-kind definition
conditions (`hxm`, `hxd`, ...). Sidecars can additionally be bundled into a single package-level docs manifest
(same shape, plus `package`/`version`) for documentation portals. The webpack plugin's library mode emits both:
`emitDocs` (per-source `*.docs.json` next to the `emitJson` definitions) and `emitDocsBundle` (one `hx.docs.json`).
Editor tooling (hover, completion docs) reads doc comments directly from workspace sources and joins shipped docs
to definitions by kind + name.

### SERVICES

A service is a plain **TypeScript class** `extends Service`, provided through `IApplicationBootstrap.services` like
every other framework element and resolved by its **class** rather than by a name (nothing in the DSL references a
service), through `this.context.services.get(SomeService)`. It is a singleton per application: built on first
resolution, dropped when the application stops. Actions reach services the same way, through their own context.

HttpService - provides many scenarios with requests:

- sequential requests
- parallel requests
- polling with intervals and specified number of retries
- optimistic updates with pending statuses
- etc
- Can inject other services.

### CONVERTERS

A converter is a plain **TypeScript class** `extends Converter<TValue, TReturn, TParams>`, with `async format`
(value → view) and `async parse` (view → state), so one chain serves two-way bindings. It is provided through
`IApplicationBootstrap.converters` like other framework elements and may inject other converters and providers. There
is no DSL header file: the analyzer discovers converter classes by their base type and reads the parameter contract
straight from `TParams` (`Parameters<Class["format"]>[1]`).

- **Binding name** = the class name minus the required `Converter` suffix — `TruncateConverter` → `Truncate` (the name
  it is provided under in the bootstrap). A class missing the suffix is a diagnostic.
- **`TParams` must be data.** It is constrained by `DataObject<TParams>`, which rejects function-typed members at any
  depth (callbacks are events, not data). Nested data objects and arrays are allowed; methodful objects (`Date`,
  `Map`, class instances) are not, since converter arguments are bound from the DSL's data sources.

```ts
interface TruncateParams {
  /** Maximum number of characters to keep. */
  length: number
  /** Appended when the value is shortened. */
  ellipsis?: "dots" | "none"
}

export class TruncateConverter extends Converter<string, string, TruncateParams> {
  async format(value: string, params: TruncateParams): Promise<string> {
    return value.length > params.length ? value.slice(0, params.length) : value
  }
}
```

Converters are applied to a binding source with the pipe syntax:

```
source | converter | converter(name: value, ...) | ...
```

- The source is any binding form: a property path, `@Dictionary.key`, `#Config.path`, a boolean, number or
  enum string literal (see Binding sources in COMPONENTS).
- A converter without arguments is written bare: `| Truncate`. Empty parens are an error — there is one canonical
  spelling. Builds and editors report a call the runtime refuses - empty parens, a positional argument, a chain as an
  argument (`HX_ANALYZER_0025`).
- Arguments are named-only `name: value` pairs, the same convention as `@hx-*` qualifiers in \*.hxs: each argument
  maps 1:1 to a typed parameter of the converter class. Positional arguments do not exist.
- Argument values use the binding-source grammar: a bare identifier is a property path, `@...` is a dictionary
  reference, `#...` is a config reference, `true`/`false`/numbers are literals, and a single-quoted `'text'` is a
  string literal type-checked against the parameter's declared enum/union type — e.g. `Pad(side: 'left')`.
- Reactivity falls out of the argument kind: a property argument re-evaluates the binding when the property changes,
  dictionary/config arguments follow culture/dimension switches, literals are static. There are no
  special semantics per argument — they are ordinary binding sources. A converter that reads dictionaries or configs
  through its context itself declares `isDimensionSensitive = true`, so its bindings follow dimension switches too.
- The chain runs left-to-right for `format` (state → view) and right-to-left for `parse` (view → state). Each
  converter receives its resolved arguments as one plain object in both directions: `format(value, args)` /
  `parse(value, args)`.
- An argument is a plain source, not a chain: converters inside arguments (`length: #Cfg.len | toNumber`) are a
  compile error.

```xml
<Button
    price={data.price | Round(digits: #UIConfig.digits) | Currency(code: #UIConfig.currency)}
    title={@Products.title | Truncate(length: #UIConfig.len, ellipsis: #UIConfig.ellipsis)}
    created={data.createdAt | DateFormat(format: @Formats.shortDate)}
    width={#SomeConfig.value | Scale(by: zoomLevel)}
/>
```

The `price` binding compiles into:

```json
{
  "type": "state",
  "value": "data.price",
  "converters": [
    { "name": "Round", "args": { "digits": { "type": "config", "value": "UIConfig.digits" } } },
    { "name": "Currency", "args": { "code": { "type": "config", "value": "UIConfig.currency" } } }
  ]
}
```

Parsing happens in the compiler; the runtime binder consumes structured data only — it resolves argument sources,
subscribes to the reactive ones and passes the resolved args object into `format`/`parse`.

Typings and docs come straight from the TypeScript class — no header file. `TParams`'s members are the argument
contract, and their prose comes from TSDoc on those members, read back through the TS symbol API. Contracts ship in
the package's `hx.meta.json` (`converters` section) so a consuming package validates calls without re-scanning the
library's sources.

The analyzer validates converter chains with the same codes in builds and editors: unknown converter, unknown and
missing argument names, and each argument value through the ordinary binding-source machinery — the declared params
act as the argument's contract, so string-literal arguments check against a param's enum/union and other literals
kind-check exactly like component props.

### ACTIONS

An action is a plain **TypeScript class** `extends Action<TParams>` with a single `execute(params)`, returning nothing
or a promise; it reaches services, configs, dictionaries and dimensions through its `context`. Like converters, it is discovered by its base type (no header), the
**registry name** is the class name minus the required `Action` suffix (`SubmitAction` → `Submit`) under which it is
provided through `IApplicationBootstrap.actions`, and `TParams` is `DataObject`-constrained (no functions at any depth).

An action is run by the builtin `<Execute>` component. Its `action` attribute is a registry reference naming the
action class; the **sibling attributes are the action's named parameters** (not `param1`/`param2`), validated
dependently against `TParams` — unknown action, unknown/missing argument, and value-kind checks, exactly like
converter arguments.

```xml
<OnRaising event="save:click">
    <Execute action="Submit" id={rowId} saving={isSaving} savedId={savedId} />
    <Raise event="saved" id={savedId} />
</OnRaising>
```

Parameter direction is expressed with TypeScript's native `readonly`:

- a **`readonly` parameter** is an **input** — any binding source may be bound (dictionary, config, literal, state,
  prop) and its value is kind-checked against the parameter type;
- a **mutable parameter** is **in-out** — the action writes back to it, so it must bind a **writable state/prop path**
  (a literal, dictionary or config there is an error); it is not value-checked, since state is gradual.

```ts
interface SubmitParams {
  /** Row id to submit (input). */
  readonly id: number
  /** Set while the request runs (in-out - must bind a writable state path). */
  saving: boolean
  /** Receives the saved id (in-out). */
  savedId: number
}

export class SubmitAction extends Action<SubmitParams> {
  public async execute(params: SubmitParams): Promise<void> {
    params.saving = true
    params.savedId = await this.context.services.get(Api).submit(params.id)
    params.saving = false
  }
}
```

`execute` reads and writes `params` as a plain object, with ordinary assignments; `<Execute>` wires it into state.
A change anywhere under `params` is a write to state; everything else in an action is plain JavaScript, so data is
prepared in locals and copies and reaches state when it is assigned to a parameter:

- A read is the bound value as it is now, so the action sees its own writes at once and, after an `await`, those
  made elsewhere.
- What the action writes up to its next `await` - or its end - is written to state as one write, through each
  parameter's binding like any write, so bindings update and handlers watching the path see it while the action still
  runs: above, `isSaving` holds while the request is on its way. A loop writing a thousand items is one update, and
  each part of an action after an `await` updates state as it runs.
- An object or array read from `params` is a view of state, not the stored object. Writing a field of it
  (`params.user.name = "Ann"`), an item (`params.rows[0] = row`) or calling a method that changes it (`push`, `splice`,
  `sort`, ...) writes a new value at its path - each object along it copied once per write to state, so nothing
  changes an object state holds. Spread, `Object.keys`, `JSON.stringify` and iteration read a view as plain data;
  `structuredClone` rejects one, so hand it the raw data (`getRaw`, below).
- A method returning items - `slice`, `filter`, `concat`, `toSorted`, ... - returns a copy of the action's own: changing
  it, or an item in it, changes nothing in state until the copy is assigned to a parameter, as
  `params.rows = rows` after swapping two of its items. Callbacks of `map`, `forEach`, `find` and the like receive
  each item as a view of its path.
- `this.getRaw(params.rows)` returns what a view shows as the plain data state holds - the action's own writes
  included, never a copy - for work over a whole collection: a search, a sort, a sum, data handed to a library. A view
  costs a proxy per item it reaches, the raw data what plain JavaScript does. It is typed read-only and frozen in a
  development build; a change is made on a copy and assigned, as
  `params.rows = this.getRaw(params.rows).toSorted(byLabel)`, and a later write through `params` copies what it
  changes rather than changing what was returned. It is read once: after an `await`, read it again.
- Writing a parameter bound to anything but a state path - a literal, a dictionary, a config - fails
  (`HX_CORE_0701`); writing one the Execute was not given does nothing, which suits an optional output left unbound.

`<Execute>` is a statement: it acts once, when it is built, and waits for the action, so inside a handler the
statements after it read what it wrote, and the next handling waits as well; directly in a template the components
after it are built once the action is done. An action that throws fails the handling, and the statements after it do
not run; an action reporting its errors to the template writes them to a parameter. Once the application stops, a
still running action writes nothing more and reads the values it last saw.

One instance of an action serves every `<Execute>` naming it until the application stops, so runs can overlap: a run
keeps what it needs in locals and `params`, never in fields of the action.

A mutable parameter bound to a path of the template's own state counts as that state, as a `StateTarget` does, and
the analyzer warns of a handler whose action writes what the handler handles (`HX_ANALYZER_0110`). A project's own
component executes an action the same way by declaring the property naming it with `ActionName`: its undeclared
properties are then checked as the action's parameters.

### PROVIDERS

Provide dictionary definitions, component definitions, style definitions, theme definitions, configs definitions (in yhis case a config to fetch other configs needs to be available earlier, i.e. defined at compile time).

- Can inject ConfigProvider
- Can inject services

index.html -> `<div id="root"></div>`

index.js -> `new MyApplication().run()`

### OTHER NOTES

Configs don't have interpolation with component properties. They can reference own properties and other configs

Should i implement styles in the same approach as Dictionaries via common instances and bindings?

Dictionaries and configs in the first version don't have references to other dictionaries or configs, only to component properties. It will be in v2.

Definition providers in the first version don't have events to notify about changes in definitions or their parts, like dictionaryChanged, dictionaryEntryChanged, dictionariesChanged, dictionaryEntriesChanged etc. so that managers can subscribe and update corresponding bindings etc.
