// Jours de Lexis : des numéros entiers (jours depuis 1970), calculés en heure locale.
// Une journée Lexis commence à 4 h du matin : un lot fait à 0 h 30 compte pour la veille.
// (En v1, un lot fait après minuit comptait pour le lendemain et pouvait coûter un joker.)

const HEURE_DEBUT = 4;

export function aujourdhui(ts = Date.now()) {
  const d = new Date(ts - HEURE_DEBUT * 3600e3);
  return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5);
}

/** 0 = dimanche … 6 = samedi */
export function jourSemaine(j) {
  return new Date(j * 864e5).getUTCDay();
}

export function dateLisible(j, options = { day: "numeric", month: "long" }) {
  return new Date(j * 864e5).toLocaleDateString("fr-FR", { timeZone: "UTC", ...options });
}
