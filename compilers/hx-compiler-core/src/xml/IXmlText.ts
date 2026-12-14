export interface IXmlText {
  type: "text"

  value: string

  // The span of the text as written, its surrounding whitespace left out.
  start: number

  end: number
}
