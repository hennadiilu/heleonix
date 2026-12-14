export const COMPONENT_MESSAGES = {
  unterminatedAttributeValue: "Unterminated attribute value.",
  invalidBindingExpression: (raw: string) => `Invalid binding expression: '${raw}'.`,
  overrideTagAttributes: "An inline component override cannot have attributes.",
  overrideTagWithoutHost: "An inline component override must be a child of a component usage.",
} as const
