// Interaction modes and what each one permits. One small table, so every input path asks the same question
// instead of re-deriving it from scattered flags (the cause of the "stuck after pressing a button" reports).
//
//   gallery   a modal is open over the scene: nothing behind it may move or look.
//   panorama  360-degree look-around: drag and wheel look, walking is off; a new destination closes it first.
//   flight    a camera flight to a viewpoint is running: walking keys end it (skip to the destination), Escape too.
//   intro     the raised establishing shot, held until the first input.
//   walk      normal first-person walking.
export function currentMode({ gallery, panorama, flight, intro }) {
  if (gallery) return 'gallery';
  if (panorama) return 'panorama';
  if (flight) return 'flight';
  if (intro) return 'intro';
  return 'walk';
}

export const PERMITS = {
  gallery: { walk: false, look: false, zoom: false, skipsFlight: false },
  panorama: { walk: false, look: false, zoom: false, skipsFlight: false },
  flight: { walk: false, look: false, zoom: false, skipsFlight: true },
  intro: { walk: true, look: true, zoom: true, skipsFlight: false },
  walk: { walk: true, look: true, zoom: true, skipsFlight: false },
};
