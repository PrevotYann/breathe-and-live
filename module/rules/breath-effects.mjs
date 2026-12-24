import {
  BREATH_SPECIAL_ALIASES,
  BREATH_KEYS,
  DEMON_RANK_LEVELS,
  SYSTEM_ID,
} from "../config/rule-data.mjs";
import { applyEffectsList } from "./effects-engine.mjs";
import {
  buildFormulaWithActorStats,
  normalizeBreathName,
} from "./technique-utils.mjs";
import { getEffectiveBaseStats } from "./poison-utils.mjs";

const FU = foundry.utils;
const METERS_PER_SQUARE = 1.5;

function appendFlatModifier(expr, mod) {
  const value = Number(mod) || 0;
  if (!value) return expr;
  return `${expr} ${value >= 0 ? "+" : "-"} ${Math.abs(value)}`;
}

function appendMatchingDice(expr, bonusDice = 0) {
  const extra = Math.max(0, Number(bonusDice) || 0);
  if (!extra) return expr;
  const match = String(expr || "").match(/(\d+)d(\d+)/i);
  if (!match) return expr;
  return `${expr} + ${extra}d${match[2]}`;
}

function normalizeSpecialKey(breathKey, specialKey) {
  const key = String(breathKey || "");
  const special = String(specialKey || "");
  return BREATH_SPECIAL_ALIASES?.[key]?.[special] || special;
}

function currentCombatId() {
  return String(game.combat?.id || "free");
}

function currentRoundNumber() {
  return Number(game.combat?.round ?? 0) || 0;
}

function currentDayIndex() {
  return Math.floor(Number(game.time?.worldTime ?? 0) / 86400);
}

function toNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function isActorAlone(attackerToken) {
  if (!attackerToken || !canvas?.tokens?.placeables) return false;
  const disposition = attackerToken.document?.disposition;
  return !canvas.tokens.placeables.some((token) => {
    if (!token?.actor || token.id === attackerToken.id || token.document?.hidden) return false;
    return token.document?.disposition === disposition;
  });
}

function getFlowerFocusState(actor) {
  const state = FU.duplicate(actor?.getFlag(SYSTEM_ID, "flowerFocus") || {});
  if (state.combatId !== currentCombatId()) {
    return { combatId: currentCombatId(), targetId: "", stack: 0 };
  }
  return {
    combatId: currentCombatId(),
    targetId: String(state.targetId || ""),
    stack: Math.max(0, toNumber(state.stack, 0)),
  };
}

function targetIdentity(actor) { return String(actor?.uuid || actor?.id || ""); }

function getDemonRankLevel(actor) {
  if (!actor) return 0;
  const rank = String(actor.system?.class?.rank || "");
  const mapped = toNumber(DEMON_RANK_LEVELS?.[rank], 0);
  return mapped || Math.max(1, toNumber(actor.system?.class?.level, 1));
}

async function promptYesNo({
  title,
  content,
  yesLabel = "Oui",
  noLabel = "Non",
  defaultYes = false,
}) {
  return new Promise((resolve) => {
    new Dialog(
      {
        title,
        content,
        buttons: {
          yes: { label: yesLabel, callback: () => resolve(true) },
          no: { label: noLabel, callback: () => resolve(false) },
        },
        default: defaultYes ? "yes" : "no",
        close: () => resolve(false),
      },
      { width: 420 }
    ).render(true);
  });
}

async function ensureSoundTempoState(attacker, targetActor) {
  if (!game.combat || !targetActor || !isDemonLike(targetActor)) return null;

  const combatId = currentCombatId();
  const round = currentRoundNumber();
  const store = FU.duplicate(attacker.getFlag(SYSTEM_ID, "soundTempo") || {});
  const key = targetIdentity(targetActor);
  let state = store[key];

  if (!state || state.combatId !== combatId) {
    const rankLevel = Math.max(1, getDemonRankLevel(targetActor));
    const intellect = Math.max(0, toNumber(getEffectiveBaseStats(attacker).intellect, 0));
    const countdownRoll = await new Roll(`${rankLevel}d4`).evaluate();
    const countdown = Math.max(0, toNumber(countdownRoll.total, 0) - intellect);
    state = {
      combatId,
      targetId: key,
      startedRound: 1,
      countdown,
      initialRoll: toNumber(countdownRoll.total, 0),
    };
    store[key] = state;
    await attacker.setFlag(SYSTEM_ID, "soundTempo", store);
  }

  return state;
}

export async function initializeCombatBreaths(combat) {
  for (const actor of new Set(Array.from(combat.combatants ?? [], c => c.actor).filter(Boolean))) {
    const breaths = getActiveBreaths(actor);
    const sunUser = actor.items?.some(i => i.type === "breath" && i.system?.key === "sun") || breaths.sun?.enabled;
    if (sunUser && Array.from(combat.combatants ?? []).some(c => ["Lune inferieure", "Lune superieure"].includes(c.actor?.system?.class?.rank))) {
      await actor.update({ "system.progression.markedUnlocked": true });
    }
    if (!breaths.sound?.enabled || !breaths.sound.specials?.scoreDeCombat) continue;
    for (const target of combat.combatants ?? []) {
      if (target.actor !== actor && isDemonLike(target.actor)) await ensureSoundTempoState(actor, target.actor);
    }
  }
}

async function maybeActivateFlameHeart(attacker) {
  const state = FU.duplicate(attacker.getFlag(SYSTEM_ID, "flameHeart") || {});
  const dayIndex = currentDayIndex();
  const combatId = currentCombatId();
  const round = currentRoundNumber();

  if (
    state.dayIndex === dayIndex &&
    state.activeCombatId === combatId &&
    state.activeRound === round
  ) {
    return { active: true, newlyActivated: false };
  }

  if (state.dayIndex === dayIndex) {
    return { active: false, newlyActivated: false };
  }

  if (!(game.user?.isGM || attacker?.isOwner)) {
    return { active: false, newlyActivated: false };
  }

  const confirmed = await promptYesNo({
    title: "Coeur flamboyant",
    content:
      "<p>Activer <strong>Coeur flamboyant</strong> pour ce round ? Toutes les attaques de ce round seront doublees. Utilisation 1 fois par jour.</p>",
    yesLabel: "Activer",
    noLabel: "Pas maintenant",
  });

  if (!confirmed) {
    return { active: false, newlyActivated: false };
  }

  await attacker.setFlag(SYSTEM_ID, "flameHeart", {
    dayIndex,
    activeCombatId: combatId,
    activeRound: round,
  });
  return { active: true, newlyActivated: true };
}

async function resolveOceanEnvironment(attacker) {
  const defaultLabel = game.combat ? "Sur terre" : "Terre";
  const aquatic = await new Promise((resolve) => {
    new Dialog(
      {
        title: "Jambes de la Mer",
        content:
          "<p>Le scene actuelle compte-t-elle comme aquatique pour cette technique ?</p>",
        buttons: {
          land: { label: defaultLabel, callback: () => resolve(false) },
          water: { label: "Dans l'eau", callback: () => resolve(true) },
        },
        default: "land",
        close: () => resolve(false),
      },
      { width: 420 }
    ).render(true);
  });

  void attacker;
  return aquatic;
}

/** Number of named forms per breath in the rulebook data (p.38-55). */
export const BREATH_FORM_COUNTS = { sun: 13, moon: 16, flame: 9, water: 10, wind: 9, thunder: 6, stone: 5, flower: 6, mist: 6, serpent: 5, sound: 6, insect: 4, love: 7, beast: 10, ocean: 7, west: 13, snow: 8 };

function techniqueBreathKey(item) {
  return item.system?.breathKey || normalizeBreathName(item.system?.breath);
}

/**
 * Rulebook p.35: "Compétences spéciales obtenues après avoir maîtrisé toutes les formes de
 * cette technique de souffle." A breath is practised only when its breath item is owned;
 * its special skill exists only once every form is known, or when the GM grants mastery
 * explicitly (NPC Hashira whose forms are not all embedded on the sheet).
 */
export function getBreathMastery(actor, key) {
  const total = Number(BREATH_FORM_COUNTS[key]) || 0;
  const breathItem = Array.from(actor?.items ?? []).find(i => i.type === "breath" && i.system?.key === key) || null;
  const forms = new Set(Array.from(actor?.items ?? [])
    .filter(i => i.type === "technique" && techniqueBreathKey(i) === key)
    .map(i => Number(i.system?.form))
    .filter(n => Number.isInteger(n) && n >= 1 && (!total || n <= total)));
  const granted = !!breathItem?.system?.masteryGranted;
  const allForms = total > 0 && forms.size >= total;
  return { key, owned: !!breathItem, item: breathItem, known: forms.size, total, granted, mastered: !!breathItem && (granted || allForms) };
}

export function getActiveBreaths(actor) {
  const result = {};
  for (const item of actor?.items ?? []) {
    if (item.type !== "breath") continue;
    const key = String(item.system?.key || "");
    if (!key || result[key]) continue;
    const mastery = getBreathMastery(actor, key);
    const definition = BREATH_KEYS.find(entry => entry.key === key);
    const specials = {};
    for (const specialKey of Object.keys(definition?.specials || {})) {
      specials[normalizeSpecialKey(key, specialKey)] = mastery.mastered;
    }
    result[key] = { enabled: true, mastered: mastery.mastered, known: mastery.known, total: mastery.total, specials };
  }
  return result;
}

function isDemonLike(actor) {
  return ["demon", "npcdemon"].includes(String(actor?.type || "").toLowerCase());
}

export function formEnduranceCost(item, breaths) {
  const base = Number(item.system?.costE);
  return Number.isFinite(base) && base > 0 ? base / (breaths.sun?.specials?.elu ? 2 : 1) : 0;
}

export async function applyPreHit(attacker, targetToken, item, ctx = {}) {
  const breaths = getActiveBreaths(attacker);
  const itemBreathKey = item.system?.breathKey || normalizeBreathName(item.system?.breath);
  const itemAutomation = FU.duplicate(item.system?.automation || {});
  const itemFlags = FU.duplicate(item.system?.flags || {});
  const notes = [];

  const baseCost = Number(item.system?.costE ?? 0) || 0;
  const cost = formEnduranceCost(item, breaths);
  let damageExpr = buildFormulaWithActorStats(item.system?.damage || "1d8", attacker, ctx);
  let damageMultiplier = 1;
  const breathFormBonus =
    Number(FU.getProperty(attacker, "system.progression.bonuses.breathFormBonus") ?? 0) || 0;

  const attackerFlatDamage =
    Number(FU.getProperty(attacker, "system.combat.damageFlat") ?? 0) || 0;
  damageExpr = appendFlatModifier(damageExpr, attackerFlatDamage);

  if (itemBreathKey && breathFormBonus > 0) {
    damageExpr = appendMatchingDice(damageExpr, breathFormBonus);
    notes.push(`Progression : +${breathFormBonus} de degats aux formes de souffle`);
  }

  const ui = {
    canDash: false,
    canMist: false,
    canQuickShot: false,
    canDislocate: false,
  };
  const rollEdge = { damage: 0, attack: 0 };

  if (itemAutomation.area === "allInRange" || itemFlags.aoe) {
    notes.push("Technique de zone : toutes les cibles valides a portee");
  }
  if (itemAutomation.area === "cone") {
    notes.push("Technique en cone : utilisez de preference plusieurs cibles selectionnees");
  }
  if (itemAutomation.lineOnly) {
    notes.push("Trajectoire en ligne droite requise");
  }
  if (itemAutomation.unlimitedRange) {
    ctx.overrideRange = 9999;
    notes.push("Portee illimitee");
  }
  if (itemAutomation.cannotBeDodged) {
    notes.push("La cible ne peut pas esquiver cette technique");
  }
  if (itemAutomation.cannotBeReactedTo) {
    notes.push("La cible ne peut pas reagir a cette technique");
  }

  if (cost < baseCost) notes.push("Soleil - Élu : coût divisé par 2");

  if (itemBreathKey === "thunder" && breaths.thunder?.enabled && breaths.thunder.specials?.vitesseLumiere) {
    ui.canDash = true;
    notes.push("Foudre - Vitesse de la lumiere : Dash 6m");
  }

  if (itemBreathKey === "mist" && breaths.mist?.enabled && breaths.mist.specials?.nuagesTrainants) {
    ui.canMist = true;
    notes.push("Brume - Nuages trainants : zone 3m");
  }

  if (itemBreathKey === "snow" && breaths.snow?.enabled && breaths.snow.specials?.dentsDeKatana) {
    notes.push("Neige - Dents de Katana : malus de CA a l'impact");
  }

  if (breaths.flower?.enabled && breaths.flower.specials?.concentrationFlorissante) {
    const focus = getFlowerFocusState(attacker);
    const isFocusedTarget = focus.targetId && focus.targetId === targetIdentity(targetToken?.actor);
    const flowerBonus = isFocusedTarget ? focus.stack * 2 : 0;
    if (flowerBonus > 0) {
      damageExpr = appendFlatModifier(damageExpr, flowerBonus);
      notes.push(`Fleur - Concentration florissante : +${flowerBonus} degats sur la cible suivie`);
    } else {
      notes.push("Fleur - Concentration florissante : la prochaine touche sur cette cible lancera le cumul");
    }
  }

  if (breaths.flame?.enabled && breaths.flame.specials?.coeurFlamboyant) {
    const flameHeart = await maybeActivateFlameHeart(attacker);
    if (flameHeart.active) {
      damageMultiplier *= 2;
      notes.push(
        flameHeart.newlyActivated
          ? "Flamme - Coeur flamboyant active : degats doubles ce round"
          : "Flamme - Coeur flamboyant deja active : degats doubles"
      );
    } else {
      notes.push("Flamme - Coeur flamboyant disponible (1/jour) mais non active");
    }
  }

  if (itemBreathKey === "wind" && breaths.wind?.enabled && breaths.wind.specials?.ventsDeGuerre) {
    notes.push("Vent - Vents de guerre : +1d2 RP si demon acheve");
  }

  if (itemBreathKey === "stone" && breaths.stone?.enabled && breaths.stone.specials?.machoireHache) {
    notes.push("Pierre - Machoire et hache active");
  }

  if (itemBreathKey === "serpent" && breaths.serpent?.enabled && breaths.serpent.specials?.formeLibre) {
    const ignored = [];
    if (FU.getProperty(attacker, "system.conditions.slowed.active")) ignored.push("ralentissement");
    if (FU.getProperty(attacker, "system.conditions.imprisoned.active")) ignored.push("entrave");
    if (ignored.length) {
      notes.push(`Serpent - Forme libre : ignore ${ignored.join(" et ")} pour cette technique`);
    } else {
      notes.push("Serpent - Forme libre : ignore terrains difficiles et entraves");
    }
  }

  if (breaths.sound?.enabled && breaths.sound.specials?.scoreDeCombat) {
    const state = await ensureSoundTempoState(attacker, targetToken?.actor);
    if (state) {
      const elapsedRounds = Math.max(0, currentRoundNumber() - toNumber(state.startedRound, currentRoundNumber()));
      if (elapsedRounds < toNumber(state.countdown, 0)) {
        rollEdge.damage -= 1;
        rollEdge.attack -= 1;
        notes.push(
          `Son - Score de combat : desavantage aux degats (${Math.max(0, state.countdown - elapsedRounds)} round(s) restant(s))`
        );
      } else {
        rollEdge.damage += 1;
        rollEdge.attack += 1;
        notes.push("Son - Score de combat : avantage aux degats");
      }
    } else {
      notes.push("Son - Score de combat : effet neutre hors combat ou contre cible non demoniaque");
    }
  }

  if (breaths.insect?.enabled && breaths.insect.specials?.ecraserSousLePied) {
    if (FU.getProperty(targetToken, "actor.system.conditions.poisoned.active")) {
      rollEdge.damage += 1;
      rollEdge.attack += 1;
      notes.push("Insecte - Ecraser sous le pied : avantage aux degats contre cible empoisonnee");
    } else {
      notes.push("Insecte - Ecraser sous le pied : en attente d'une cible empoisonnee");
    }
  }

  if (
    itemBreathKey === "love" &&
    breaths.love?.enabled &&
    breaths.love.specials?.balancementsAmoureux
  ) {
    notes.push("Amour - Balancements amoureux : allies exclus de la zone");
  }

  if (
    itemBreathKey === "beast" &&
    breaths.beast?.enabled &&
    breaths.beast.specials?.dislocation
  ) {
    ui.canDislocate = isDemonLike(targetToken?.actor);
    notes.push("Bete - Dislocation : possibilite de forcer l'impact sur un demon");
  }

  if (attacker.system?.combat?.oceanNpcVariant && (ctx.basicAttack || itemBreathKey)) {
    const inWater = await resolveOceanEnvironment(attacker);
    const ranged = ctx.weapon ? Number(ctx.weapon.system?.range || 1.5) > 1.5 : !!(itemAutomation.ranged || item.system?.ranged);
    damageMultiplier *= inWater ? 1.5 : ranged ? 0.5 : 1;
    notes.push(`Maîtrise des mers (PNJ p.119) : dégâts ×${inWater ? 1.5 : ranged ? 0.5 : 1}.`);
  } else if (itemBreathKey === "ocean" && breaths.ocean?.enabled && breaths.ocean.specials?.jambesDeLaMer) {
    const inWater = await resolveOceanEnvironment(attacker);
    damageMultiplier *= inWater ? 1.5 : 0.5;
    notes.push(
      inWater
        ? "Ocean - Jambes de la Mer : scene aquatique, degats x1.5"
        : "Ocean - Jambes de la Mer : scene terrestre, degats x0.5"
    );
  }

  if (itemBreathKey && breaths.west?.enabled && breaths.west.specials?.sixCoups) {
    ui.canQuickShot = attacker.items?.some((owned) => owned.type === "firearm");
    notes.push(
      ui.canQuickShot
        ? "Ouest - Six-coups : tir gratuit disponible apres la forme"
        : "Ouest - Six-coups : aucun pistolet equipe pour le tir gratuit"
    );
  }

  if (
    !!itemBreathKey &&
    breaths.moon?.enabled &&
    breaths.moon.specials?.bonusSolo &&
    isDemonLike(targetToken?.actor) &&
    isActorAlone(ctx.attackerToken)
  ) {
    damageExpr = appendMatchingDice(damageExpr, 1);
    notes.push("Lune - Bonus solitaire : +1 dé du même type contre démon en solitaire");
  } else if (
    !!itemBreathKey &&
    breaths.moon?.enabled &&
    breaths.moon.specials?.bonusSolo &&
    isDemonLike(targetToken?.actor)
  ) {
    notes.push("Lune - Bonus solitaire inactif : allies detectes sur la scene");
  }

  const bladeAttack = itemBreathKey || item.type === "subclassTechnique" || ctx.weapon?.system?.isNichirin;
  if (bladeAttack && attacker.system?.states?.lameRouge && isDemonLike(targetToken?.actor)) {
    damageMultiplier *= 2;
    notes.push("Lame Rouge : degats x2 contre demon");
  }

  if (attacker.system?.states?.marque) {
    notes.push("Forme Marquee : degats avec avantage");
    if (itemBreathKey && breaths.sun?.enabled && breaths.sun?.specials?.elu) {
      damageMultiplier *= 3;
      notes.push("Soleil - Elu : degats x3 en Marque");
    }
  }

  if (damageMultiplier !== 1) {
    damageExpr = `(${damageExpr}) * ${damageMultiplier}`;
  }

  return { cost, dmgExpr: damageExpr, ui, notes, rollEdge };
}

export async function applyOnHit(
  attacker,
  targetToken,
  item,
  ctx = {},
  { tookDamage = false, wasKilled = false } = {}
) {
  if (!tookDamage) return;

  const itemBreathKey = item.system?.breathKey || normalizeBreathName(item.system?.breath);
  const breaths = getActiveBreaths(attacker);
  const sunUser = attacker.items?.some(i => i.type === "breath" && i.system?.key === "sun") || breaths.sun?.enabled;
  if (wasKilled && ["Disciple de Lune inferieure", "Lune inferieure", "Disciple de Lune superieure", "Lune superieure"].includes(targetToken?.actor?.system?.class?.rank) && isActorAlone(ctx.attackerToken || attacker.getActiveTokens?.()[0])) {
    const key = `${game.combat?.id || "free"}:${targetToken.id}`, awarded = attacker.getFlag(SYSTEM_ID, "soloMoonVictories") || [];
    if (!awarded.includes(key)) {
      await attacker.update({ "system.progression.skillSlots.value": Number(attacker.system.progression?.skillSlots?.value || 0) + 1,
        "system.progression.skillSlots.max": Number(attacker.system.progression?.skillSlots?.max || 0) + 1 });
      await attacker.setFlag(SYSTEM_ID, "soloMoonVictories", [...awarded, key]);
      await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor: attacker }), content: `<em>Victoire solo contre un démon lunaire : ${attacker.name} gagne un slot de compétence (p.77).</em>` });
    }
  }
  if (wasKilled && sunUser && ["Lune inferieure", "Lune superieure"].includes(targetToken?.actor?.system?.class?.rank) && isActorAlone(ctx.attackerToken || attacker.getActiveTokens?.()[0])) {
    await attacker.update({ "system.progression.transparentWorldUnlocked": true, "system.progression.redBladeUnlocked": true });
  }

  if (
    breaths.snow?.enabled &&
    breaths.snow?.specials?.dentsDeKatana
  ) {
    const caLossRoll = await new Roll("1d4").evaluate();
    const loss = Math.max(1, Number(caLossRoll.total) || 1);
    await applyEffectsList({
      source: attacker,
      target: targetToken,
      origin: item.uuid,
      effects: [
        {
          target: "target",
          path: "system.resources.ca",
          mode: "add",
          value: -loss,
          duration: "roundEnd",
          label: `Neige - CA -${loss} (fin de round)`,
        },
      ],
    });
  }

  if (
    wasKilled &&
    ctx.decapitated &&
    breaths.wind?.enabled &&
    breaths.wind?.specials?.ventsDeGuerre &&
    isDemonLike(targetToken?.actor)
  ) {
    const rpPath = "system.resources.rp.value";
    const rpMaxPath = "system.resources.rp.max";
    const curRp = Number(FU.getProperty(attacker, rpPath) ?? 0) || 0;
    const rpMax = Number(FU.getProperty(attacker, rpMaxPath) ?? curRp) || curRp;

    const gainRoll = await new Roll("1d2").evaluate();
    const gain = Math.max(1, Number(gainRoll.total) || 1);
    const nextRp = Math.min(rpMax, curRp + gain);
    await attacker.update({ [rpPath]: nextRp });

    await ChatMessage.create({
      speaker: ChatMessage.getSpeaker({ actor: attacker }),
      content: `<em>Vents de guerre : ${attacker.name} recupere ${gain} RP (${curRp} -> ${nextRp}).</em>`,
    });
  }

  if (
    breaths.flower?.enabled &&
    breaths.flower?.specials?.concentrationFlorissante
  ) {
    const current = getFlowerFocusState(attacker);
    const targetId = targetIdentity(targetToken?.actor);
    const next =
      current.targetId === targetId
        ? { combatId: currentCombatId(), targetId, stack: current.stack + 1 }
        : { combatId: currentCombatId(), targetId, stack: 1 };
    await attacker.setFlag(SYSTEM_ID, "flowerFocus", next);
  }

  void ctx;
}

export const BreathFX = { applyPreHit, applyOnHit };
