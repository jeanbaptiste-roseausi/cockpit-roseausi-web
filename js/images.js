// Images collées ou jointes dans un fil Agent (07/12/2026, branche agent-saisie-images-2026-12-07).
// Avant l'envoi, la page réduit chaque image à 1600 px de grand côté au plus (canvas), en JPEG qualité 0,85. Un PNG
// reste en PNG s'il tient sous 1,5 Mo après réduction (capture d'écran nette), sinon il passe en JPEG. Les octets
// partent en base64 avec le message ; la fonction agent les range dans un seau privé.

export const TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];
export const MAX_IMAGES = 4;
export const COTE_MAX = 1600;
const PNG_MAX = 1.5 * 1024 * 1024;
const QUALITE = 0.85;

const lireDataUrl = (blob) => new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => ko(r.error); r.readAsDataURL(blob); });
const toBlob = (cv, type, q) => new Promise((ok) => cv.toBlob((b) => ok(b), type, q));

async function decoder(file) {
  if (typeof createImageBitmap === "function") {
    try { return await createImageBitmap(file); } catch { /* repli sur <img> */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}

/** Le fichier est-il une image acceptée (PNG, JPEG, WebP, GIF) ? */
export const accepte = (f) => !!f && TYPES.includes(String(f.type || "").toLowerCase());

/**
 * Réduit une image et rend { media_type, data (base64 sans en-tête), url (data: pour la vignette), largeur, hauteur,
 * octets }. Lève une erreur si l'image ne se lit pas.
 */
export async function reduire(file) {
  const src = await decoder(file);
  const w0 = src.width || src.naturalWidth, h0 = src.height || src.naturalHeight;
  if (!w0 || !h0) throw new Error("Image illisible.");
  const k = Math.min(1, COTE_MAX / Math.max(w0, h0));
  const w = Math.max(1, Math.round(w0 * k)), h = Math.max(1, Math.round(h0 * k));
  let blob = null;
  const png = String(file.type).toLowerCase() === "image/png";
  // PNG déjà assez petit : gardé tel quel.
  if (png && k === 1 && file.size <= PNG_MAX) blob = file;
  else {
    const cv = document.createElement("canvas");
    cv.width = w; cv.height = h;
    const cx = cv.getContext("2d");
    if (png) {
      cx.drawImage(src, 0, 0, w, h);
      const b = await toBlob(cv, "image/png");
      if (b && b.size <= PNG_MAX) blob = b;
    }
    if (!blob) {
      // JPEG : fond blanc sous les zones transparentes.
      cx.fillStyle = "#fff";
      if (png) { cx.globalCompositeOperation = "destination-over"; cx.fillRect(0, 0, w, h); cx.globalCompositeOperation = "source-over"; }
      else { cx.fillRect(0, 0, w, h); cx.drawImage(src, 0, 0, w, h); }
      blob = await toBlob(cv, "image/jpeg", QUALITE);
    }
  }
  src.close?.();
  if (!blob) throw new Error("Image illisible.");
  const url = await lireDataUrl(blob);
  const media_type = blob.type || (png ? "image/png" : "image/jpeg");
  return { media_type, data: url.slice(url.indexOf(",") + 1), url, largeur: w, hauteur: h, octets: blob.size };
}
