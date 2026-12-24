// Requires a running, licensed V14 server with the built system and a disposable
// world named bl-v14-qa. Creates test documents; never run against a campaign.
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright";

const manifest = JSON.parse(fs.readFileSync(new URL("../system.json", import.meta.url), "utf8"));
const browser = await chromium.launch({
  headless: true,
  ...(process.env.FOUNDRY_QA_BROWSER ? { executablePath: process.env.FOUNDRY_QA_BROWSER }
    : process.platform === "win32" ? { channel: "msedge" } : {}),
  args: ["--enable-unsafe-swiftshader"],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
const errors = [];
page.on("pageerror", error => errors.push(error.message));
page.on("console", message => {
  if (message.type() === "error" && !/hardware acceleration|favicon|Failed to load resource/.test(message.text())) errors.push(message.text());
});
const ready = () => page.waitForFunction(() => game.ready && game.system.api);
const result = {};
try {
  await page.goto(process.env.FOUNDRY_QA_URL || "http://127.0.0.1:30144");
  await page.waitForFunction(() => globalThis.game?.world);
  assert.equal(await page.evaluate(() => game.world.id), "bl-v14-qa", "Refusing to modify a non-QA world");
  await page.waitForFunction(() => game.ready || document.querySelector("input[name=username]"));
  if (await page.locator("input[name=username]").count()) {
    await page.locator("input[name=username]").fill("Gamemaster");
    await page.locator("button[name=join]").click();
  }
  await ready();
  await page.evaluate(async () => { for (const combat of [...game.combats]) await combat.delete(); });
  result.version = await page.evaluate(() => game.version);
  assert.equal(result.version, manifest.compatibility.verified);
  assert.equal(await page.evaluate(() => game.system.version),manifest.version);
  await page.evaluate(async () => {
    for (const [kind, types] of Object.entries(game.system.documentTypes)) {
      for (const type of Object.keys(types)) {
        if (!CONFIG[kind].dataModels[type]) throw new Error(`Missing data model: ${kind}.${type}`);
      }
    }
    const actor = await Actor.create({ name: "QA data model preservation", type: "slayer",
      system: { resources: { hp: { value: 7 }, bdp: { value: 3 } }, homebrew: { note: "preserved" } } });
    await actor.update({ "system.resources.hp.value": 6 });
    if (actor.toObject().system.resources.bdp.value !== 3 || actor.system.resources.hp.value !== 6
      || actor.system.homebrew.note !== "preserved" || !actor.system.creation.studySlots) {
      throw new Error("Data model defaults or partial update corrupted saved data");
    }
    const restored = new CONFIG.Actor.documentClass(actor.toObject());
    if (restored.system.homebrew.note !== "preserved" || restored.system.resources.hp.value !== 6) {
      throw new Error("Data model serialization lost saved fields");
    }
    if (!(actor.system.schema.getField("resources.hp.value") instanceof foundry.data.fields.NumberField)) {
      throw new Error("Token resource value must remain editable as a NumberField");
    }
    await actor.delete();
  });
  console.log("PASS: data model defaults, partial updates and saved custom fields survive");
  result.packs = await page.evaluate(async () => {
    const packs = [];
    for (const pack of game.packs) {
      if (pack.metadata.packageName !== game.system.id) continue;
      const docs = await pack.getDocuments();
      if (pack.invalidDocumentIds.size) throw new Error(`Invalid documents: ${pack.collection}`);
      // Adventure documents live in packs. v14-oneshot-maps exercises adventure.import().
      if (pack.documentName === "Adventure") {
        if (!docs.length) throw new Error(`Empty adventure pack: ${pack.collection}`);
        packs.push({ name: pack.metadata.name, count: docs.length });
        continue;
      }
      const collection = pack.documentName === "Actor" ? game.actors : game.items;
      const cls = getDocumentClass(pack.documentName);
      const imported = await cls.createDocuments(docs.map(doc => collection.fromCompendium(doc)));
      if (imported.length !== docs.length) throw new Error(`Incomplete import: ${pack.collection}`);
      const yosuke = imported.find(d=>d.name === "Yosuke Wōkuo — Hashira de l’Océan");
      if (yosuke && (yosuke.system.resources.hp.max !== 100 || yosuke.system.resources.e.max !== 120 || yosuke.system.resources.rp.max !== 25)) throw new Error("Printed NPC resources were replaced by generic formulas");
      packs.push({ name: pack.metadata.name, count: docs.length });
    }
    return packs;
  });
  for (const pack of manifest.packs.filter(pack => pack.path.endsWith(".db"))) {
    const count = fs.readFileSync(new URL(`../${pack.path}`, import.meta.url), "utf8").trim().split(/\r?\n/).length;
    assert.equal(result.packs.find(entry => entry.name === pack.name)?.count, count, pack.name);
  }
  assert.equal(result.packs.find(pack => pack.name === "techniques-breaths").count, 140);
  assert.equal(result.packs.length, manifest.packs.length);
  console.log(`PASS: ${result.packs.length} compendiums loaded, actor and item counts verified`);

  result.sheets = await page.evaluate(async () => {
    const sheets = [];
    for (const [kind, types] of Object.entries(game.system.documentTypes)) {
      if (!["Actor", "Item"].includes(kind)) continue;
      for (const type of Object.keys(types)) {
        const doc = await getDocumentClass(kind).create({ name: `QA ${type}`, type });
        await doc.sheet._render(true);
        if (!doc.sheet.element.find(".sheet-body").length) throw new Error(`Missing ${type} sheet`);
        sheets.push({ kind, type, sheet: doc.sheet.constructor.name });
        await doc.sheet.close();
      }
    }
    return sheets;
  });
  assert.equal(result.sheets.length, 32);
  assert.ok(result.sheets.every(entry => entry.sheet.startsWith("BL")), "Build must preserve registered sheet class names");
  console.log("PASS: all 7 actor types and 25 item types render");

  const sceneId = await page.evaluate(async () => {
    const scene = await Scene.create({ name: "QA combat", width: 1800, height: 1200,
      grid: { size: 100, distance: 1.5, units: "m" }, levels: [{ name: "Sol" }] });
    await scene.activate();
    return scene.id;
  });
  await page.waitForFunction(id => canvas.ready && canvas.scene.id === id, sceneId);
  const actors = await page.evaluate(async () => {
    const actors = await Actor.createDocuments([{ name: "QA combat attacker", type: "slayer" }, { name: "QA combat defender", type: "slayer" }]);
    for (const actor of actors) await game.system.api.runRestRefresh(actor);
    await actors[0].createEmbeddedDocuments("Item", [
      { name: "QA weapon", type: "weapon", system: { damage: "4", range: 1.5 } },
      { name: "QA mist", type: "breath", system: { key: "mist", masteryGranted: true } },
      { name: "QA form", type: "technique", system: { breathKey: "mist", damage: "3", costE: 2, range: 3 } },
      { name: "QA bandage", type: "medical", system: { healing: "3" } },
    ]);
    await canvas.scene.createEmbeddedDocuments("Token", await Promise.all(actors.map(async (actor, index) => {
      const data = (await actor.getTokenDocument({ x: 500 + index * 100, y: 500, actorLink: true })).toObject();
      data.level = canvas.scene.levels.contents[0].id;
      return data;
    })));
    return actors.map(actor => actor.id);
  });
  await page.waitForFunction(ids => ids.every(id => game.actors.get(id).getActiveTokens()[0]?.center), actors);
  // Reload is essential: existing actors must already use BLActor when collections initialize.
  await page.reload(); await ready();
  await page.waitForFunction(() => canvas.ready);
  assert.equal(await page.evaluate(id => game.actors.get(id).constructor.name, actors[0]), "BLActor");

  await page.evaluate(([attackerId, defenderId]) => {
    const attacker = game.actors.get(attackerId);
    globalThis.qaAttack = game.system.api.rollBasicAttack(attacker, { item: attacker.items.getName("QA weapon"),
      targetToken: game.actors.get(defenderId).getActiveTokens()[0], attackMode: "force", forceAutoHit: true });
  }, actors);
  await page.locator(".dialog button[data-button=ok]").click();
  const attack = await page.evaluate(async () => { const r = await globalThis.qaAttack; return { id: r.chatMessage.id, damage: r.damageRoll.total }; });
  assert.equal(attack.damage, 3);
  await page.locator(`[data-message-id="${attack.id}"] .bl-takedmg`).first().evaluate(button => button.click());
  await page.waitForFunction(id => game.messages.get(id).flavor.includes("disabled"), attack.id);
  assert.equal(await page.evaluate(id => game.actors.get(id).system.resources.hp.value, actors[1]), 17);

  const techniqueMessage = await page.evaluate(async ([attackerId, defenderId]) => {
    const attacker = game.actors.get(attackerId);
    const target = game.actors.get(defenderId).getActiveTokens()[0];
    target.setTarget(true, { releaseOthers: true });
    const card = await game.system.api.useTechnique(attacker, attacker.items.getName("QA form"), { controlledToken: attacker.getActiveTokens()[0] });
    return card.id;
  }, actors);
  assert.equal(await page.evaluate(id => game.actors.get(id).system.resources.e.value, actors[0]), 18);
  await page.reload(); await ready(); await page.waitForFunction(() => canvas.ready);
  await page.locator(`[data-message-id="${techniqueMessage}"] .bl-mist`).first().evaluate(button => button.click());
  await page.locator('[name="mistRadius"]').fill("3");
  await page.locator('.dialog button[data-button="apply"]').click();
  await page.waitForFunction(() => canvas.scene.regions.some(region => region.flags["breathe-and-live"]?.kind === "mist"));
  assert.deepEqual(await page.evaluate(() => {
    const region = canvas.scene.regions.find(region => region.flags["breathe-and-live"]?.kind === "mist");
    return { radius: region.shapes[0].radius, level: region.levels.has(canvas.scene.levels.contents[0].id) };
  }), { radius: 200, level: true });
  await page.locator(`[data-message-id="${techniqueMessage}"] .bl-dodge`).first().evaluate(button => button.click());
  await page.waitForFunction(id => game.messages.get(id).flavor.includes("disabled"), techniqueMessage);
  assert.deepEqual(await page.evaluate(id => {
    const actor = game.actors.get(id); return [actor.system.resources.hp.value, actor.system.resources.rp.value];
  }, actors[1]), [17, 4]);
  console.log("PASS: attacks, breath costs, native mist region, damage and dodge after reload");

  result.support = await page.evaluate(async ([attackerId, defenderId]) => {
    const api = game.system.api;
    const attacker = game.actors.get(attackerId), defender = game.actors.get(defenderId);
    await api.useMedicalItem(attacker, attacker.items.getName("QA bandage"), { targetActor: defender });
    const healed = defender.system.resources.hp.value;
    await api.setConditionState(defender, "burn", { active: true, intensity: 1 });
    const condition = defender.system.conditions.burn.active;
    await api.setConditionState(defender, "burn", { active: false });
    await api.setLimbState(defender, "leftLeg", { severed: true });
    const injuredMovement = defender.system.combat.actionEconomy.effectiveMovementMeters;
    await api.setLimbState(defender, "leftLeg", { severed: false });
    const movement = defender.system.combat.actionEconomy.effectiveMovementMeters;
    await api.runRestRefresh(defender);
    await api.rollBaseCheck(attacker, "force");
    await api.rollDerivedCheck(attacker, "medecine");
    return { healed, condition, cleared: !defender.system.conditions.burn.active, injuredMovement, movement,
      hp: defender.system.resources.hp.value, rp: defender.system.resources.rp.value };
  }, actors);
  assert.equal(result.support.healed, 20);
  assert.ok(result.support.condition && result.support.cleared);
  assert.equal(result.support.injuredMovement, result.support.movement / 2);
  assert.deepEqual([result.support.hp, result.support.rp], [20, 5]);
  await page.reload(); await ready(); await page.waitForFunction(() => canvas.ready);
  assert.ok(await page.evaluate(id => game.messages.get(id).flavor.includes("disabled"), techniqueMessage));
  assert.equal(await page.evaluate(id => game.actors.get(id).system.resources.hp.value, actors[1]), 20);
  result.turnAutomation = await page.evaluate(async ids => {
    const api = game.system.api;
    const first = game.actors.get(ids[0]), second = game.actors.get(ids[1]);
    const combat = await Combat.create({ scene: canvas.scene.id, active: true });
    await combat.createEmbeddedDocuments("Combatant", [first, second].map((actor, index) => ({
      actorId: actor.id, tokenId: actor.getActiveTokens()[0].id, initiative: 20 - index * 10,
    })));
    const settle = async () => {
      await new Promise(resolve => setTimeout(resolve, 450));
      // Document update requests finish asynchronously in Foundry Hooks.
    };
    await combat.startCombat(); await settle();
    await api.setConditionState(second, "burn", { active: true, intensity: 1, duration: 2 });
    await api.setConditionState(second, "offBalance", { active: true });
    const initialHp = second.system.resources.hp.value, initialRp = second.system.resources.rp.value;
    await combat.nextTurn(); await settle();
    if (second.system.conditions.offBalance.active) throw new Error("Off-balance did not expire on actual outgoing turn");
    if (second.system.resources.hp.value !== initialHp - 1) throw new Error("First burn tick missing or duplicated");
    await combat.nextTurn(); await settle();
    if (second.system.conditions.burn.duration !== 1) throw new Error("First outgoing burn countdown missing");
    await combat.nextTurn(); await settle();
    if (second.system.resources.hp.value !== initialHp - 2) throw new Error("Second burn tick missing or duplicated");
    await combat.nextTurn(); await settle();
    if (second.system.conditions.burn.active || second.system.conditions.burn.duration !== 0) throw new Error("Burn remained active at zero");
    await combat.nextTurn(); await settle();
    if (second.system.resources.hp.value !== initialHp - 2) throw new Error("Expired burn still damages");
    if (second.system.resources.rp.value !== initialRp) throw new Error("Turns incorrectly refreshed RP");
    const regen = game.system.api.startRegeneration;
    if (regen) {
      await api.setLimbState(second, "leftArm", { severed: true });
      await regen(second, { limbs: ["leftArm"], turns: 2 });
      await combat.nextTurn(); await settle();
      await combat.nextTurn(); await settle();
      if (second.system.combat.regeneration.remainingTurns !== 1) throw new Error("Regeneration first tick missing");
      await combat.nextTurn(); await settle();
      await combat.nextTurn(); await settle();
      if (second.system.combat.injuries.limbs.leftArm.severed) throw new Error("Regeneration failed to restore arm");
    }
    await combat.nextTurn(); await settle();
    await first.update({ "system.stats.base.vitesse": 2 });
    second.getActiveTokens()[0].setTarget(true, { releaseOthers: true });
    await api.useTechnique(first, first.items.getName("QA form"), { controlledToken: first.getActiveTokens()[0] });
    const beforeArmor = first.system.resources.ca;
    await first.getActiveTokens()[0].document.update({ x: 800 }); await settle();
    const trail = canvas.scene.regions.find(r => r.flags["breathe-and-live"]?.kind === "mistTrail");
    if (!trail || trail.shapes.length !== 4 || trail.shapes.some(s => s.type !== "rectangle")) throw new Error("Mist trail failed to cover traversed squares");
    await api.toggleMistCover(first); await settle();
    if (first.system.resources.ca !== beforeArmor + beforeArmor - 10) throw new Error("Mist cover armor bonus not doubled");
    await combat.delete(); await settle();
    if (canvas.scene.regions.some(r => r.flags["breathe-and-live"]?.kind === "mistTrail")) throw new Error("Mist trail survived encounter end");
    return { burnTicks: 2, expired: true, rpPreserved: true, regenerationTested: !!regen, mistTrail: true };
  }, actors);
  console.log("PASS: actual Foundry turn changes expire wounds and preserve RP");
  await page.evaluate(async ids => {
    const defender = game.actors.get(ids[0]), attacker = game.actors.get(ids[1]);
    const combat = await Combat.create({ scene: canvas.scene.id, active: true });
    await combat.createEmbeddedDocuments("Combatant", ids.map((id,index) => ({ actorId: id, tokenId: game.actors.get(id).getActiveTokens()[0].id, initiative: 20-index*10 })));
    await combat.startCombat();
    await new Promise(resolve=>setTimeout(resolve,500));
    const origin = defender.getActiveTokens()[0].document;
    await attacker.getActiveTokens()[0].document.update({ x: origin.x + 100, y: origin.y }, { animate: false });
    await defender.createEmbeddedDocuments("Item", [
      { name: "QA Flame", type: "breath", system: { key: "flame", enabled: false } },
      { name: "QA Flame form 4", type: "technique", system: { breathKey: "flame", form: 4, costE: 4, damage: "1d12 + Finesse", range: 1.5 } },
    ]);
    globalThis.qaFlame = game.system.api.useTechnique(defender, defender.items.getName("QA Flame form 4"), { controlledToken: defender.getActiveTokens()[0] });
  },actors);
  await page.locator('.dialog button[data-button="deflect"]').click();
  await page.evaluate(async () => { await globalThis.qaFlame; });
  const reflection = await page.evaluate(async ids => {
    const defender = game.actors.get(ids[0]), attacker = game.actors.get(ids[1]), combat = game.combat;
    const hit = await game.system.api.rollBasicAttack(attacker, { targetToken: defender.getActiveTokens()[0], attackMode: "force", targetLimb: "", free: true, forceAutoHit: true });
    return { combatId: combat.id, messageId: hit.chatMessage.id, targetId: defender.getActiveTokens()[0].id, redirectId: attacker.getActiveTokens()[0].id, hp: defender.system.resources.hp.value, enemyHp: attacker.system.resources.hp.value };
  },actors);
  await page.locator(`.chat-message[data-message-id="${reflection.messageId}"] .bl-stance-deflect`).first().evaluate(button=>button.click());
  await page.locator('.dialog select[name="target"]').selectOption(reflection.redirectId);
  await page.locator('.dialog button[data-button="apply"]').click();
  await page.waitForFunction(({first,second,hp,enemyHp}) => game.actors.get(first).system.resources.hp.value === hp && game.actors.get(second).system.resources.hp.value < enemyHp, {first:actors[0],second:actors[1],hp:reflection.hp,enemyHp:reflection.enemyHp});
  assert.equal(await page.evaluate(id => !!game.actors.get(id).getFlag("breathe-and-live","deflectStance")?.reflectAllRound, actors[0]),true);
  await page.evaluate(id=>game.combats.get(id).delete(),reflection.combatId);
  console.log("PASS: Flame reflection applies redirected damage and retains its round posture");
  assert.deepEqual(errors, [], "Browser errors");
  console.log("PASS: medicine, conditions, limb movement, rest, stat rolls and persistence");
  console.log(JSON.stringify(result, null, 2));
} finally {
  await browser.close();
}
