/**
 * Interactive features for the villa tour - toggleable objects like lamps, lights, and TV.
 *
 * These are supplementary interactions beyond the doors/sliders/garage. Each entry defines:
 * - id: unique identifier
 * - type: 'toggle' (on/off state) or 'dimmer' (adjustable intensity)
 * - room: which room(s) this interactive belongs to
 * - nodes: mesh names in the scene to find
 * - materials: material name patterns to control (for emissive changes)
 * - prompt: [x, y, z] position for the interaction prompt (plan frame: x east, y north, z elevation)
 * - promptLabel: contextual label for the prompt button
 * - property: what to animate ('emissiveIntensity', 'visible', etc.)
 * - onValue/offValue: values for on and off states
 * - startsOn: whether the interactive starts in the on state
 *
 * The interactions class will find objects by node name or material pattern and register them.
 */

// Interactive objects organized by room/area
export const FEATURE_INTERACTIVES = [
  // ============ LIVING ROOM ============
  {
    id: 'living_tv',
    type: 'toggle',
    room: 'Living room',
    nodes: ['TV_screen', 'TV_Screen', 'tv_screen', 'LIVING_TV'],
    materials: ['TV_screen', 'tv_screen_mat'],
    prompt: [2.6, 4.5, 0.0],
    promptLabel: { on: 'Turn off TV', off: 'Turn on TV' },
    property: 'emissiveIntensity',
    onValue: 0.8,
    offValue: 0,
    startsOn: false,
    reach: 2.5,
  },

  // ============ BEDROOMS - LAMP TOGGLES ============
  // Olive suite bedside lamp
  {
    id: 'olive_lamp',
    type: 'toggle',
    room: 'Olive suite',
    nodes: [],
    materials: ['P6_bulb_warm', 'P6_bulb_olive'],
    prompt: [4.0, 14.5, 0.0],
    promptLabel: { on: 'Turn off lamp', off: 'Turn on lamp' },
    property: 'emissiveIntensity',
    onValue: 2.4,
    offValue: 0,
    startsOn: true,
    reach: 2.0,
    controlsLighting: true, // This is controlled by the main lighting system
  },

  // Graphite suite bedside lamp
  {
    id: 'graphite_lamp',
    type: 'toggle',
    room: 'Graphite suite',
    nodes: [],
    materials: ['P6_bulb_warm', 'P6_bulb_graphite'],
    prompt: [4.0, 14.5, 3.31],
    promptLabel: { on: 'Turn off lamp', off: 'Turn on lamp' },
    property: 'emissiveIntensity',
    onValue: 2.4,
    offValue: 0,
    startsOn: true,
    reach: 2.0,
    controlsLighting: true,
  },

  // Ochre suite lamp
  {
    id: 'ochre_lamp',
    type: 'toggle',
    room: 'Ochre suite',
    nodes: [],
    materials: ['P6_bulb_warm', 'P6_bulb_ochre'],
    prompt: [6.5, 9.0, 3.31],
    promptLabel: { on: 'Turn off lamp', off: 'Turn on lamp' },
    property: 'emissiveIntensity',
    onValue: 2.4,
    offValue: 0,
    startsOn: true,
    reach: 2.0,
    controlsLighting: true,
  },

  // Family lounge lamp
  {
    id: 'family_lamp',
    type: 'toggle',
    room: 'Family lounge',
    nodes: [],
    materials: ['P6_bulb_warm', 'P6_bulb_family'],
    prompt: [2.5, 7.5, 3.31],
    promptLabel: { on: 'Turn off lamp', off: 'Turn on lamp' },
    property: 'emissiveIntensity',
    onValue: 2.4,
    offValue: 0,
    startsOn: true,
    reach: 2.0,
    controlsLighting: true,
  },

  // ============ BATHROOMS - VANITY LIGHTS ============
  // Inlay bath vanity light
  {
    id: 'inlay_vanity',
    type: 'toggle',
    room: 'Inlay bath',
    nodes: ['VANITY_inlay', 'vanity_light_inlay'],
    materials: ['vanity_light', 'P6_bulb_vanity'],
    prompt: [1.5, 14.8, 0.0],
    promptLabel: { on: 'Turn off vanity light', off: 'Turn on vanity light' },
    property: 'emissiveIntensity',
    onValue: 1.5,
    offValue: 0,
    startsOn: false,
    reach: 1.8,
  },

  // Brass bath vanity light
  {
    id: 'brass_vanity',
    type: 'toggle',
    room: 'Brass bath',
    nodes: ['VANITY_brass', 'vanity_light_brass'],
    materials: ['vanity_light', 'P6_bulb_vanity'],
    prompt: [6.3, 11.8, 3.31],
    promptLabel: { on: 'Turn off vanity light', off: 'Turn on vanity light' },
    property: 'emissiveIntensity',
    onValue: 1.5,
    offValue: 0,
    startsOn: false,
    reach: 1.8,
  },

  // Indigo bath vanity light
  {
    id: 'indigo_vanity',
    type: 'toggle',
    room: 'Indigo bath',
    nodes: ['VANITY_indigo', 'vanity_light_indigo'],
    materials: ['vanity_light', 'P6_bulb_vanity'],
    prompt: [1.4, 14.6, 3.31],
    promptLabel: { on: 'Turn off vanity light', off: 'Turn on vanity light' },
    property: 'emissiveIntensity',
    onValue: 1.5,
    offValue: 0,
    startsOn: false,
    reach: 1.8,
  },

  // ============ KITCHEN ============
  // Kitchen pendant lights
  {
    id: 'kitchen_pendant',
    type: 'toggle',
    room: 'Kitchen',
    nodes: ['KITCHEN_pendant', 'pendant_kitchen'],
    materials: ['P6_bulb_warm', 'pendant_light'],
    prompt: [5.5, 8.5, 0.0],
    promptLabel: { on: 'Turn off pendant', off: 'Turn on pendant' },
    property: 'emissiveIntensity',
    onValue: 2.0,
    offValue: 0,
    startsOn: false,
    reach: 2.0,
  },

  // ============ OUTDOOR - POOL & GARDEN LIGHTS ============
  // Pool light (cyan glow)
  {
    id: 'pool_light',
    type: 'toggle',
    room: 'Rear garden',
    nodes: ['POOL_light', 'pool_glow'],
    materials: ['pool_light', 'pool_glow'],
    prompt: [14.0, 10.0, -0.1],
    promptLabel: { on: 'Turn off pool light', off: 'Turn on pool light' },
    property: 'emissiveIntensity',
    onValue: 1.0,
    offValue: 0,
    startsOn: false,
    reach: 3.0,
    isAccent: true, // Controlled separately from room lamps
  },

  // Garden path lights
  {
    id: 'garden_path',
    type: 'toggle',
    room: 'Side garden',
    nodes: ['GARDEN_path_light', 'path_light'],
    materials: ['path_light', 'garden_light'],
    prompt: [10.0, 1.5, 0.0],
    promptLabel: { on: 'Turn off garden lights', off: 'Turn on garden lights' },
    property: 'emissiveIntensity',
    onValue: 0.8,
    offValue: 0,
    startsOn: false,
    reach: 2.5,
    isAccent: true,
  },

  // Terrace lights
  {
    id: 'terrace_light',
    type: 'toggle',
    room: 'Roof terrace',
    nodes: ['TERRACE_light', 'terrace_pendant'],
    materials: ['terrace_light', 'P6_bulb_terrace'],
    prompt: [4.5, 6.5, 6.5],
    promptLabel: { on: 'Turn off terrace light', off: 'Turn on terrace light' },
    property: 'emissiveIntensity',
    onValue: 1.5,
    offValue: 0,
    startsOn: false,
    reach: 2.0,
    isAccent: true,
  },

  // Porch light (entrance)
  {
    id: 'porch_light',
    type: 'toggle',
    room: 'Entrance court',
    nodes: ['PORCH_light', 'entrance_light'],
    materials: ['porch_light', 'P6_bulb_porch'],
    prompt: [5.5, 4.8, 0.0],
    promptLabel: { on: 'Turn off porch light', off: 'Turn on porch light' },
    property: 'emissiveIntensity',
    onValue: 1.2,
    offValue: 0,
    startsOn: false,
    reach: 2.5,
    isAccent: true,
  },
];

// Quick lookup by ID
export const FEATURE_BY_ID = Object.fromEntries(FEATURE_INTERACTIVES.map((f) => [f.id, f]));

// Group by room for efficient lookup
export const FEATURES_BY_ROOM = FEATURE_INTERACTIVES.reduce((acc, f) => {
  if (!acc[f.room]) acc[f.room] = [];
  acc[f.room].push(f);
  return acc;
}, {});

// All toggleable feature IDs
export const TOGGLE_IDS = FEATURE_INTERACTIVES.filter((f) => f.type === 'toggle').map((f) => f.id);
