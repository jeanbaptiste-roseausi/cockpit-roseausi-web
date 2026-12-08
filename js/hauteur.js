// Zones de saisie ajustées à la hauteur du texte (08/12/2026, branche saisie-auto-hauteur-2026-12-08).
// Toutes les textarea du cockpit, sauf celle de l'éditeur de livrable (classe ed-t, qui garde sa propre logique),
// grandissent avec leur texte pendant la frappe, le collage, la dictée et quand une fiche s'ouvre avec un texte
// déjà rempli. Elles ne descendent jamais sous leur hauteur de départ (rows et min-height de la feuille de style),
// et défilent dedans au-delà d'un plafond. Plafond par défaut, 70 % de la zone visible (visualViewport, donc clavier
// déduit sur téléphone). Un profil peut donner son propre plafond (saisie des agents, dans agent.js).
// field-sizing: content n'est pas utilisé, Safari iOS ne le gère pas partout et il ignore rows.

const profils = [];
const exclue = (t) => t.classList.contains("ed-t") || t.dataset.hauteur === "fixe";

/** Hauteur visible de la fenêtre, clavier déduit sur téléphone. */
export function hauteurVisible() {
  const vv = window.visualViewport;
  return Math.round(vv?.height || window.innerHeight || document.documentElement.clientHeight || 600);
}

/** Hauteur d'une ligne et bordures + marges intérieures de la textarea. */
export function mesures(t) {
  const cs = getComputedStyle(t);
  const fs = parseFloat(cs.fontSize) || 16;
  const lh = parseFloat(cs.lineHeight) || fs * 1.45;
  const bordV = (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0);
  const padV = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
  return { lh, bordV, padV, sizing: cs.boxSizing };
}

/**
 * Ajuste la hauteur de t à son texte. min (px, facultatif) : au moins cette hauteur, en plus de la hauteur de
 * départ donnée par rows et la feuille de style ; max (px) : plafond, au-delà la zone défile dedans.
 */
export function ajuster(t, { min = 0, max } = {}) {
  if (!t || !t.isConnected || exclue(t)) return;
  if (!t.offsetWidth && !t.offsetHeight) return; // masquée : ajustée à son affichage (focus ou saisie)
  const plafond = max ?? Math.round(hauteurVisible() * 0.7);
  // Mesure sur la hauteur de départ : la zone se rétrécit quand on efface. Le défilement des ancêtres et de la zone
  // est gardé, pour éviter tout saut pendant la frappe.
  const ancetres = [];
  for (let p = t.parentElement; p; p = p.parentElement) if (p.scrollTop) ancetres.push([p, p.scrollTop]);
  const sx = window.scrollX, sy = window.scrollY, st = t.scrollTop;
  t.style.height = "";
  const { bordV, sizing } = mesures(t);
  const depart = t.offsetHeight;
  const contenu = t.scrollHeight + (sizing === "border-box" ? bordV : 0);
  const bas = Math.max(depart, min);
  const h = Math.max(bas, Math.min(contenu, plafond));
  t.style.height = (sizing === "border-box" ? h : h - bordV) + "px";
  t.style.overflowY = contenu > h + 1 ? "auto" : "hidden";
  t.scrollTop = st;
  t._hw = t.offsetWidth;
  for (const [p, v] of ancetres) if (p.scrollTop !== v) p.scrollTop = v;
  if (window.scrollX !== sx || window.scrollY !== sy) window.scrollTo(sx, sy);
}

/** Profil d'un type de textarea : test(t) vrai, options(t) donne { min, max } ; apres(t) après l'ajustement. */
export function profil(test, options, apres) { profils.unshift({ test, options, apres }); }

/** Ajuste t avec son profil (ou le défaut). */
export function ajusterAuto(t) {
  if (!t || t.tagName !== "TEXTAREA" || exclue(t)) return;
  const p = profils.find((x) => x.test(t));
  ajuster(t, p?.options ? p.options(t) : {});
  p?.apres?.(t);
}

/** Toutes les textarea affichées. */
export function ajusterTout(racine = document) {
  for (const t of racine.querySelectorAll("textarea")) ajusterAuto(t);
}

// Ajustement groupé à l'image suivante (rendus, fenêtre, clavier).
let attente = null;
function plusTard(liste) {
  if (!liste.length) return;
  if (!attente) {
    attente = new Set();
    requestAnimationFrame(() => { const l = attente; attente = null; for (const t of l) ajusterAuto(t); });
  }
  for (const t of liste) attente.add(t);
}

if (typeof document !== "undefined") {
  document.addEventListener("input", (e) => { if (e.target?.tagName === "TEXTAREA") ajusterAuto(e.target); });
  // Une zone masquée à son rendu (onglet, panneau) prend sa hauteur dès qu'on y entre.
  document.addEventListener("focusin", (e) => { if (e.target?.tagName === "TEXTAREA") ajusterAuto(e.target); });
  // Rendus qui injectent une textarea (fiches, formulaires, fil Agent) ou changent son texte sans input.
  // Zone révélée (onglet Notes, panneau) ou largeur changée : le texte se répartit autrement, nouvel ajustement.
  const vues = new WeakSet();
  const ro = typeof ResizeObserver === "function" ? new ResizeObserver((l) => {
    plusTard(l.map((e) => e.target).filter((t) => t.isConnected && t.offsetWidth && t.offsetWidth !== t._hw));
  }) : null;
  const suivre = (l) => { for (const t of l) if (ro && !vues.has(t)) { vues.add(t); ro.observe(t); } };
  const obs = new MutationObserver((muts) => {
    const l = [];
    for (const m of muts) {
      if (m.type === "childList") {
        for (const n of m.addedNodes) {
          if (n.nodeType !== 1) continue;
          if (n.tagName === "TEXTAREA") l.push(n);
          else if (n.querySelector?.("textarea")) l.push(...n.querySelectorAll("textarea"));
        }
        if (m.target.tagName === "TEXTAREA") l.push(m.target);
        if (ro) for (const n of m.removedNodes) {
          if (n.nodeType !== 1 || n.isConnected) continue;
          const r = n.tagName === "TEXTAREA" ? [n] : n.querySelectorAll ? [...n.querySelectorAll("textarea")] : [];
          for (const t of r) { ro.unobserve(t); vues.delete(t); }
        }
      }
    }
    if (l.length) { suivre(l); plusTard(l); }
  });
  const go = () => { obs.observe(document.body, { childList: true, subtree: true }); const l = [...document.querySelectorAll("textarea")]; suivre(l); plusTard(l); };
  if (document.body) go(); else document.addEventListener("DOMContentLoaded", go);
  // Fenêtre redimensionnée, clavier ouvert ou fermé : plafond recalculé.
  const toutes = () => plusTard([...document.querySelectorAll("textarea")]);
  window.addEventListener("resize", toutes);
  window.visualViewport?.addEventListener("resize", toutes);
}
