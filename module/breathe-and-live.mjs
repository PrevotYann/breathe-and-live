import { registerPersistentCardHooks } from "./chat/persistent-cards.mjs";
import { registerSystemDataModels } from "./data/system-models.mjs";
import { isAutomationAuthority, isCombatTurnStart, registerCombatAutomation } from "./rules/automation-authority.mjs";
import {
  ADVANCED_STATES,
  BREATH_KEYS,
  CONDITION_DEFINITIONS,
  CUSTOM_BREATH_COST_TABLES,
  DEMON_BLOODLINE_VARIANTS,
  DEMON_BODY_OPTIONS,
  DEMON_DANGER_OPTIONS,
  DEMONIST_RANK_PROGRESSION,
  DEMON_MOVEMENT_OPTIONS,
  DEMON_RANK_PACKAGES,
  DEMON_RANK_LEVELS,
  DEMON_SHARED_ACTIONS,
  DEMONIST_RANKS,
  DEMON_RANKS,
  HUMAN_RANK_LEVELS,
  LIMB_DEFINITIONS,
  NPC_RANKS,
  SLAYER_RANK_PROGRESSION,
  SLAYER_RANKS,
  SYSTEM_ID,
} from "./config/rule-data.mjs";
import { updateCombatBar } from "./sheets/combat-bar.mjs";
import { BLSlayerSheet } from "./sheets/actor-slayer-sheet.mjs";
import { BLTechniqueSheet } from "./item/sheets/technique-sheet.mjs";
import { BLWeaponSheet } from "./item/sheets/weapon-sheet.mjs";
import { BLVehicleSheet } from "./item/sheets/vehicle-sheet.mjs";
import { BLBaseItemSheet } from "./item/sheets/base-item-sheet.mjs";
import { BLBreathSheet } from "./sheets/item-breath-sheet.mjs";
import { useTechnique } from "./chat/use-technique.mjs";
import {
  buildCustomBreathTechniqueData,
  calculateCustomBreathCost,
  openCustomBreathBuilder,
} from "./rules/custom-breath-builder.mjs";
import { registerMigrationSetting, runSystemMigrations } from "./migrations.mjs";
import { prepareSubclassPassives } from "./rules/subclass-passives.mjs";
import { startRegeneration } from "./rules/regeneration.mjs";
import { registerMistHooks, mistContainsToken, toggleMistCover } from "./rules/mist-trail.mjs";
import { traitDerivedBonus, perceptionContext, drivingBonus } from "./rules/character-capabilities.mjs";
import { registerEffectHooks, applyTemporaryModifiers } from "./rules/effects-engine.mjs";
import { normalizeTechniqueItemData, validateTechniqueOwnership, actorHasBreath } from "./rules/technique-utils.mjs";
import {
  ensurePoisonStateDefaults,
  getEffectiveBaseStats,
  resolvePoisonRuntime,
} from "./rules/poison-utils.mjs";
import {
  buildConditionAutomationNotes,
  conditionAutoFailDerived,
  getConditionAutomationSummary,
  getConditionDerivedPenalties,
} from "./rules/condition-utils.mjs";
import {
  clearActivePoisonCoating,
  coatWeaponWithPoison,
  getActivePoisonCoating,
  registerActionHooks,
  rollBasicAttack,
  runAssistanceRequest,
  runCounterAttackReaction,
  runCraftingCheck,
  runDrawReaction,
  runKakushiSupplyRequest,
  runRecoveryBreath,
  runReloadWeapon,
  runRestRefresh,
  runSprint,
  runTransportDriveCheck,
  runWait,
  setConditionState,
  setLimbState,
  useMedicalItem,
} from "./rules/action-engine.mjs";
import {
  calculateArmorClass,
  calculateDemonActionCount,
  calculateDemonBdpMax,
  calculateDemonHpMax,
  calculateDemonistBdpMax,
  calculateDemonisationMax,
  calculateDemonReactionMax,
  calculateHealableMax,
  calculateHumanActionCount,
  calculateHumanEnduranceMax,
  calculateHumanReactionMax,
  clamp,
  normalizeBaseStatKey,
  normalizeDerivedStatKey,
  normalizeDerivedStats,
  toNumber,
} from "./rules/actor-derived-formulas.mjs";

const BL_NS = SYSTEM_ID;
const FU = foundry.utils;

export const BL_DERIVED_GROUPS = {
  force: ["athletisme", "puissanceBrute"],
  finesse: ["dexterite", "equilibre", "precision"],
  courage: ["mithridatisme", "endurance", "tolerance"],
  vitesse: ["reflexes", "agilite", "rapidite", "ruse"],
  social: ["tromperie", "performance", "intimidation", "perception", "intuition"],
  intellect: ["medecine", "nature", "sciences", "enquete", "survie"],
};

export const BL_DERIVED_LABELS = {
  athletisme: "Athlétisme",
  puissanceBrute: "Puissance Brute",
  dexterite: "Dextérité",
  equilibre: "Équilibre",
  precision: "Précision",
  mithridatisme: "Mithridatisme",
  endurance: "Endurance",
  tolerance: "Tolérance",
  reflexes: "Réflexes",
  agilite: "Agilité",
  rapidite: "Rapidité",
  ruse: "Ruse",
  tromperie: "Tromperie",
  performance: "Performance",
  intimidation: "Intimidation",
  perception: "Perception",
  intuition: "Intuition",
  medecine: "Médecine",
  nature: "Nature",
  sciences: "Sciences",
  enquete: "Enquête",
  survie: "Survie",
};

CONFIG.breatheAndLive ??= {};
CONFIG.breatheAndLive.DERIVED_GROUPS = BL_DERIVED_GROUPS;
CONFIG.breatheAndLive.DERIVED_LABELS = BL_DERIVED_LABELS;
CONFIG.breatheAndLive.CONDITIONS = CONDITION_DEFINITIONS;
CONFIG.breatheAndLive.LIMBS = LIMB_DEFINITIONS;
CONFIG.breatheAndLive.BREATH_KEYS = BREATH_KEYS;
CONFIG.breatheAndLive.ADVANCED_STATES = ADVANCED_STATES;
CONFIG.breatheAndLive.CUSTOM_BREATH_COST_TABLES = CUSTOM_BREATH_COST_TABLES;
CONFIG.breatheAndLive.DEMON_BODY_OPTIONS = DEMON_BODY_OPTIONS;
CONFIG.breatheAndLive.DEMON_MOVEMENT_OPTIONS = DEMON_MOVEMENT_OPTIONS;
CONFIG.breatheAndLive.DEMON_DANGER_OPTIONS = DEMON_DANGER_OPTIONS;
CONFIG.breatheAndLive.DEMON_RANK_PACKAGES = DEMON_RANK_PACKAGES;
CONFIG.breatheAndLive.DEMON_RANK_LEVELS = DEMON_RANK_LEVELS;
CONFIG.breatheAndLive.DEMON_BLOODLINE_VARIANTS = DEMON_BLOODLINE_VARIANTS;
CONFIG.breatheAndLive.DEMON_SHARED_ACTIONS = DEMON_SHARED_ACTIONS;
CONFIG.breatheAndLive.RANKS = {
  slayer: SLAYER_RANKS,
  demonist: DEMONIST_RANKS,
  demon: DEMON_RANKS,
  npc: NPC_RANKS,
};
CONFIG.breatheAndLive.HUMAN_RANK_LEVELS = HUMAN_RANK_LEVELS;
CONFIG.breatheAndLive.SLAYER_RANK_PROGRESSION = SLAYER_RANK_PROGRESSION;
CONFIG.breatheAndLive.DEMONIST_RANK_PROGRESSION = DEMONIST_RANK_PROGRESSION;

function normalizeIndexName(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function getIndexEntries(index) {
  if (!index) return [];
  if (typeof index.values === "function") return Array.from(index.values());
  if (Array.isArray(index)) return index;
  return [];
}

function getIndexEntryId(entry) {
  return entry?._id ?? entry?.id ?? null;
}

function deleteIndexEntry(index, id) {
  if (!index) return;
  if (typeof index.delete === "function") {
    index.delete(id);
    return;
  }
  if (Array.isArray(index)) {
    const idx = index.findIndex((entry) => getIndexEntryId(entry) === id);
    if (idx >= 0) index.splice(idx, 1);
  }
}

async function sanitizeCompendiumIndex(pack) {
  if (!pack || pack.metadata?.packageType !== "system" || pack.metadata?.packageName !== SYSTEM_ID) return;

  const index = await pack.getIndex();
  const entries = getIndexEntries(index);
  if (!entries.length) return;

  const keepByName = new Map();
  const removeIds = new Set();

  for (const entry of entries) {
    const id = getIndexEntryId(entry);
    const key = `${String(entry?.type || pack.documentName || "")}::${normalizeIndexName(entry?.name)}`;
    const score = (id ? 100 : 0) + (entry?.img ? 10 : 0) + (entry?.folder ? 1 : 0);
    const current = keepByName.get(key);

    if (!id) {
      removeIds.add(id);
      continue;
    }

    if (!current || score > current.score) {
      if (current?.id && current.id !== id) removeIds.add(current.id);
      keepByName.set(key, { id, score });
      continue;
    }

    removeIds.add(id);
  }

  for (const id of removeIds) {
    deleteIndexEntry(pack.index, id);
    deleteIndexEntry(index, id);
  }

  if (removeIds.size) {
    console.warn(
      `Breathe & Live | Removed ${removeIds.size} stale duplicate compendium index entr${removeIds.size > 1 ? "ies" : "y"} from ${pack.collection}.`
    );
    for (const app of Object.values(pack.apps || {})) {
      app.render?.(false);
    }
  }
}

async function sanitizeSystemCompendiumIndices() {
  const packs = Array.from(game.packs || []).filter(
    (pack) => pack.metadata?.packageType === "system" && pack.metadata?.packageName === SYSTEM_ID
  );
  for (const pack of packs) {
    try {
      await sanitizeCompendiumIndex(pack);
    } catch (error) {
      console.warn(`Breathe & Live | Failed to sanitize compendium index for ${pack.collection}.`, error);
    }
  }
}

function buildStatusEffects() {
  const existing = Array.isArray(CONFIG.statusEffects) ? CONFIG.statusEffects : [];
  const mapped = CONDITION_DEFINITIONS.map((definition) => ({
    id: `bl-${definition.key}`,
    name: definition.label,
    img: "icons/svg/aura.svg",
  }));

  const byId = new Map(existing.map((entry) => [entry.id, entry]));
  for (const entry of mapped) {
    if (!byId.has(entry.id)) byId.set(entry.id, entry);
  }
  CONFIG.statusEffects = Array.from(byId.values());
}

function ensureConditionData(sys) {
  sys.conditions ??= {};
  for (const definition of CONDITION_DEFINITIONS) {
    const baseState = {
      active: false,
      intensity: definition.trackIntensity ? 1 : 0,
      duration: 0,
      notes: "",
    };
    sys.conditions[definition.key] ??= baseState;
    if (definition.key === "poisoned") {
      sys.conditions[definition.key] = ensurePoisonStateDefaults({
        ...baseState,
        ...sys.conditions[definition.key],
      });
    }
  }
}

function ensureLimbData(sys) {
  sys.combat ??= {};
  sys.combat.injuries ??= {};
  sys.combat.injuries.limbs ??= {};
  sys.combat.injuries.targetedDamage ??= {};
  for (const limb of LIMB_DEFINITIONS) {
    sys.combat.injuries.limbs[limb.key] ??= {
      injured: false,
      severed: false,
      broken: false,
      notes: "",
    };
    sys.combat.injuries.targetedDamage[limb.key] = Math.max(
      0,
      toNumber(sys.combat.injuries.targetedDamage[limb.key], 0)
    );
  }
}

function isLimbDisabled(state = {}) {
  return !!state.severed || !!state.broken;
}

function applyLimbMovementEffects(sys, baseMovement) {
  const limbStates = sys.combat?.injuries?.limbs || {};
  let movement = Math.max(0, toNumber(baseMovement, 0));
  const notes = [];
  let noFlight = false;
  let movementPenaltyRatio = 0;

  const disabledLeg = ["leftLeg", "rightLeg"].some((key) => isLimbDisabled(limbStates[key]));
  if (disabledLeg) {
    movement *= 0.5;
    notes.push("jambe touchee: deplacement /2");
  }

  for (const definition of LIMB_DEFINITIONS) {
    const state = limbStates[definition.key] || {};
    if (!isLimbDisabled(state)) continue;
    if (definition.noFlight) {
      noFlight = true;
      notes.push(`${definition.label}: vol impossible`);
    }
    if (definition.movementFlatPenalty) {
      movement -= toNumber(definition.movementFlatPenalty, 0);
      notes.push(`${definition.label}: -${definition.movementFlatPenalty} m`);
    }
    if (definition.movementPenaltyRatio) {
      movementPenaltyRatio += toNumber(definition.movementPenaltyRatio, 0);
      notes.push(`${definition.label}: -${Math.round(definition.movementPenaltyRatio * 100)}%`);
    }
  }

  sys.combat.injuries.limbEffectSummary = notes;
  sys.combat.injuries.noFlight = noFlight;
  movement *= Math.max(0, 1 - movementPenaltyRatio);
  return Number(Math.max(0, movement).toFixed(1));
}

function defaultClassForType(type) {
  const normalized = String(type || "slayer");
  if (normalized === "demonist") {
    return { type: "Demoniste", rank: DEMONIST_RANKS[0] || "Initie" };
  }
  if (["demon", "npcDemon"].includes(normalized)) {
    return { type: "Demon", rank: DEMON_RANKS[0] || "Demon faible" };
  }
  if (normalized === "companion") {
    return { type: "Compagnon", rank: "Soutien" };
  }
  if (["npc", "npcHuman"].includes(normalized)) {
    return { type: "PNJ", rank: NPC_RANKS[0] || "Civil" };
  }
  return { type: "Pourfendeur", rank: SLAYER_RANKS[0] || "Mizunoto" };
}

function calculateRemaining(sys) {
  sys.stats ??= {};
  sys.stats.base ??= {};
  sys.stats.derived ??= {};
  sys.stats.derived = normalizeDerivedStats(sys.stats.derived);
  sys.stats.remaining ??= {};

  for (const [key, entries] of Object.entries(BL_DERIVED_GROUPS)) {
    const baseValue = toNumber(sys.stats.base[key], 0);
    const spent = entries.reduce(
      (sum, derivedKey) => sum + toNumber(sys.stats.derived[derivedKey], 0),
      0
    );
    sys.stats.remaining[key] = Math.max(0, baseValue - spent);
  }
}

function getEquippedArmorBonus(actor) {
  return (actor.items?.contents ?? []).reduce((total, item) => {
    if (!["outfit", "clothing"].includes(item.type)) return total;
    if (!item.system?.equipped) return total;
    return total + toNumber(item.system?.armorBonus, 0);
  }, 0);
}

Hooks.once("init", async () => {
  console.log("Breathe & Live | init");
  registerSystemDataModels();
  // Register before Foundry constructs world collections (before the setup hook).
  CONFIG.Actor.documentClass = BLActor;

  buildStatusEffects();

  await foundry.applications.handlebars.loadTemplates([
    "systems/breathe-and-live/templates/actor/actor-slayer.hbs",
    "systems/breathe-and-live/templates/actor/actor-demonist.hbs",
    "systems/breathe-and-live/templates/actor/actor-demon.hbs",
    "systems/breathe-and-live/templates/actor/actor-npc.hbs",
    // Shared actor sheet sections, registered as partials under their path.
    ...["header", "stats", "resources", "weapons", "technique-sheet", "technique-list", "status", "health",
      "inventory", "dossier", "progression", "creation", "combat-rules", "natural-attacks", "demon-body",
      "benchmark", "demon-actions"].map((part) => `systems/breathe-and-live/templates/actor/parts/${part}.hbs`),
    "systems/breathe-and-live/templates/item/item-technique.hbs",
    "systems/breathe-and-live/templates/item/item-weapon.hbs",
    "systems/breathe-and-live/templates/item/item-vehicle.hbs",
    "systems/breathe-and-live/templates/item/item-generic.hbs",
    "systems/breathe-and-live/templates/item/item-breath.hbs",
  ]);

  Handlebars.registerHelper("eq", (a, b) => a === b);
  Handlebars.registerHelper("join", (arr, sep) =>
    Array.isArray(arr) ? arr.join(sep ?? ", ") : arr
  );
  Handlebars.registerHelper("contains", (arr, value) =>
    Array.isArray(arr) ? arr.includes(value) : false
  );

  game.settings.register(SYSTEM_ID, "enableSupplement1934", {
    name: "Activer le supplement 1934",
    hint: "Expose les options et packs lies au supplement 1934.",
    scope: "world",
    config: true,
    type: Boolean,
    default: false,
    onChange: () => {
      for (const app of Object.values(ui.windows || {})) {
        app.render?.(false);
      }
    },
  });
  registerMigrationSetting();

  // Turn changes don't necessarily update either actor. Preserve unsaved sheet fields.
  for (const event of ["updateCombat", "deleteCombat", "createCombatant", "deleteCombatant"]) {
    Hooks.on(event, () => {
      for (const app of Object.values(ui.windows ?? {})) {
        if (app instanceof BLSlayerSheet) updateCombatBar(app.actor, app.element?.[0]);
      }
    });
  }

  foundry.applications.apps.DocumentSheetConfig.registerSheet(Actor, SYSTEM_ID, BLSlayerSheet, {
    types: ["slayer", "demonist", "demon", "npc", "npcHuman", "npcDemon", "companion"],
    makeDefault: true,
    label: "Breathe & Live Actor",
  });

  foundry.applications.apps.DocumentSheetConfig.registerSheet(Item, SYSTEM_ID, BLTechniqueSheet, {
    types: ["technique", "subclassTechnique", "bda", "demonAbility"],
    makeDefault: true,
    label: "Technique",
  });
  foundry.applications.apps.DocumentSheetConfig.registerSheet(Item, SYSTEM_ID, BLWeaponSheet, {
    types: ["weapon", "firearm", "projectile", "explosive"],
    makeDefault: true,
    label: "Arme",
  });
  foundry.applications.apps.DocumentSheetConfig.registerSheet(Item, SYSTEM_ID, BLVehicleSheet, {
    types: ["vehicle", "transport"],
    makeDefault: true,
    label: "Transport",
  });
  foundry.applications.apps.DocumentSheetConfig.registerSheet(Item, SYSTEM_ID, BLBaseItemSheet, {
    types: [
      "gear",
      "utility",
      "medical",
      "poison",
      "food",
      "consumable",
      "craftingComponent",
      "craftingRecipe",
      "outfit",
      "clothing",
      "sense",
      "feature",
      "ammunition",
      "modification",
    ],
    makeDefault: true,
    label: "Objet",
  });
  foundry.applications.apps.DocumentSheetConfig.registerSheet(Item, SYSTEM_ID, BLBreathSheet, {
    types: ["breath"],
    makeDefault: true,
    label: "Souffle",
  });

  registerEffectHooks();
  registerActionHooks();
});

class BLActor extends Actor {
  prepareDerivedData() {
    super.prepareDerivedData();

    const sys = this.system ?? {};
    sys.resources ??= {};
    sys.class ??= { type: "", rank: "", level: 1 };
    sys.stats ??= {};
    sys.stats.base ??= {};
    sys.stats.derived ??= {};
    sys.profile ??= {};
    sys.progression ??= {};
    sys.progression.studySlots ??= { value: 0, max: 0 };
    sys.progression.skillSlots ??= { value: 0, max: 0 };
    sys.progression.bonuses ??= {};
    sys.support ??= {};
    sys.support.recentDemonFleshRank ||= "";
    sys.support.demonistMedicineActiveCombatId ||= "";
    sys.demonology ??= {};
    sys.states ??= {};
    sys.creation ??= {};
    sys.creation.statMethod ||= "manual";
    sys.creation.statRolls ||= "";
    sys.creation.statArrayApplied = !!sys.creation.statArrayApplied;
    sys.creation.trainerPoints ??= { axis1: 0, axis2: 0, axis3: 0 };
    sys.creation.partnerPoints ??= { axis1: 0, axis2: 0, axis3: 0 };
    sys.creation.kasugaiPoints ??= { axis1: 0, axis2: 0, axis3: 0 };
    for (const group of [sys.creation.trainerPoints, sys.creation.partnerPoints, sys.creation.kasugaiPoints]) {
      group.axis1 = clamp(toNumber(group.axis1, 0), 0, 2);
      group.axis2 = clamp(toNumber(group.axis2, 0), 0, 2);
      group.axis3 = clamp(toNumber(group.axis3, 0), 0, 2);
    }
    sys.creation.sensePoints = Math.max(0, toNumber(sys.creation.sensePoints, 0));
    sys.creation.superhumanPoints = Math.max(0, toNumber(sys.creation.superhumanPoints, 0));
    sys.creation.breathFormPoints = Math.max(0, toNumber(sys.creation.breathFormPoints, 0));
    sys.supplement1934 ??= {};
    sys.combat ??= {};
    sys.combat.basicAttack ??= {};
    sys.combat.activePoison ??= {};
    sys.combat.actionEconomy ??= {};
    sys.combat.reactions ??= {};
    sys.combat.injuries ??= {};
    sys.resources.hp ??= { value: 20, max: 20, base: 20, healableMax: 20 };
    sys.resources.hp.temporary = Math.max(0, toNumber(sys.resources.hp.temporary, 0));
    sys.resources.e ??= { value: 0, max: 0 };
    sys.resources.e.temporary = Math.max(0, toNumber(sys.resources.e.temporary, 0));
    sys.resources.rp ??= { value: 0, max: 0 };
    sys.resources.bdp ??= { value: 0, max: 0 };
    sys.combat.injuries.nearDeathWounds = Math.max(
      0,
      toNumber(sys.combat.injuries.nearDeathWounds, 0)
    );
    sys.combat.injuries.targetedDamage ??= {};

    const defaults = defaultClassForType(this.type);
    sys.class.type ||= defaults.type;
    sys.class.rank ||= defaults.rank;
    const mappedHumanLevel = HUMAN_RANK_LEVELS[sys.class.rank];
    const mappedDemonLevel = DEMON_RANK_LEVELS[sys.class.rank];
    sys.class.level = Math.max(
      1,
      toNumber(
        ["slayer", "demonist"].includes(this.type) && mappedHumanLevel
          ? mappedHumanLevel
          : ["demon", "npcDemon"].includes(this.type) && mappedDemonLevel
            ? mappedDemonLevel
          : sys.class.level,
        1
      )
    );

    sys.progression.bonuses.endurance = toNumber(sys.progression.bonuses.endurance, 0);
    sys.progression.bonuses.reactions = toNumber(sys.progression.bonuses.reactions, 0);
    sys.progression.bonuses.weaponDieSteps = toNumber(sys.progression.bonuses.weaponDieSteps, 0);
    sys.progression.bonuses.breathFormBonus = toNumber(sys.progression.bonuses.breathFormBonus, 0);
    sys.progression.bonuses.repeatedAction = toNumber(sys.progression.bonuses.repeatedAction, 0);
    sys.progression.bonuses.demonFleshBonus = toNumber(sys.progression.bonuses.demonFleshBonus, 0);
    sys.progression.bonuses.demonFleshExtraDice = toNumber(sys.progression.bonuses.demonFleshExtraDice, 0);
    sys.progression.bonuses.nichirinDamageBonus = toNumber(sys.progression.bonuses.nichirinDamageBonus, 0);
    sys.progression.bonuses.nichirinDamageDie ||= "";
    sys.progression.bonuses.socialExternal = toNumber(sys.progression.bonuses.socialExternal, 0);
    sys.progression.bonuses.executionHpBaseLimit = toNumber(sys.progression.bonuses.executionHpBaseLimit, 0);
    sys.progression.bonuses.stealthDamageBonus ||= "";
    sys.progression.bonuses.firearmModsMax = toNumber(sys.progression.bonuses.firearmModsMax, 0);
    sys.progression.bonuses.baseStats ??= {};
    sys.progression.bonuses.derivedStats ??= {};
    for (const key of ["force", "finesse", "courage", "vitesse", "social", "intellect"]) {
      const normalized = normalizeBaseStatKey(key);
      sys.progression.bonuses.baseStats[normalized] = toNumber(
        sys.progression.bonuses.baseStats[normalized],
        0
      );
    }
    sys.progression.bonuses.derivedStats = normalizeDerivedStats(
      sys.progression.bonuses.derivedStats
    );
    sys.progression.flags ??= {};
    sys.progression.flags.drivingLicense = !!sys.progression.flags.drivingLicense;
    sys.progression.flags.poisonSpecialist = !!sys.progression.flags.poisonSpecialist;
    sys.progression.flags.dualWield = !!sys.progression.flags.dualWield;
    sys.progression.flags.sniperTraining = !!sys.progression.flags.sniperTraining;
    sys.progression.flags.senseTraining = !!sys.progression.flags.senseTraining;
    const actorLevel = toNumber(sys.class.level, 1);
    if (this.type === "slayer") {
      sys.progression.tcbConstantUnlocked ||= actorLevel >= 3;
      sys.progression.tcbConstantUnlocked ||= actorHasBreath(this, "sun");
      sys.progression.markedUnlocked ||= actorLevel >= 6;
      sys.progression.transparentWorldUnlocked ||= actorLevel >= 8;
      sys.progression.redBladeUnlocked ||= actorLevel >= 10;
      // Higher skills (p.85-88) only exist once acquired; a ticked box alone grants nothing.
      sys.states ??= {};
      const gates = { tcbPermanent: "tcbConstantUnlocked", marque: "markedUnlocked", mondeTransparent: "transparentWorldUnlocked", lameRouge: "redBladeUnlocked" };
      for (const [state, unlock] of Object.entries(gates)) {
        if (sys.states[state] && !sys.progression[unlock]) sys.states[state] = false;
      }
    }

    ensureConditionData(sys);
    ensureLimbData(sys);
    calculateRemaining(sys);

    sys.demonology.bodyType ||= "humanoid";
    sys.demonology.baseHpChoice = Math.max(
      1,
      toNumber(
        sys.demonology.baseHpChoice,
        DEMON_BODY_OPTIONS.find((entry) => entry.key === sys.demonology.bodyType)?.baseHp ?? 20
      )
    );
    sys.demonology.movementType ||= "biped";
    sys.demonology.movementBase = Math.max(
      0,
      toNumber(
        sys.demonology.movementBase,
        DEMON_MOVEMENT_OPTIONS.find((entry) => entry.key === sys.demonology.movementType)?.movement ?? 9
      )
    );
    sys.demonology.dangerLevel ||= "moderate";
    sys.demonology.basicDamage ||=
      DEMON_DANGER_OPTIONS.find((entry) => entry.key === sys.demonology.dangerLevel)?.baseDamage ??
      "1d4";
    if (["demon", "npcDemon"].includes(this.type)) {
      sys.demonology.rankPackage = sys.class.rank;
    } else {
      sys.demonology.rankPackage ||= sys.class.rank;
    }
    sys.demonology.benchmark ??= {};

    const rawBase = {
      force: toNumber(sys.stats.base.force, 0),
      finesse: toNumber(sys.stats.base.finesse, 0),
      courage: toNumber(sys.stats.base.courage, 0),
      vitesse: toNumber(sys.stats.base.vitesse, 0),
      social: toNumber(sys.stats.base.social, 0),
      intellect: toNumber(sys.stats.base.intellect, 0),
    };
    const poisonRuntime = resolvePoisonRuntime(sys.conditions?.poisoned, this);
    const baseBonuses = sys.progression.bonuses.baseStats || {};
    const effectiveBase = {
      force: Math.max(0, rawBase.force + toNumber(baseBonuses.force, 0) - toNumber(poisonRuntime.statPenalty.force, 0)),
      finesse: Math.max(0, rawBase.finesse + toNumber(baseBonuses.finesse, 0) - toNumber(poisonRuntime.statPenalty.finesse, 0)),
      courage: Math.max(0, rawBase.courage + toNumber(baseBonuses.courage, 0) - toNumber(poisonRuntime.statPenalty.courage, 0)),
      vitesse: Math.max(0, rawBase.vitesse + toNumber(baseBonuses.vitesse, 0) - toNumber(poisonRuntime.statPenalty.vitesse, 0)),
      social: Math.max(0, rawBase.social + toNumber(baseBonuses.social, 0) - toNumber(poisonRuntime.statPenalty.social, 0)),
      intellect: Math.max(0, rawBase.intellect + toNumber(baseBonuses.intellect, 0) - toNumber(poisonRuntime.statPenalty.intellect, 0)),
    };
    sys.stats.effectiveBase = effectiveBase;
    const derivedBonuses = normalizeDerivedStats(sys.progression.bonuses.derivedStats || {});
    const conditionDerivedPenalties = getConditionDerivedPenalties(sys);
    const effectiveDerived = {};
    for (const [key, value] of Object.entries(normalizeDerivedStats(sys.stats.derived || {}))) {
      effectiveDerived[key] = Math.max(
        0,
        toNumber(value, 0) +
          toNumber(derivedBonuses[key], 0) -
          toNumber(conditionDerivedPenalties[key], 0) + traitDerivedBonus(this, key) - toNumber(poisonRuntime.derivedPenalty?.[key], 0)
      );
    }
    sys.stats.effectiveDerived = effectiveDerived;
    sys.conditions.automation = {
      ...getConditionAutomationSummary(this),
      notes: buildConditionAutomationNotes(this),
      derivedPenalties: conditionDerivedPenalties,
    };
    sys.conditions.poisoned.runtime = poisonRuntime;

    sys.combat.damageFlat = toNumber(sys.combat.damageFlat, 0);
    sys.combat.activePoison = {
      active: false,
      itemId: "",
      itemName: "",
      weaponId: "",
      weaponName: "",
      potency: 1,
      profile: "generic",
      damageFormula: "",
      demonOnly: false,
      ignoreMoonDemons: false,
      application: "action",
      notes: "",
      appliedRound: 0,
      ...sys.combat.activePoison,
    };
    sys.combat.actionEconomy.actionsPerTurn = calculateHumanActionCount(effectiveBase);
    sys.combat.actionEconomy.bonusActions = toNumber(
      sys.combat.actionEconomy.bonusActions,
      0
    );
    sys.combat.actionEconomy.movementMeters = Math.max(
      0,
      toNumber(sys.combat.actionEconomy.movementMeters, 9)
    );
    sys.combat.actionEconomy.effectiveMovementMeters =
      sys.combat.actionEconomy.movementMeters;
    sys.combat.actionEconomy.recoveryBreathRounds = Math.max(
      0,
      toNumber(sys.combat.actionEconomy.recoveryBreathRounds, 2)
    );

    const equippedArmorBonus = getEquippedArmorBonus(this);
    sys.resources.ca = calculateArmorClass(effectiveBase) + equippedArmorBonus;
    if (this.getFlag(SYSTEM_ID, "mistHidden") && mistContainsToken(this, this.getActiveTokens?.()[0])) sys.resources.ca += Math.max(0, sys.resources.ca - 10);
    sys.resources.armorBonus = equippedArmorBonus;
    sys.resources.rp.max = calculateHumanReactionMax(
      effectiveBase,
      sys.progression.bonuses.reactions
    );
    sys.resources.rp.value = clamp(toNumber(sys.resources.rp.value, sys.resources.rp.max), 0, sys.resources.rp.max);

    if (["demon", "npcDemon"].includes(this.type)) {
      const benchmark = DEMON_RANK_PACKAGES[sys.class.rank]?.benchmark ?? {};
      const hpBase = Math.max(
        1,
        toNumber(sys.resources.hp.base, sys.demonology.baseHpChoice || sys.resources.hp.max || 20)
      );
      sys.resources.hp.base = hpBase;
      sys.resources.hp.max = calculateDemonHpMax(hpBase, effectiveBase);
      sys.resources.hp.healableMax = sys.resources.hp.max;
      sys.resources.hp.value = clamp(
        toNumber(sys.resources.hp.value, sys.resources.hp.max),
        0,
        sys.resources.hp.max
      );
      sys.resources.bdp.max = calculateDemonBdpMax(effectiveBase);
      sys.resources.bdp.value = clamp(toNumber(sys.resources.bdp.value, 0), 0, sys.resources.bdp.max);
      sys.resources.demonisation = Math.max(0, toNumber(sys.resources.demonisation, 0));
      sys.resources.rp.max = calculateDemonReactionMax(effectiveBase);
      sys.resources.rp.value = clamp(
        toNumber(sys.resources.rp.value, sys.resources.rp.max),
        0,
        sys.resources.rp.max
      );
      sys.combat.actionEconomy.actionsPerTurn = calculateDemonActionCount(effectiveBase);
      const demonBaseMovement = Math.max(
        sys.combat.actionEconomy.movementMeters,
        toNumber(sys.demonology.movementBase, 9)
      );
      sys.combat.actionEconomy.movementMeters = demonBaseMovement;
      sys.combat.actionEconomy.effectiveMovementMeters = applyLimbMovementEffects(
        sys,
        demonBaseMovement
      );
      if (sys.conditions.automation?.movementBlocked) {
        sys.combat.actionEconomy.effectiveMovementMeters = 0;
      }
      sys.combat.basicAttack.unarmedDamage = `${sys.demonology.basicDamage} + Force`;
      sys.demonology.canInfect = [
        "Lune inferieure",
        "Lune superieure",
      ].includes(sys.class.rank);
      sys.demonology.canExecute = [
        "Disciple de Lune inferieure",
        "Lune inferieure",
        "Disciple de Lune superieure",
        "Lune superieure",
      ].includes(sys.class.rank);
      sys.demonology.halfReactionRule = true;
      sys.demonology.halfDamageStatRule = true;
      sys.demonology.benchmark = { ...benchmark, /* Saved custom benchmarks are refreshed with the rank. */
        force: toNumber(sys.demonology.benchmark.force, benchmark.force ?? 0),
        finesse: toNumber(sys.demonology.benchmark.finesse, benchmark.finesse ?? 0),
        courage: toNumber(sys.demonology.benchmark.courage, benchmark.courage ?? 0),
        vitesse: toNumber(sys.demonology.benchmark.vitesse, benchmark.vitesse ?? 0),
        intellect: toNumber(sys.demonology.benchmark.intellect, benchmark.intellect ?? 0),
        social: toNumber(sys.demonology.benchmark.social, benchmark.social ?? 0),
        hp: toNumber(sys.demonology.benchmark.hp, benchmark.hp ?? 0),
        ca: toNumber(sys.demonology.benchmark.ca, benchmark.ca ?? 0),
        bite: sys.demonology.benchmark.bite || benchmark.bite || "",
        claw: sys.demonology.benchmark.claw || benchmark.claw || "",
        bda: sys.demonology.benchmark.bda || benchmark.bda || "",
        rp: toNumber(sys.demonology.benchmark.rp, benchmark.rp ?? sys.resources.rp.max),
      };
      Object.assign(sys.demonology.benchmark, benchmark);
      delete sys.resources.e;
    } else {
      sys.resources.e.max = calculateHumanEnduranceMax(
        effectiveBase,
        sys.progression.bonuses.endurance
      );
      if (["npc", "npcHuman"].includes(this.type) && Number(sys.resources.e.overrideMax) > 0) sys.resources.e.max = Number(sys.resources.e.overrideMax);
      sys.resources.e.value = clamp(toNumber(sys.resources.e.value, sys.resources.e.max), 0, sys.resources.e.max + sys.resources.e.temporary);
      sys.combat.actionEconomy.effectiveMovementMeters = applyLimbMovementEffects(
        sys,
        sys.combat.actionEconomy.movementMeters
      );
      if (sys.conditions.automation?.movementBlocked) {
        sys.combat.actionEconomy.effectiveMovementMeters = 0;
      }
      sys.resources.hp.max = Math.max(1, toNumber(sys.resources.hp.max, 20));
      sys.resources.hp.healableMax = calculateHealableMax(
        sys.resources.hp.max,
        toNumber(sys.combat.injuries.severeWounds, 0) +
          toNumber(sys.combat.injuries.nearDeathWounds, 0)
      );
      sys.resources.hp.value = clamp(
        toNumber(sys.resources.hp.value, sys.resources.hp.healableMax),
        0,
        sys.resources.hp.max
      );

      if (this.type === "demonist") {
        sys.resources.bdp.max = calculateDemonistBdpMax(effectiveBase);
        sys.resources.bdp.value = clamp(toNumber(sys.resources.bdp.value, 0), 0, sys.resources.bdp.max);
        sys.resources.demonisation = Math.max(0, toNumber(sys.resources.demonisation, 0));
        sys.resources.demonisationMax = calculateDemonisationMax(rawBase);
      } else {
        sys.resources.bdp = { value: 0, max: 0 };
        sys.resources.demonisation = 0;
        sys.resources.demonisationMax = 0;
      }
    }

    if (this.type === "companion") {
      sys.resources.hp.max = 1;
      sys.resources.hp.healableMax = 1;
      sys.resources.hp.value = clamp(toNumber(sys.resources.hp.value, 1), 0, 1);
      sys.resources.ca = 3;
      sys.resources.rp.max = 0;
      sys.resources.rp.value = 0;
      sys.combat.actionEconomy.actionsPerTurn = 1;
    }

    prepareSubclassPassives(this);
    sys.resources.ca = applyTemporaryModifiers(this, "system.resources.ca", sys.resources.ca);

    sys.progression.studySlots.value = clamp(
      toNumber(sys.progression.studySlots.value, 0),
      0,
      Math.max(0, toNumber(sys.progression.studySlots.max, 0))
    );
    sys.progression.skillSlots.value = clamp(
      toNumber(sys.progression.skillSlots.value, 0),
      0,
      Math.max(0, toNumber(sys.progression.skillSlots.max, 0))
    );
    sys.profile.supplement1934Enabled =
      !!sys.supplement1934.enabled || !!game.settings.get(SYSTEM_ID, "enableSupplement1934");
  }
}

// Attach listeners before the initial chat log renders during world setup.
Hooks.once("setup", registerPersistentCardHooks);
Hooks.once("setup", registerMistHooks);

Hooks.once("ready", async () => {
  await runSystemMigrations();
  await sanitizeSystemCompendiumIndices();

  const api = {
    useTechnique,
    normalizeTechniqueItemData,
    validateTechniqueOwnership,
    calculateCustomBreathCost,
    buildCustomBreathTechniqueData,
    openCustomBreathBuilder,
    rollBaseCheck,
    rollDerivedCheck,
    getActivePoisonCoating,
    clearActivePoisonCoating,
    coatWeaponWithPoison,
    rollBasicAttack,
    runAssistanceRequest,
    runCounterAttackReaction,
    runCraftingCheck,
    runDrawReaction,
    runKakushiSupplyRequest,
    runRecoveryBreath,
    runReloadWeapon,
    runSprint,
    runTransportDriveCheck,
    runWait,
    runRestRefresh,
    setConditionState,
    setLimbState,
    useMedicalItem,
    startRegeneration,
    toggleMistCover,
  };

  const mod = game.modules.get(SYSTEM_ID);
  if (mod) {
    mod.api = api;
  }

  game.breatheAndLive = api;
  if (game.system?.id === SYSTEM_ID) {
    game.system.api = api;
  }
});

export async function rollBaseCheck(actor, statKey, label = "") {
  const key = normalizeBaseStatKey(statKey);
  const b = getEffectiveBaseStats(actor);
  const mod = toNumber(b[key], 0) - 1 + drivingBonus(actor, key);
  const r = await new Roll(`1d20 + ${mod}`).evaluate();
  return r.toMessage({
    speaker: ChatMessage.getSpeaker({ actor }),
    flavor: label || `Test ${key}`,
  });
}

export async function rollDerivedCheck(actor, derivedKey, label = "") {
  const key = normalizeDerivedStatKey(derivedKey);
  const context = await perceptionContext(actor, key, label);
  if (!context) return null;
  label = context.label;
  const autoFailures = conditionAutoFailDerived(actor, key, label);
  if (autoFailures.length) {
    return ChatMessage.create({
      speaker: ChatMessage.getSpeaker({ actor }),
      content: `<em>${actor.name} echoue automatiquement le test ${label || key} (${autoFailures.join(", ")}).</em>`,
    });
  }
  const derived = actor.system?.stats?.effectiveDerived || actor.system?.stats?.derived || {};
  const mod = toNumber(derived[key], 0) + context.bonus;
  const r = await new Roll(`1d20 + ${mod}`).evaluate();
  return r.toMessage({
    speaker: ChatMessage.getSpeaker({ actor }),
    flavor: label || `Test ${key}`,
  });
}

async function blSetUnconscious(actor, tokenOrCombatant) {
  const tokenObj =
    tokenOrCombatant?.object ??
    tokenOrCombatant?.token?.object ??
    actor?.getActiveTokens?.()[0];

  let ok = false;
  try {
    const effect =
      CONFIG.statusEffects?.find((entry) => entry.id === "unconscious")?.id || "unconscious";
    if (tokenObj?.actor?.toggleStatusEffect) {
      await tokenObj.actor.toggleStatusEffect(effect, { active: true });
      ok = true;
    }
  } catch (error) {
    console.warn("BL | toggleStatusEffect failed:", error);
  }

  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: ok
      ? `<em>${actor.name} tombe inconscient (E = 0 prolonge).</em>`
      : `<em>${actor.name} devrait etre inconscient (E = 0 prolonge), mais aucun statut Foundry n'a pu etre applique.</em>`,
  });
}

registerCombatAutomation(40, async (combat, changed, options, userId) => {
  if (!isAutomationAuthority(userId)) return;
  if (!isCombatTurnStart(combat, changed)) return;

  const combatant = combat.combatant;
  const actor = combatant?.actor;
  if (!actor || ["demon", "npcDemon", "companion"].includes(actor.type)) return;
  if (!FU.hasProperty(actor, "system.resources.e.value")) return;

  const eValue = toNumber(FU.getProperty(actor, "system.resources.e.value"), 0);
  const combatId = combat.id;
  const streakPath = `flags.${BL_NS}.zeroStreakByCombat.${combatId}`;

  if (eValue > 0) {
    await actor.update({
      [`flags.${BL_NS}.mustRest`]: false,
      [`flags.${BL_NS}.mustRestAnnouncedAt`]: null,
      [streakPath]: 0,
    });
    return;
  }

  await actor.setFlag(BL_NS, "mustRest", true).catch(() => {});

  const roundNow = combat.round ?? 0;
  const lastAnnouncement = toNumber(actor.getFlag(BL_NS, "mustRestAnnouncedAt"), 0);
  if (roundNow !== lastAnnouncement) {
    await actor.setFlag(BL_NS, "mustRestAnnouncedAt", roundNow).catch(() => {});
    ChatMessage.create({
      speaker: ChatMessage.getSpeaker({ actor }),
      content: `<em>${actor.name} doit se reposer ce round (Endurance = 0).</em>`,
    });
  }

  const streak = toNumber(FU.getProperty(actor, streakPath), 0) + 1;
  await actor.update({ [streakPath]: streak });
  // p.5: forced recovery on the first turn at 0 E; unconscious only after two full rounds
  // without a Recovery Breath (turn starts N+1 and N+2 missed -> knocked out at N+3).
  if (streak === 3) {
    await blSetUnconscious(actor, combatant);
  }
});

registerCombatAutomation(5, async (combat, changed, options, userId) => {
  if (!isAutomationAuthority(userId)) return;
  if (changed.round === undefined) return;
  for (const combatant of combat.combatants) {
    const actor = combatant.actor;
    if (!actor) continue;
    await actor.unsetFlag(BL_NS, "mustRestAnnouncedAt").catch(() => {});
  }
});
