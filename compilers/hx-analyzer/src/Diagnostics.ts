import type { DiagnosticSeverity } from "./DiagnosticSeverity"

export const Diagnostics = {
  unknownComponent: {
    code: "HX_ANALYZER_0001",
    severity: "error" as DiagnosticSeverity,
    message: "Unknown component '<{0}>': no definition, builtin or dependency provides it.",
  },
  unknownDictionaryEntry: {
    code: "HX_ANALYZER_0002",
    severity: "error" as DiagnosticSeverity,
    message: "Unresolved dictionary reference '@{0}': no dictionary provides this entry.",
  },
  unknownConfigEntry: {
    code: "HX_ANALYZER_0003",
    severity: "error" as DiagnosticSeverity,
    message: "Unresolved config reference '#{0}': no config provides this entry.",
  },
  unknownThemeToken: {
    code: "HX_ANALYZER_0004",
    severity: "error" as DiagnosticSeverity,
    message: "Unresolved theme reference '{0}': no theme it can resolve against defines this token.",
  },
  themeAliasCycle: {
    code: "HX_ANALYZER_0005",
    severity: "error" as DiagnosticSeverity,
    message: "Theme token '{0}' is part of an alias cycle: '{$...}' references must resolve without cycles.",
  },
  unknownThemeBase: {
    code: "HX_ANALYZER_0019",
    severity: "error" as DiagnosticSeverity,
    message: "Unknown base theme '{0}' of the '{1}' theme: no theme of that name is provided.",
  },
  themeBaseCycle: {
    code: "HX_ANALYZER_0020",
    severity: "error" as DiagnosticSeverity,
    message: "Base theme '{0}' leads back to this theme: {1}.",
  },
  duplicateThemeFile: {
    code: "HX_ANALYZER_0021",
    severity: "error" as DiagnosticSeverity,
    message: "The '{0}' theme has more than one file for the same dimension ({1}): a theme has one file per dimension.",
  },
  reservedComponentName: {
    code: "HX_ANALYZER_0022",
    severity: "error" as DiagnosticSeverity,
    message:
      "'{0}' is the name of a framework builtin: a component named so would take its place in every template. Rename it.",
  },
  unknownScopeSegment: {
    code: "HX_ANALYZER_0006",
    severity: "error" as DiagnosticSeverity,
    message: "Unknown scope segment '{0}' in '@hx-style(for: {1})': it names no child control or component type.",
  },
  unknownConverter: {
    code: "HX_ANALYZER_0009",
    severity: "error" as DiagnosticSeverity,
    message: "Unknown converter '{0}': no converter class declares it.",
  },
  invalidConverterCall: {
    code: "HX_ANALYZER_0025",
    severity: "error" as DiagnosticSeverity,
    message: "{0}",
  },
  unknownConverterArgument: {
    code: "HX_ANALYZER_0010",
    severity: "error" as DiagnosticSeverity,
    message: "Unknown argument '{0}' of converter '{1}'.",
  },
  missingConverterArgument: {
    code: "HX_ANALYZER_0011",
    severity: "error" as DiagnosticSeverity,
    message: "Missing required argument '{0}' of converter '{1}'.",
  },
  unknownOverrideComponent: {
    code: "HX_ANALYZER_0012",
    severity: "error" as DiagnosticSeverity,
    message: "Component override resolves to unknown component '{0}' (for target '{1}').",
  },
  converterValueMismatch: {
    code: "HX_ANALYZER_0112",
    severity: "error" as DiagnosticSeverity,
    message: "{0} is not a value converter '{1}' takes: expected {2}, got {3}.",
  },
  unknownOverrideTarget: {
    code: "HX_ANALYZER_0023",
    severity: "error" as DiagnosticSeverity,
    message:
      "Override target '{0}' on '<{1}>' reaches nothing: '{2}' is neither the name nor the tag of a component built there.",
  },
  ambiguousOverrideTarget: {
    code: "HX_ANALYZER_0024",
    severity: "error" as DiagnosticSeverity,
    message:
      "Override target '{0}' on '<{1}>' is ambiguous: '{2}' names a control and a component tag at one level. Rename the control.",
  },
  missingHxName: {
    code: "HX_ANALYZER_0018",
    severity: "error" as DiagnosticSeverity,
    message:
      "Class '{0}' must declare its own static hxName - the name templates reference this {1} by. Declared, not derived from the class name, so it survives minification.",
  },
  unknownAction: {
    code: "HX_ANALYZER_0014",
    severity: "error" as DiagnosticSeverity,
    message: "Unknown action '{0}': no action class declares it.",
  },
  unknownActionArgument: {
    code: "HX_ANALYZER_0015",
    severity: "error" as DiagnosticSeverity,
    message: "Unknown argument '{0}' of action '{1}'.",
  },
  missingActionArgument: {
    code: "HX_ANALYZER_0016",
    severity: "error" as DiagnosticSeverity,
    message: "Missing required argument '{0}' of action '{1}'.",
  },
  inOutNotWritable: {
    code: "HX_ANALYZER_0017",
    severity: "error" as DiagnosticSeverity,
    message: "In-out argument '{0}' of action '{1}' must bind a writable state path, not {2}.",
  },
  unresolvedPropsType: {
    code: "HX_ANALYZER_0100",
    severity: "error" as DiagnosticSeverity,
    message: "The props/events type of '<{0}>' cannot be resolved by TypeScript.",
  },
  functionProp: {
    code: "HX_ANALYZER_0101",
    severity: "error" as DiagnosticSeverity,
    message: "Prop '{0}' of '<{1}>' is a function; component props must be data - handle callbacks as events.",
  },
  propTypeMismatch: {
    code: "HX_ANALYZER_0102",
    severity: "error" as DiagnosticSeverity,
    message: "'{0}' is not an allowed value of '{1}' on {2} (expected one of: {3}).",
  },
  unknownProp: {
    code: "HX_ANALYZER_0103",
    severity: "error" as DiagnosticSeverity,
    message: "Property '{0}' is not declared by the props/events type of '<{1}>'.",
  },
  valueKindMismatch: {
    code: "HX_ANALYZER_0105",
    severity: "error" as DiagnosticSeverity,
    message: "{0} is not assignable to '{1}' on {2}: expected {3}, got {4}.",
  },
  duplicateControlName: {
    code: "HX_ANALYZER_0106",
    severity: "error" as DiagnosticSeverity,
    message:
      "Control name '{0}' is used more than once in the template of '<{1}>': names are unique within a template, since two controls of one name would be one control.",
  },
  nonStatementInHandler: {
    code: "HX_ANALYZER_0107",
    severity: "warning" as DiagnosticSeverity,
    message:
      "'<{0}>' inside '<{1}>' would exist only while the handler runs: a handler builds its children each time it handles something and destroys them once they have acted, so it holds statements - <Raise>, <If>, <Execute>, <Update>.",
  },
  invalidHandledEvent: {
    code: "HX_ANALYZER_0108",
    severity: "error" as DiagnosticSeverity,
    message:
      "'{0}' is not an event to handle: name it as a binding in the template reads it - 'saved', 'add:click', 'table:rowSaved'.",
  },
  invalidPropertyPath: {
    code: "HX_ANALYZER_0109",
    severity: "error" as DiagnosticSeverity,
    message:
      "'{0}' is not a property for {1}: name it as a binding in the template reads it - 'count', 'user.name', 'card:title'.",
  },
  selfUpdatingHandler: {
    code: "HX_ANALYZER_0110",
    severity: "warning" as DiagnosticSeverity,
    message:
      "'{0}', written inside '<{2}>', changes '{1}' the handler handles, so each write is handled again, without end.",
  },
  unknownStateBinding: {
    code: "HX_ANALYZER_0104",
    severity: "warning" as DiagnosticSeverity,
    message:
      "State path '{0}' resolves to nothing: not declared, not bound at any usage of '{1}' and not written in its template.",
  },
  unknownControl: {
    code: "HX_ANALYZER_0026",
    severity: "warning" as DiagnosticSeverity,
    message: "'{0}' reaches nothing: no control '{1}' is built there.",
  },
  pulseWithoutAnimation: {
    code: "HX_ANALYZER_0028",
    severity: "warning" as DiagnosticSeverity,
    message:
      "'{0}' starts no animation or transition, so its rules show for a single frame: a pulse lasts as long as the animations and transitions its rules start. Declare an 'animation' in the block, or a 'transition' in the style.",
  },
  unknownDictionaryParameter: {
    code: "HX_ANALYZER_0027",
    severity: "warning" as DiagnosticSeverity,
    message: "Parameter '{0}' of '@{1}' resolves to nothing in the state of the components reading the entry ({2}).",
  },
  unknownStateMember: {
    code: "HX_ANALYZER_0111",
    severity: "warning" as DiagnosticSeverity,
    message: "'{0}' has no member '{1}': its type is {2}.",
  },
} as const
