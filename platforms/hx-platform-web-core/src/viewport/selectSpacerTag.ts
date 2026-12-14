const SPACER_TAGS: Readonly<Record<string, string>> = {
  ul: "li",
  ol: "li",
  menu: "li",
  table: "tr",
  thead: "tr",
  tbody: "tr",
  tfoot: "tr",
  tr: "td",
  select: "option",
  optgroup: "option",
  datalist: "option",
}

// A spacer must be valid where the items stand: a list item in a list, a row in
// a table, a cell in a row.
export function selectSpacerTag(parentTag: string | undefined): string {
  return (parentTag && SPACER_TAGS[parentTag.toLowerCase()]) || "div"
}
