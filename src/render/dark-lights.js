// A light that does not reach a pixel costs it nothing: three runs the whole reflection model for
// every light in the scene, and most of ours (six muzzle and blast lights, two torches) are dark
// most of the time. Adding nothing or not adding it is the same picture.
import { ShaderChunk } from "../vendor/three-r180.js";

const CALL = "\t\tRE_Direct( directLight,";

export function skipDarkLights() {
  const chunk = ShaderChunk.lights_fragment_begin;
  if (!chunk.includes(`if ( directLight.visible ) RE_Direct(`))
    ShaderChunk.lights_fragment_begin = chunk.replaceAll(CALL, "\t\tif ( directLight.visible ) RE_Direct( directLight,");
}
