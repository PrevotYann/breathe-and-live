import { inCombat } from "../rules/combat-actions.mjs";
import { getConditionActionRestriction, needsRecovery } from "../rules/condition-utils.mjs";
import { getTechniqueChargeState, getTechniqueCooldowns } from "../rules/technique-utils.mjs";

export function updateCombatBar(actor, root) {
  const bar = root?.querySelector(".bl-turn-bar");
  if (!bar) return;
  const active = inCombat(actor);
  bar.hidden = !active;
  const round = game.combat?.round;
  if (active) {
    const current = game.combat.combatant?.actor;
    const turn = current === actor || current?.uuid === actor.uuid;
    const economy = actor.system.combat.actionEconomy;
    const left = Number(economy.remainingActions) || 0;
    const held = economy.waiting && left > 0;
    const available = (turn || held) && left > 0;
    const restriction = getConditionActionRestriction(actor);
    const exhausted = needsRecovery(actor);
    bar.classList.toggle("is-turn", turn);
    bar.querySelector("[data-turn]").textContent = `R${round} · ${held ? "En attente" : turn ? "Votre tour" : "Hors tour"}`;
    const total = economy.actionsPerTurn + economy.bonusActions;
    bar.querySelector("[data-actions]").textContent = `${left}/${total}`;
    bar.querySelector("[data-action-label]").textContent = total === 1 ? "action" : "actions";
    bar.querySelector("[data-warning]").textContent = restriction.blocked ? restriction.reason
      : exhausted ? "Épuisement · 0 E" : "";
    const attack = bar.querySelector(".bl-action-basic-attack");
    const recover = bar.querySelector(".bl-action-recovery");
    if (attack) attack.disabled = !available || restriction.blocked || exhausted;
    if (recover) {
      recover.disabled = !available || restriction.blocked || actor.system.states?.tcbActive;
      recover.title = actor.system.states?.tcbActive ? "Désactivez le TCB pour récupérer" : "Souffle de récupération";
    }
  }

  const charge = active && getTechniqueChargeState(actor);
  const cooldowns = active ? getTechniqueCooldowns(actor) : {};
  for (const timing of root.querySelectorAll(".bl-timing")) {
    const id = timing.closest("[data-item-id]").dataset.itemId;
    const ready = charge?.itemId === id && round >= charge.readyRound;
    timing.classList.toggle("is-ready", !!ready);
    timing.textContent = cooldowns[id] > round ? `Recharge · R${cooldowns[id]}`
      : ready ? "Prête !" : charge?.itemId === id ? `Charge · R${charge.readyRound}` : "";
  }
}
