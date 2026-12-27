import { MAX_PHOTO_BYTES } from '../shared/types.ts';

/** Côté le plus long : net en grand sur un téléphone, et léger à charger. */
const SIDE = 640;

function toBlob(dataUrl: string) {
  const [, type, data] = dataUrl.match(/^data:([^;,]+);base64,(.+)$/)!;
  return new Blob([Uint8Array.from(atob(data), (character) => character.charCodeAt(0))], { type });
}

/** Réduit une photo avant l'envoi. La redessiner enlève aussi le lieu et la date que les téléphones y glissent. */
export async function shrink(source: Blob | string) {
  const image = await createImageBitmap(typeof source === 'string' ? toBlob(source) : source);
  const scale = Math.min(1, SIDE / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const context = canvas.getContext('2d')!;
  // Les boutiques détourent souvent leurs produits : sans fond, ils deviendraient noirs.
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  for (const quality of [0.82, 0.65, 0.45]) {
    const photo = canvas.toDataURL('image/jpeg', quality);
    if (photo.length * 0.75 < MAX_PHOTO_BYTES) return photo;
  }
  throw new Error('Photo trop lourde');
}
