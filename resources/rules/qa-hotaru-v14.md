# Tests de combat et des Lanternes de Hotaru

## Reproduction

- Lancer `npm test`, `npm run lint`, `npm run validate:packs`, `npm run verify:ready` et `npm run build`.
- Exécuter `npm run stress:oneshot -- 20`. Chaque composition utilise les mêmes 20 graines, de 7919 à 158380 par pas de 7919. Les exceptions du moteur font échouer la commande.
- Dans un monde **jetable** nommé `bl-v14-qa` sous Foundry 14.368, installer le contenu de `dist`. Régler `FOUNDRY_QA_URL` sur l’URL locale et lancer successivement `npm run test:v14`, `npm run test:combat:v14`, `npm run test:oneshot:v14`, `npm run test:sheets`. Ces tests créent des documents, terminent les combats et importent l’aventure.

## Résultats des simulations

| Prétirés | Compositions | Parties | Victoires au pont | Victoires à l’atelier | Durée moyenne de l’atelier selon le groupe |
| --- | ---: | ---: | ---: | ---: | ---: |
| 3 | 10 | 200 | 200 | 200 | 4,90 à 7,25 rounds |
| 4 | 5 | 100 | 100 | 100 | 3,75 à 5 rounds |
| 5 | 1 | 20 | 20 | 20 | 3,90 rounds |
| 5 avec renfort | 1 | 20 | 20 | 20 | 5 rounds |

Le Rôdeur en renfort rejoint la fin de l’ordre d’initiative au deuxième round. Cette convention de simulation laisse au MJ le choix de l’initiative en jeu. Les résultats suivent les tactiques automatisées et les caractéristiques d’origine. Ils ne mesurent ni la réussite de l’enquête ni le sauvetage des captifs. Les combats simulés favorisent les prétirés. Les caractéristiques des adversaires restent inchangées.

Pour explorer les limites hors du groupe conseillé, lancer `node tests/oneshot-sim-run.mjs 100 '{"partySize":2}'` dans un terminal qui préserve les guillemets JSON. Le duo Mizuki et Kenta a dépassé la limite de 15 rounds à l’atelier dans 23 cas sur 100. Le simulateur enchaîne les deux combats même en cas d’échec au pont.

## Vérifications en jeu

- Avec Kenta, charger une forme, puis tenter de la libérer sans action disponible. La charge doit rester prête. Après paiement, elle disparaît. Comparer les indications des onglets Fiche et Techniques.
- Vérifier les boutons du bandeau pendant son tour, hors tour et après Attendre. Fermer le combat puis en démarrer un autre. Aucune action conservée ne doit permettre de devancer l’initiative.
- À 0 E, tenter une attaque puis récupérer. Avec de l’Endurance temporaire, vérifier la réserve et le gain réel annoncé dans le chat. Les RP ne se renouvellent qu’après huit heures de repos.
- Aucune migration de données. Pour les mondes où l’aventure a déjà été importée, préserver les modifications locales avant d’actualiser les journaux du MJ et des joueurs.
