// Plafond mensuel des agents réglable dans Réglages (30/11/2026, branche plafond-agents-2026-11-30).
//
// Carte « Agents » : champ « Plafond mensuel » en dollars (entier, 1 au moins), bouton Enregistrer, dépense du mois
// (même cumul que le bandeau des panneaux Agent). Valeur gardée dans la base du cockpit (préférence « plafond_agents »,
// fonction reglages), pas dans le navigateur : elle suit sur téléphone et dans l'appli installée.
// La fonction agent la relit avant chaque échange ; 10 $ tant que rien n'est enregistré.
import { reglagesApi } from "./api.js";
import { esc, ic, toast } from "./ui.js";
import { niveauPlafond, plafondRegle } from "./agent.js";

const CLE = "plafond_agents";
const CONSOLE_USD = 90;

const P = { info: null, err: null, busy: false, saisie: null };
let hote = null;

const usd = (x) => `${Number(x || 0).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`;
const nb = (n) => Number(n || 0).toLocaleString("fr-FR");

async function charger() {
  try { P.info = await reglagesApi.agents(); P.err = null; } catch (e) { P.err = e.message; }
  dessiner();
}

function dessiner() {
  if (!hote || !hote.isConnected) return;
  const i = P.info;
  let corps;
  if (P.err && !i) corps = `<div class="banner">${ic("alert", "ic-sm")}<span>${esc(P.err)} <button class="lnk" type="button" data-pa-relire>Réessayer</button></span></div>`;
  else if (!i) corps = `<p class="empty">Lecture du plafond…</p>`;
  else {
    const niv = niveauPlafond(i.cumul.cout_usd, i.plafondUsd);
    const valeur = P.saisie ?? String(Math.round(i.plafondUsd));
    corps = `<form class="pa-form" data-pa-form novalidate>
        <div class="fld"><label for="pa-usd">Plafond mensuel</label>
          <div class="pa-l"><input id="pa-usd" type="number" inputmode="numeric" min="1" step="1" required value="${esc(valeur)}" aria-describedby="pa-aide"><span class="pa-u" aria-hidden="true">$</span>
          <button class="btn pri" type="submit" ${P.busy ? "disabled" : ""}>${P.busy ? "Enregistrement…" : "Enregistrer"}</button></div></div>
      </form>
      <p class="pa-dep" data-pa-niveau="${niv}">Ce mois <b>${nb(i.cumul.jetons)} jetons · <span class="${niv === "crit" ? "neg" : niv === "warn" ? "warn" : ""}">${usd(i.cumul.cout_usd)}</span></b> sur ${usd(i.plafondUsd)}</p>
      ${niv === "crit" ? `<div class="banner" style="margin-top:8px">${ic("alert", "ic-sm")}<span>Plafond atteint. Les agents ne lancent plus d'appel ce mois-ci.</span></div>` : ""}
      <p class="small muted" id="pa-aide">Au plafond, les agents ne lancent plus d'appel. Le compteur repart à zéro le 1er de chaque mois. ${i.regle ? "" : `Rien n'est encore enregistré, le plafond est de ${usd(i.defautUsd)}. `}La Console Anthropic coupe de toute façon à ${CONSOLE_USD} $ par mois.</p>`;
  }
  hote.innerHTML = `<section class="card" style="margin-top:14px" aria-labelledby="pa-h"><div class="card-h"><h2 id="pa-h">Agents</h2></div>${corps}</section>`;
}

async function enregistrer(texte) {
  const v = Number(String(texte).trim().replace(",", "."));
  if (!Number.isInteger(v) || v < 1) { toast("Plafond mensuel : un nombre entier de dollars, 1 $ au moins.", "err"); return; }
  P.busy = true; P.saisie = String(v); dessiner();
  try {
    await reglagesApi.enregistrer(CLE, v);
    P.saisie = null;
    toast(`Plafond mensuel des agents enregistré, ${usd(v)}.`);
    await charger();
    plafondRegle(P.info?.plafondUsd ?? v, P.info?.cumul);
  } catch (e) { toast(`Plafond non enregistré (${e.message}).`, "err"); }
  finally { P.busy = false; dessiner(); }
}

/** Monte la carte « Agents » dans Réglages. */
export function monterCartePlafond(el) {
  hote = el; P.saisie = null;
  el.addEventListener("submit", (e) => {
    if (!e.target.closest("[data-pa-form]")) return;
    e.preventDefault();
    if (!P.busy) enregistrer(el.querySelector("#pa-usd")?.value ?? "");
  });
  el.addEventListener("input", (e) => { if (e.target.id === "pa-usd") P.saisie = e.target.value; });
  el.addEventListener("click", (e) => { if (e.target.closest("[data-pa-relire]")) charger(); });
  dessiner();
  charger();
}
