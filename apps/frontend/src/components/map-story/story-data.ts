/*
 * The facts the home page's scroll story tells. The story is SCRIPTED: the same
 * eight Algiers pharmacies, the same stops and the same answers every time, so
 * the animation always reads the same. It is an illustration, not live data,
 * and it reads nothing from the API or from any store. Live stock is on the
 * search and pharmacy pages. The ids below are keys for this story only; they
 * are not pharmacy ids in the database, so nothing here links to /pharmacy/:id.
 */

import { distanceMeters } from "@/lib/geo";
import { DEFAULT_ORIGIN } from "@/lib/format";

export const PH = {
  meziane: "story-meziane",
  hydraPins: "story-hydra-pins",
  elbiarCentre: "story-elbiar-centre",
  koubaGaridi: "story-kouba-garidi",
  babEzzouar: "story-bab-ezzouar",
  bmrColonne: "story-bmr-colonne",
  cheragaSalam: "story-cheraga-salam",
  belouizdad: "story-belouizdad",
} as const;

export type StoryPharmacy = { id: string; name: string; commune: string; lat: number; lng: number; phone: string; pharmacist: string };

export const pharmacies: StoryPharmacy[] = [
  { id: PH.meziane, name: "Pharmacie Meziane", commune: "Alger Centre", lat: 36.7651, lng: 3.0503, phone: "+213 21 63 40 12", pharmacist: "Dr. S. Meziane" },
  { id: PH.hydraPins, name: "Pharmacie des Pins", commune: "Hydra", lat: 36.7449, lng: 3.0391, phone: "+213 23 48 11 07", pharmacist: "Dr. A. Belkacem" },
  { id: PH.elbiarCentre, name: "Pharmacie du Centre", commune: "El Biar", lat: 36.7671, lng: 3.0312, phone: "+213 21 92 05 66", pharmacist: "Dr. N. Hamidi" },
  { id: PH.koubaGaridi, name: "Pharmacie Garidi", commune: "Kouba", lat: 36.7273, lng: 3.0798, phone: "+213 23 70 38 91", pharmacist: "Dr. K. Ouali" },
  { id: PH.babEzzouar, name: "Pharmacie Ennour", commune: "Bab Ezzouar", lat: 36.7213, lng: 3.1836, phone: "+213 23 92 14 50", pharmacist: "Dr. Y. Saadi" },
  { id: PH.bmrColonne, name: "Pharmacie La Colonne", commune: "Bir Mourad Raïs", lat: 36.7378, lng: 3.0514, phone: "+213 23 55 61 29", pharmacist: "Dr. F. Rahmani" },
  { id: PH.cheragaSalam, name: "Pharmacie Es-Salam", commune: "Chéraga", lat: 36.7669, lng: 2.9591, phone: "+213 23 31 07 44", pharmacist: "Dr. L. Benali" },
  { id: PH.belouizdad, name: "Pharmacie du 1er Mai", commune: "Belouizdad", lat: 36.7527, lng: 3.0702, phone: "+213 21 67 22 03", pharmacist: "Dr. R. Djebbar" },
];

export const getPharmacy = (id: string) => pharmacies.find((p) => p.id === id)!;

export const GARIDI = PH.koubaGaridi;
export const MEZIANE = PH.meziane;

const garidiPharmacy = getPharmacy(GARIDI);

/** Ventoline at Garidi: the one pharmacy that has it in the story, 3 boxes, counted 12 minutes ago. */
export const garidi = {
  pharmacy: garidiPharmacy,
  qty: 3,
  updatedMins: 12,
  meters: distanceMeters(DEFAULT_ORIGIN, garidiPharmacy),
};

/** Tonight's garde in the story. */
const ON_DUTY: string[] = [PH.hydraPins, PH.koubaGaridi, PH.cheragaSalam];
export const onDuty = pharmacies.filter((p) => ON_DUTY.includes(p.id));

/** A few well-stocked lines from Meziane's shelf, for the pharmacist beat. */
export const mezianeShelf = [
  { id: "shelf-1", name: "Doliprane", strength: "1000 mg", qty: 24 },
  { id: "shelf-2", name: "Augmentin", strength: "1 g", qty: 12 },
  { id: "shelf-3", name: "Glucophage", strength: "850 mg", qty: 18 },
  { id: "shelf-4", name: "Efferalgan", strength: "500 mg", qty: 9 },
];
