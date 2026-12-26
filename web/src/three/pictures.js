/**
 * The pictures of the street: small ones first, so the scene can start, then the large ones when the
 * graphics level asks for them. Nothing here uses blob: addresses, which the security policy forbids.
 */
import { LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RepeatWrapping, SRGBColorSpace, Texture } from "/vendor/three/three.js";
import { STREET } from "./street-assets.js";

const bitmaps = new Map();

async function bitmap(file, onBytes) {
  if (!bitmaps.has(file.url)) {
    const loading = (async () => {
      const response = await fetch(file.url);
      if (!response.ok) throw new Error(`${file.url}: ${response.status}`);
      return response.blob();
    })();
    loading.catch(() => bitmaps.delete(file.url));
    bitmaps.set(file.url, loading);
  }
  const blob = await bitmaps.get(file.url);
  onBytes?.(file.bytes);
  return createImageBitmap(blob, { colorSpaceConversion: "none", premultiplyAlpha: "none" });
}

/** One picture as a texture, by its name in the street or as a pair of files. `large` picks the finer file · repeat: it tiles · colour: it is a colour, not numbers */
export async function loadPicture(name, { large = false, repeat = false, colour = false, mips = true, sharp = 1 } = {}, onBytes) {
  const texture = new Texture(await bitmap((Array.isArray(name) ? name : STREET.pictures[name])[large ? 0 : 1], onBytes));
  texture.flipY = false;
  texture.colorSpace = colour ? SRGBColorSpace : NoColorSpace;
  if (repeat) texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = mips ? LinearMipmapLinearFilter : LinearFilter;
  texture.generateMipmaps = mips;
  texture.anisotropy = sharp;
  texture.needsUpdate = true;
  return texture;
}

/** How many bytes a set of pictures has. */
export const weigh = (names, large) => names.reduce((sum, name) => sum + STREET.pictures[name][large ? 0 : 1].bytes, 0);
