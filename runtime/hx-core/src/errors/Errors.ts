import { IErrorInfo } from "./IErrorInfo"

export const Errors = {
  // Common errors 0001-0099
  unknownComponent: {
    code: "HX_CORE_0001",
    ...(DEV && { message: "The '{0}' component is unknown (probably it was not provided)." }),
  },

  duplicateHxName: {
    code: "HX_CORE_0002",
    ...(DEV && {
      message:
        "Two classes are registered under the name '{0}'. A subclass inherits its base's static hxName - declare its own.",
    }),
  },

  // Application errors 0100-0199
  applicationLifecycle: {
    code: "HX_CORE_0100",
    ...(DEV && { message: "The application failed to process stage '{0}' due to: {1}." }),
  },
  noRootElement: {
    code: "HX_CORE_0101",
    ...(DEV && { message: "The root element of the application was not found in the DOM by the selector: '{0}'." }),
  },
  noRootHost: {
    code: "HX_CORE_0102",
    ...(DEV && {
      message: "The application published a theme or style while it had no root host (before start or after stop).",
    }),
  },

  // Component errors 0200-0299
  componentCreation: {
    code: "HX_CORE_0200",
    ...(DEV && { message: "Could not create a component: '{0}'." }),
  },
  componentBuild: {
    code: "HX_CORE_0201",
    ...(DEV && { message: "Could not build a component: '{0}'." }),
  },
  componentUpdate: {
    code: "HX_CORE_0202",
    ...(DEV && { message: "Could not update a component: '{0}'." }),
  },
  definitionRetrieval: {
    code: "HX_CORE_0203",
    ...(DEV && { message: "Could not retrieve definition for component: '{0}' because of: {1}." }),
  },
  invalidOverrideComponent: {
    code: "HX_CORE_0204",
    ...(DEV && { message: "Component override resolved to an unknown component: '{0}' (for target '{1}')." }),
  },
  staleComponent: {
    code: "HX_CORE_0205",
    ...(DEV && { message: "The '{0}' component belongs to an application run that has already stopped." }),
  },
  invalidEventName: {
    code: "HX_CORE_0206",
    ...(DEV && { message: "The '{0}' Raise has no valid event name to raise: '{1}' is not an identifier." }),
  },
  invalidHandledEvent: {
    code: "HX_CORE_0207",
    ...(DEV && {
      message:
        "The '{0}' OnRaising has no valid event to handle: '{1}' is not an event path like 'saved', 'add:click' or '**.button:click'.",
    }),
  },
  invalidPropertyPath: {
    code: "HX_CORE_0208",
    ...(DEV && {
      message:
        "The '{0}' {1} has no valid property: '{2}' is not a property path like 'count', 'user.name' or 'card:title'.",
    }),
  },
  invalidActionName: {
    code: "HX_CORE_0209",
    ...(DEV && { message: "The '{0}' Execute has no valid action to execute: '{1}' is not an identifier." }),
  },
  invalidListKey: {
    code: "HX_CORE_0210",
    ...(DEV && {
      message:
        "The '{0}' List cannot tell an item apart by its key '{1}': each item needs a string or number key of its own, without '.' or ':'.",
    }),
  },

  // Dictionary errors 0300-0399
  dictionaryDefinitionProviding: {
    code: "HX_CORE_0300",
    ...(DEV && { message: "Could not provide definition for dictionary: '{0}'." }),
  },
  dictionaryEntryRetrieval: {
    code: "HX_CORE_0301",
    ...(DEV && { message: "Could not find a dictionary entry: '{0}'." }),
  },

  // Config errors 0400-0499
  configDefinitionProviding: {
    code: "HX_CORE_0400",
    ...(DEV && { message: "Could not provide definition for config: '{0}'." }),
  },
  configEntryRetrieval: {
    code: "HX_CORE_0401",
    ...(DEV && { message: "Could not find a config entry: '{0}'." }),
  },

  // Binding errors 0500-0599
  unknownConverter: {
    code: "HX_CORE_0500",
    ...(DEV && { message: "The '{0}' converter is unknown (probably it was not provided)." }),
  },

  // Scheduler errors 0600-0699
  schedulerJob: {
    code: "HX_CORE_0600",
    ...(DEV && { message: "A scheduled '{0}' job failed due to: {1}." }),
  },

  // Action errors 0700-0799
  unknownAction: {
    code: "HX_CORE_0700",
    ...(DEV && { message: "The '{0}' action is unknown (probably it was not provided)." }),
  },
  unwritableActionParameter: {
    code: "HX_CORE_0701",
    ...(DEV && {
      message:
        "The '{0}' action wrote '{1}', an input: only a parameter its Execute binds to a state path is written back.",
    }),
  },

  // Service errors 0800-0899
  unknownService: {
    code: "HX_CORE_0800",
    ...(DEV && { message: "The '{0}' service is unknown (probably it was not provided)." }),
  },
  circularServiceDependency: {
    code: "HX_CORE_0801",
    ...(DEV && { message: "The '{0}' service depends on itself through its own constructor." }),
  },

  // Dimension errors 0900-0999
  unknownDimension: {
    code: "HX_CORE_0900",
    ...(DEV && { message: "The '{0}' dimension is not declared. Declared dimensions: {1}." }),
  },
  invalidDimensionValue: {
    code: "HX_CORE_0901",
    ...(DEV && { message: "The '{0}' value is not declared for the '{1}' dimension. Declared values: {2}." }),
  },

  // Theme errors 1000-1099
  unknownThemeBase: {
    code: "HX_CORE_1000",
    ...(DEV && { message: "The '{0}' theme, the base of the '{1}' theme, is unknown (probably it was not provided)." }),
  },
  themeBaseCycle: {
    code: "HX_CORE_1001",
    ...(DEV && { message: "Themes are built on each other in a cycle: {0}." }),
  },

  // Style errors 1100-1199
  invalidQualifierEvent: {
    code: "HX_CORE_1100",
    ...(DEV && {
      message: "The '{0}' style qualifier has no valid event: '{1}' is not an event path like 'saved' or 'add:click'.",
    }),
  },
  invalidQualifierProperty: {
    code: "HX_CORE_1101",
    ...(DEV && {
      message:
        "The '{0}' style qualifier has no valid property: '{1}' is not a property path like 'count', 'user.name' or 'card:title'.",
    }),
  },
} as const satisfies Record<string, IErrorInfo>
