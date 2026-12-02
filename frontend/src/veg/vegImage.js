// A vegetable's picture, made small in the browser before it is sent: the picture (at most 480 px, JPEG) and a thumbnail (at most 96 px) for lists and
// the vegetable choice. The quality steps down until each fits what the server keeps (85,000 and 12,000 characters).
export const IMAGE_MAX = 85000, THUMB_MAX = 12000;

const load = file => new Promise((ok, bad) => {
  if (!file || !/^image\//.test(file.type)) { bad(new Error('Choose a picture (JPG, PNG or WebP)')); return; }
  const url = URL.createObjectURL(file), img = new Image();
  img.onload = () => { URL.revokeObjectURL(url); ok(img); };
  img.onerror = () => { URL.revokeObjectURL(url); bad(new Error('This file could not be read as a picture')); };
  img.src = url;
});
// The picture drawn at most `side` px on its longer side, as a JPEG data URL no longer than `max` characters (smaller and plainer until it fits).
function shrink(img, side, max) {
  for (let s = side; s >= 48; s = Math.round(s * 0.8)) {
    const k = Math.min(1, s / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height)), w = Math.max(1, Math.round((img.naturalWidth || img.width) * k)), h = Math.max(1, Math.round((img.naturalHeight || img.height) * k));
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(img, 0, 0, w, h);   // a white back for see-through PNGs
    for (const q of [0.82, 0.7, 0.58, 0.45]) { const d = c.toDataURL('image/jpeg', q); if (d.length <= max) return d; }
  }
  throw new Error('This picture could not be made small enough: try another one');
}
export async function makePicture(file) {
  const img = await load(file);
  return { image: shrink(img, 480, IMAGE_MAX), thumb: shrink(img, 96, THUMB_MAX) };
}
