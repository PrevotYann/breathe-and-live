import { SYSTEM_ID } from "../config/rule-data.mjs";
import { normalizeDerivedStatKey, toNumber as formulaToNumber } from "./actor-derived-formulas.mjs";
import { getActiveBreaths } from "./breath-effects.mjs";

function toNumber(value, fallback = 0) {
  return formulaToNumber(value, fallback);
}

function normalizeText(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function getSystem(source) {
  return source?.system ?? source ?? {};
}

function getConditionState(source, key) {
  return getSystem(source)?.conditions?.[key] ?? {};
}

export function isConditionActive(source, key) {
  return !!getConditionState(source, key)?.active;
}

export function conditionIntensity(source, key, fallback = 1) {
  const state = getConditionState(source, key);
  return Math.max(1, toNumber(state?.intensity, fallback));
}

function freezeBlocksMovement(source) {
  const state = getConditionState(source, "freeze");
  if (!state?.active) return false;
  const notes = normalizeText(state.notes);
  return /\b(corps|body|jambe|jambes|leg|legs|pied|pieds|deplacement|mouvement)\b/.test(notes);
}

export function getConditionDerivedPenalties(source) {
  // Paresthésie fait échouer le toucher ; le livre ne retire pas de Précision.
  void source;
  return {};
}

export function getConditionAutomationSummary(source) {
  const actorFlags =
    typeof source?.getFlag === "function" ? source.getFlag(SYSTEM_ID, "conditionTurns") ?? {} : {};
  const serpent = getActiveBreaths(source).serpent;
  const freeSerpent = serpent?.enabled && serpent.specials?.formeLibre;
  const movementBlocked =
    !!getSystem(source).combat?.sourceImmobilized || !!getSystem(source).combat?.sourceStunned ||
    (!freeSerpent && isConditionActive(source, "imprisoned")) ||
    isConditionActive(source, "paralyzed") ||
    freezeBlocksMovement(source);
  const rpBlocked = isConditionActive(source, "offBalance");
  const controlled = isConditionActive(source, "controlled");
  const fury = isConditionActive(source, "fury");
  const slowed = !freeSerpent && isConditionActive(source, "slowed");
  const slowedCanAct = !slowed || actorFlags?.slowedCanAct !== false;
  const sensoryFailures = [];

  if (isConditionActive(source, "blinded")) sensoryFailures.push("vue");
  if (isConditionActive(source, "deafened")) sensoryFailures.push("ouie");
  if (isConditionActive(source, "anosmia")) sensoryFailures.push("odorat");
  if (isConditionActive(source, "ageusia")) sensoryFailures.push("gout");
  if (isConditionActive(source, "paresthesia")) sensoryFailures.push("toucher");

  return {
    movementBlocked,
    rpBlocked,
    controlled,
    fury,
    slowed,
    slowedCanAct,
    sensoryFailures,
    freezeBlocksMovement: freezeBlocksMovement(source),
  };
}

// p.5: spending the last point can happen before the next turn-start hook.
export function needsRecovery(actor) {
  const endurance = actor.system?.resources?.e;
  return !["demon", "npcDemon", "companion"].includes(actor.type)
    && endurance?.max > 0 && endurance.value <= 0;
}

export function getConditionActionRestriction(actor, kind = "action") {
  if ((kind === "basicAttack" || kind === "technique") && needsRecovery(actor)) {
    return { blocked: true, reason: "À 0 E, utilisez le Souffle de récupération avant d’attaquer." };
  }
  if (actor.statuses?.has?.("unconscious")) return { blocked: true, reason: "Personnage inconscient." };
  const summary = getConditionAutomationSummary(actor);
  const actionKinds = new Set(["action", "basicAttack", "technique", "wait"]);
  const movementKinds = new Set(["movement", "sprint"]);
  if (getSystem(actor).combat?.sourceStunned) return { blocked: true, reason: "Assommé : attendez la fin de la durée de l'effet." };

  if (kind === "rp" && summary.rpBlocked) {
    return {
      blocked: true,
      reason: "Desequilibre : les points de reaction sont indisponibles jusqu'a la fin du tour.",
    };
  }

  // Tir en position stable (p.74) immobilises the shooter until the aimed shot is taken.
  if (movementKinds.has(kind) && typeof actor?.getFlag === "function" && actor.getFlag(SYSTEM_ID, "stableShot")?.attackBonus) {
    return { blocked: true, reason: "Tir en position stable : le personnage est immobilisé jusqu'à son tir." };
  }

  if (movementKinds.has(kind) && summary.movementBlocked) {
    return {
      blocked: true,
      reason: "Deplacement impossible avec l'etat actuel (emprisonne, paralyse ou membre gele bloquant).",
    };
  }

  if (actionKinds.has(kind) && summary.controlled) {
    return {
      blocked: true,
      reason: "Controle : le corps est sous contrainte externe.",
    };
  }

  if (kind === "technique" && summary.fury) {
    return {
      blocked: true,
      reason: "Fureur : seules les attaques de base contre une cible a portee sont autorisees.",
    };
  }

  if (actionKinds.has(kind) && summary.slowed && !summary.slowedCanAct) {
    return {
      blocked: true,
      reason: "Ralenti : cet acteur ne peut agir qu'un tour sur deux.",
    };
  }

  return { blocked: false, reason: "" };
}

export function conditionAutoFailDerived(source, derivedKey, label = "") {
  const key = normalizeDerivedStatKey(derivedKey);
  const text = normalizeText(`${label} ${key}`);
  const failures = [];

  if (isConditionActive(source, "blinded") && text.includes("vue")) {
    failures.push("Aveugle");
  }
  if (isConditionActive(source, "deafened") && (text.includes("ouie") || text.includes("auditif"))) {
    failures.push("Assourdi");
  }
  if (isConditionActive(source, "anosmia") && (text.includes("odorat") || text.includes("odeur"))) {
    failures.push("Anosmie");
  }
  if (isConditionActive(source, "ageusia") && text.includes("gout")) {
    failures.push("Ageusie");
  }
  if (isConditionActive(source, "paresthesia") && text.includes("toucher")) {
    failures.push("Paresthesie");
  }

  return failures;
}

export function buildConditionAutomationNotes(source) {
  const summary = getConditionAutomationSummary(source);
  const notes = [];
  if (summary.movementBlocked) notes.push("Deplacement bloque");
  if (summary.rpBlocked) notes.push("RP indisponibles");
  if (summary.controlled) notes.push("Actions controlees");
  if (summary.fury) notes.push("Attaque de base forcee");
  if (summary.slowed) notes.push(summary.slowedCanAct ? "Ralenti : peut agir ce tour" : "Ralenti : tour sans action");
  if (summary.sensoryFailures.length) notes.push(`Echecs sensoriels: ${summary.sensoryFailures.join(", ")}`);
  return notes;
}
