/**
 * What a component is given or raises: data. TypeScript leaves the members open, so a contract can be generic
 * (`items: readonly T[]`); builds and editors reject a function anywhere in it (`HX_ANALYZER_0101`).
 */
export type ComponentData<T> = { [K in keyof T]: unknown }
