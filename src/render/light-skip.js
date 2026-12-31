// The scene keeps a fixed set of lamps and window lights so shaders never recompile at a doorway, and most of them are
// black at any moment (daytime lamps, far lamps, and every lamp and window light on lightmapped surfaces). Three shades
// a black light in full, per pixel. A light's contribution is proportional to its colour, so returning early when it is
// black changes no pixel. Import this before anything compiles.
import { ShaderChunk } from 'three';

const guard = (chunk, fn, color) => chunk.replace(new RegExp(`(void ${fn}\\([^{]*\\{)`), `$1\n\t\tif ( ${color} == vec3( 0.0 ) ) return;`);

export const PATCHED = [['RE_Direct_Physical', 'directLight.color'], ['RE_Direct_RectArea_Physical', 'rectAreaLight.color']];
for (const [fn, color] of PATCHED) ShaderChunk.lights_physical_pars_fragment = guard(ShaderChunk.lights_physical_pars_fragment, fn, color);
