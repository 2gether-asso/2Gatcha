// Regles par difficulte (2026-10-16) : TOUTES les regles propres a un mode de
// jeu (bonus, malus et fonctionnalites exclusives) dans un seul registre, avec
// un interrupteur par regle (page Admin > Difficultes). Une regle ne joue que
// dans son mode ET si elle n'est pas desactivee.
//   ruleOn(store, 'cool.wishbox')  -> vrai si le mode Cool est en cours et la
//   regle active. Les modules concernes l'interrogent a la place de modeIs.
// Stockage : AppSettings 'mode-rules' = { off: [cles desactivees] }.
//   POST /webhook/admin-mode-rules { discordId, action: 'status' | 'set' | 'mode', key?, on?, mode? }
//   GET  /webhook/mode-rules ?userId=   (regles actives du mode en cours, pour le site)
//
// Aussi ici, car partages par plusieurs modules : heure joyeuse (Chill),
// tempetes (Hard).

import { ok, fail, isAdmin, parisDay, parisHour, parseJson } from './common.js';
import { currentMode, PRESETS, PRESET_INFO } from './presets.js';
import { REGISTRY, setting, setSettings } from './settings.js';
import { matrix, disabled } from './features.js';

const KEY = 'mode-rules';
export const MODES = ['cool', 'chill', 'medium', 'hard', 'chaos'];

// kind : 'bonus' (avantage), 'malus' (contrainte), 'extra' (fonctionnalite exclusive).
export const RULES = [
  // ------------------------------------------------------------------ Cool
  { key: 'cool.hug', mode: 'cool', kind: 'bonus', icon: '🎁', label: 'Câlin du jour', desc: 'Un petit cadeau à la première connexion du jour (vers, poussières ou fragments).' },
  { key: 'cool.fishNoEmpty', mode: 'cool', kind: 'bonus', icon: '🎣', label: 'Pêche sans prise vide', desc: 'Plus aucune prise vide à la pêche.' },
  { key: 'cool.decraftUndo', mode: 'cool', kind: 'bonus', icon: '↩️', label: 'Décraft annulable', desc: 'Un décraft peut être annulé pendant 24 h (en rendant les poussières).' },
  { key: 'cool.dogTwice', mode: 'cool', kind: 'bonus', icon: '🐕', label: 'Milo généreux', desc: 'Milo, le chien de fouille, rapporte 2 trouvailles par jour au lieu d’une.' },
  { key: 'cool.magicGarden', mode: 'cool', kind: 'bonus', icon: '🌱', label: 'Jardin magique', desc: 'Les plantes ne fanent plus et une récolte sur cinq est rare.' },
  { key: 'cool.noTax', mode: 'cool', kind: 'bonus', icon: '🤝', label: 'Échanges sans taxe', desc: 'Aucune taxe sur les échanges, ni sur les enchères quand elles sont ouvertes.' },
  { key: 'cool.edition', mode: 'cool', kind: 'bonus', icon: '❄️', label: 'Édition Givrée', desc: 'Les cartes des boosters peuvent sortir en édition limitée Givrée.' },
  { key: 'cool.wishbox', mode: 'cool', kind: 'extra', icon: '🎀', label: 'Boîte à souhaits', desc: 'Une fois par semaine, choisir une carte de sa liste de souhaits : elle tombe forcément dans un des 10 prochains boosters.', isNew: true },
  { key: 'cool.freeRepair', mode: 'cool', kind: 'extra', icon: '🧰', label: 'Atelier gratuit', desc: 'Une restauration par jour : un exemplaire gagne un cran d’état, sans poussières ni exemplaire sacrifié.', isNew: true },
  { key: 'cool.secondChance', mode: 'cool', kind: 'extra', icon: '🔁', label: 'Seconde chance', desc: 'Une fois par jour, relancer une carte de sa dernière ouverture (même rareté, même finition, même état).', isNew: true },
  { key: 'cool.dinoHoliday', mode: 'cool', kind: 'extra', icon: '🏖️', label: 'Vacances des dinos', desc: 'Les dinos ne perdent ni faim ni humeur, et pondent deux fois plus vite.', isNew: true },
  { key: 'cool.cozyPack', mode: 'cool', kind: 'bonus', icon: '🧸', label: 'Booster douillet', desc: 'Une fois par jour, les doublons d’un booster deviennent des cartes manquantes de la même rareté, tant qu’il en reste dans l’extension.', isNew: true },
  { key: 'cool.iceCard', mode: 'cool', kind: 'extra', icon: '🧊', label: 'Carte sous la glace', desc: 'Une carte qui te manque, prise dans la glace chaque semaine : chaque booster ouvert la dégèle un peu, puis elle est à toi.', isNew: true },
  { key: 'cool.boosterWeather', mode: 'cool', kind: 'bonus', icon: '🌨️', label: 'Météo des boosters', desc: 'Chaque jour, une extension passe sous la neige : ses cartes ont plus de chances de sortir en édition Givrée.', isNew: true },
  { key: 'cool.freezer', mode: 'cool', kind: 'extra', icon: '🥶', label: 'Congélateur', desc: 'Mets 3 doublons au frais : 3 jours plus tard, l’un d’eux ressort en édition Givrée et tu gardes les deux autres.', isNew: true },
  { key: 'cool.wax', mode: 'cool', kind: 'extra', icon: '🕯️', label: 'Cire de soin', desc: 'Un exemplaire choisi gagne un cran d’état par semaine, jusqu’au Parfait état.', isNew: true },
  { key: 'cool.snowglobe', mode: 'cool', kind: 'extra', icon: '🔮', label: 'Boule à neige', desc: 'Enferme une de tes cartes dans une boule à neige animée, exposée sur ton profil.', isNew: true },
  { key: 'cool.iceFishing', mode: 'cool', kind: 'extra', icon: '🎣', label: 'Pêche sur glace', desc: 'Suis l’ombre sous la glace et devine où elle va remonter : cinq poissons polaires à découvrir, sans dépenser un ver.', isNew: true },
  { key: 'cool.crystalCave', mode: 'cool', kind: 'extra', icon: '💎', label: 'Grotte de cristal', desc: 'Une grille par jour, sans énergie, où chaque case cache quelque chose.', isNew: true },
  { key: 'cool.mammoth', mode: 'cool', kind: 'extra', icon: '🦣', label: 'Mammouth congelé', desc: 'Un fossile géant par semaine, dégagé par tout le serveur : chaque case creusée à la fouille compte.', isNew: true },
  { key: 'cool.winterGreenhouse', mode: 'cool', kind: 'extra', icon: '🪴', label: 'Serre d’hiver', desc: 'Une parcelle de plus au jardin : des fleurs de givre, pour deux recettes et le chocolat chaud.', isNew: true },
  { key: 'cool.hotChocolate', mode: 'cool', kind: 'extra', icon: '☕', label: 'Chocolat chaud', desc: 'Une tasse par jour : une heure du bonus de ton choix.', isNew: true },
  { key: 'cool.noFailCook', mode: 'cool', kind: 'bonus', icon: '🍲', label: 'Cuisson sans échec', desc: 'Un plat raté ou inconnu devient une soupe du jour, qui donne un vrai bonus.', isNew: true },
  { key: 'cool.iceRink', mode: 'cool', kind: 'extra', icon: '⛸️', label: 'Patinoire des dinos', desc: 'Une course tranquille par jour : tous les dinos gagnent quelque chose, même le dernier.', isNew: true },
  { key: 'cool.nursery', mode: 'cool', kind: 'extra', icon: '🥚', label: 'Nurserie', desc: 'Couve chaque jour l’œuf d’un autre joueur : il éclot plus tôt, et vous êtes récompensés tous les deux.', isNew: true },
  { key: 'cool.pajama', mode: 'cool', kind: 'extra', icon: '🌙', label: 'Soirée pyjama', desc: 'Le soir, réunis tes compagnons pour la nuit : affection et souvenir au réveil.', isNew: true },
  { key: 'cool.knitwear', mode: 'cool', kind: 'extra', icon: '🧶', label: 'Pulls tricotés', desc: 'Ramasse de la laine chaque jour et tricote un pull d’hiver pour chacun de tes compagnons.', isNew: true },
  { key: 'cool.oneButton', mode: 'cool', kind: 'extra', icon: '🛋️', label: 'Journée sans pression', desc: 'Un seul bouton à l’accueil récupère toutes tes récompenses prêtes.', isNew: true },
  { key: 'cool.fireside', mode: 'cool', kind: 'extra', icon: '🔥', label: 'Coin du feu', desc: 'Une page calme : une cheminée, son crépitement et tes plus belles cartes en diaporama.', isNew: true },
  { key: 'cool.aurora', mode: 'cool', kind: 'extra', icon: '🌌', label: 'Aurore boréale', desc: 'Certains soirs, le ciel du site s’illumine, avec un cadeau pour ceux qui passent.', isNew: true },
  // ------------------------------------------------------------------ Chill
  { key: 'chill.luckyHours', mode: 'chill', kind: 'bonus', icon: '🍀', label: 'Deux heures de chance', desc: 'Deux heures de chance par jour au lieu d’une.' },
  { key: 'chill.weekendPity', mode: 'chill', kind: 'bonus', icon: '🎯', label: 'Pity du week-end', desc: 'Le pity avance deux fois plus vite le samedi et le dimanche.' },
  { key: 'chill.wednesdayMarket', mode: 'chill', kind: 'bonus', icon: '☀️', label: 'Marché du mercredi', desc: 'Le marché du dimanche ouvre aussi le mercredi.' },
  { key: 'chill.fourthChallenge', mode: 'chill', kind: 'bonus', icon: '🎯', label: '4e défi', desc: 'Un 4e défi de la semaine, et des fragments de booster en plus.' },
  { key: 'chill.luckyDupe', mode: 'chill', kind: 'bonus', icon: '🍀', label: 'Doublon porte-bonheur', desc: 'Un doublon sur dix devient une carte qui te manque.' },
  { key: 'chill.edition', mode: 'chill', kind: 'bonus', icon: '🌺', label: 'Édition Tropicale', desc: 'Les cartes des boosters peuvent sortir en édition limitée Tropicale.' },
  { key: 'chill.happyHour', mode: 'chill', kind: 'extra', icon: '🍹', label: 'Happy hour', desc: 'Chaque jour de 18 h à 19 h : boutique et boosters de la boutique à -30 %.', isNew: true },
  { key: 'chill.sharedGarden', mode: 'chill', kind: 'extra', icon: '🌻', label: 'Jardin partagé', desc: 'Une parcelle commune que tout le monde arrose ; à maturité, la récolte est partagée selon la participation.', isNew: true },
  { key: 'chill.dinoWalk', mode: 'chill', kind: 'extra', icon: '🦕', label: 'Balade du dino', desc: 'Une fois par jour et par dino : une promenade d’une heure qui rapporte des trouvailles et de la bonne humeur.', isNew: true },
  { key: 'chill.nap', mode: 'chill', kind: 'extra', icon: '🛌', label: 'Sieste au hamac', desc: 'Une fois par jour : ne rien faire pendant 2 h rapporte des vers et des poussières. Jouer entre-temps te réveille.', isNew: true },
  { key: 'chill.sunset', mode: 'chill', kind: 'extra', icon: '🌅', label: 'Coucher de soleil', desc: 'Chaque soir vers 21 h : le ciel du site se réchauffe un quart d’heure, avec un cadeau pour ceux qui passent à ce moment-là.', isNew: true },
  { key: 'chill.postcard', mode: 'chill', kind: 'extra', icon: '💌', label: 'Carte postale', desc: 'Une fois par jour : envoyer une carte de sa collection à un ami, qui reçoit un petit cadeau. La carte n’est pas donnée. Publiable sur Discord.', isNew: true },
  { key: 'chill.beachFishing', mode: 'chill', kind: 'extra', icon: '🐠', label: 'Pêche sans appât', desc: 'Une partie par jour au bord de l’eau, sans ver et sans prise vide, avec des poissons exotiques et leur carnet.', isNew: true },
  { key: 'chill.cocktails', mode: 'chill', kind: 'extra', icon: '🍹', label: 'Bar de plage', desc: 'Des cocktails à la cuisine, à base de fruits exotiques : un bonus d’une heure.', isNew: true },
  { key: 'chill.petHoliday', mode: 'chill', kind: 'bonus', icon: '🏖️', label: 'Transat des compagnons', desc: 'L’affection gagnée en s’occupant de ses compagnons est doublée, et une photo souvenir rapporte des poussières une fois par jour.', isNew: true },
  { key: 'chill.tropicalSeed', mode: 'chill', kind: 'extra', icon: '🥭', label: 'Graine tropicale', desc: 'Une graine exotique, lente à pousser, qui donne des fruits pour le bar de plage et parfois un appât doré.', isNew: true },
  { key: 'chill.beachDig', mode: 'chill', kind: 'extra', icon: '🏴‍☠️', label: 'Fouille de plage', desc: 'Chaque jour, une petite grille de sable sans énergie : 5 coups de pelle pour trouver le coffre du pirate.', isNew: true },
  { key: 'chill.apero', mode: 'chill', kind: 'extra', icon: '🥂', label: 'Apéro du serveur', desc: 'Quand assez de joueurs passent dans la même heure, chacun reçoit des poussières (une fois par jour).', isNew: true },
  { key: 'chill.passport', mode: 'chill', kind: 'extra', icon: '🛂', label: 'Passeport de vacances', desc: 'Un tampon par activité différente et par jour. Carnet complet : un titre et un cadre exclusifs.', isNew: true },
  { key: 'chill.sunbath', mode: 'chill', kind: 'extra', icon: '☀️', label: 'Doublons au soleil', desc: 'Laisser bronzer un doublon 24 h : il peut gagner un cran d’état, jamais en perdre.', isNew: true },
  { key: 'chill.tides', mode: 'chill', kind: 'bonus', icon: '🌊', label: 'Marées', desc: 'Marée haute : les poissons exotiques rares mordent plus. Marée basse : des coquillages à chaque lancer au lagon.', isNew: true },
  { key: 'chill.sandcastle', mode: 'chill', kind: 'extra', icon: '🏰', label: 'Château de sable', desc: 'Le sable de la fouille de plage bâtit ton château : 6 étages à récompenses, remis à zéro chaque mois.', isNew: true },
  { key: 'chill.seaLore', mode: 'chill', kind: 'extra', icon: '📜', label: 'Bibliothèque engloutie', desc: 'Des fragments de tablettes marines au lagon, à la plage et en promenade : 12 fragments racontent une histoire.', isNew: true },
  { key: 'chill.beachWalk', mode: 'chill', kind: 'extra', icon: '🏖️', label: 'Promenade à la plage', desc: 'Un nouveau lieu de promenade, préféré de Moka : coquillages, fruits exotiques, poissons et fragments.', isNew: true },
  { key: 'chill.sharedCastle', mode: 'chill', kind: 'extra', icon: '🏯', label: 'Château de sable commun', desc: 'Tout le monde y apporte son sable : 5 étages par semaine, chaque étage récompense ceux qui ont participé.', isNew: true },
  { key: 'chill.friends', mode: 'chill', kind: 'extra', icon: '🤝', label: 'Amis', desc: 'Une liste d’amis sur ton profil, proposés en premier pour les cartes postales.', isNew: true },
  { key: 'chill.vacationCosmetics', mode: 'chill', kind: 'bonus', icon: '🎖️', label: 'Titres de vacances', desc: 'Des titres et un cadre gagnés en jouant aux vacances : pirate des plages, maître du bar, bâtisseur de sable.', isNew: true },
  { key: 'chill.vacationShop', mode: 'chill', kind: 'extra', icon: '🛍️', label: 'Kiosque de la plage', desc: 'Des cadres, couleurs et titres de vacances en vente sur ton profil (et en boutique quand elle est ouverte).', isNew: true },
  { key: 'chill.exoticBook', mode: 'chill', kind: 'extra', icon: '📔', label: 'Carnet exotique', desc: 'Poissons exotiques, coquillages et fragments engloutis : chaque carnet complet donne une récompense.', isNew: true },
  // ------------------------------------------------------------------ Medium
  { key: 'medium.bet', mode: 'medium', kind: 'extra', icon: '🎲', label: 'Pari du booster', desc: 'Miser des poussières à l’ouverture : triplées si une épique (ou mieux) sort.' },
  { key: 'medium.contract', mode: 'medium', kind: 'extra', icon: '📜', label: 'Contrat de la semaine', desc: 'Un objectif personnel par semaine, un booster à la clé.' },
  { key: 'medium.edge', mode: 'medium', kind: 'extra', icon: '⚔️', label: 'Booster à double tranchant', desc: '3 cartes seulement, mais une rare ou mieux garantie.' },
  { key: 'medium.luckyOpen', mode: 'medium', kind: 'bonus', icon: '🍀', label: 'Coup de chance du jour', desc: 'Un booster par jour, au hasard, a ses chances de finition doublées.' },
  { key: 'medium.edition', mode: 'medium', kind: 'bonus', icon: '🔷', label: 'Édition Prismatique', desc: 'Les cartes des boosters peuvent sortir en édition limitée Prismatique.' },
  { key: 'medium.stock', mode: 'medium', kind: 'extra', icon: '📊', label: 'Bourse des cartes', desc: 'Le prix de décraft et de craft d’une carte suit sa rareté réelle sur le serveur : moins il y en a, plus elle vaut (de ×0,7 à ×1,6).', isNew: true },
  { key: 'medium.draft', mode: 'medium', kind: 'extra', icon: '🃏', label: 'Draft', desc: 'Jusqu’à 4 joueurs misent un booster chacun ; les cartes sont étalées au centre et chacun pioche à son tour.', isNew: true },
  { key: 'medium.questChain', mode: 'medium', kind: 'extra', icon: '🗺️', label: 'Quête en chaîne', desc: 'Une petite histoire par semaine en 5 étapes à travers les jeux ; chaque étape récompense, la dernière beaucoup.', isNew: true },
  // ------------------------------------------------------------------ Hard
  { key: 'hard.wear', mode: 'hard', kind: 'malus', icon: '🧽', label: 'Usure des doublons', desc: 'Un doublon peut perdre un cran d’état chaque jour (sauf sous un parapluie).' },
  { key: 'hard.forge', mode: 'hard', kind: 'malus', icon: '🔥', label: 'Finitions forgées', desc: 'Une finition spéciale sur quatre retombe en normale, mais les arc-en-ciel sont « forgées dans les flammes ».' },
  { key: 'hard.bossEnraged', mode: 'hard', kind: 'malus', icon: '👹', label: 'Boss enragé', desc: 'Boss 2× plus résistant, récompense ×3.' },
  { key: 'hard.blackMarket', mode: 'hard', kind: 'malus', icon: '🌋', label: 'Marché noir brûlant', desc: 'Offres du marché noir plus rares et plus courtes.' },
  { key: 'hard.luxuryTax', mode: 'hard', kind: 'malus', icon: '💸', label: 'Taxe de luxe', desc: 'Les plus riches paient plus de taxe, redistribuée chaque lundi aux joueurs actifs.' },
  { key: 'hard.survival', mode: 'hard', kind: 'bonus', icon: '🏆', label: 'Succès de survie', desc: 'Titre et cadres exclusifs (légendaire en Hard, 7 jours en Hard).' },
  { key: 'hard.leaderboard', mode: 'hard', kind: 'bonus', icon: '🥇', label: 'Classement Hard', desc: 'Points gagnés seulement pendant la période Hard, remis à zéro à chaque passage.' },
  { key: 'hard.edition', mode: 'hard', kind: 'bonus', icon: '🔥', label: 'Édition Braise', desc: 'Les cartes des boosters peuvent sortir en édition limitée Braise.' },
  { key: 'hard.ironman', mode: 'hard', kind: 'extra', icon: '🛡️', label: 'Ironman', desc: 'S’engager (dans les 48 premières heures) à ne rien décrafter de toute la période Hard : titre, cadre et 5 boosters si l’on tient.', isNew: true },
  { key: 'hard.bounty', mode: 'hard', kind: 'extra', icon: '💰', label: 'Primes de chasse', desc: 'Une prime sur une carte épique ou mieux : le premier qui en livre un exemplaire remporte 4 boosters et 500 poussières.', isNew: true },
  { key: 'hard.cursed', mode: 'hard', kind: 'malus', icon: '🕯️', label: 'Cartes maudites', desc: '5 % des cartes tirées sont maudites : les purifier sous 48 h (poussières), sinon elles perdent un cran d’état.', isNew: true },
  { key: 'hard.theft', mode: 'hard', kind: 'extra', icon: '🦹', label: 'Larcin', desc: 'Une clé pour tenter (35 %) de voler un doublon non protégé à un joueur ; 3 tentatives par jour. Assurance, coffre, ★ et éditions protègent.', isNew: true },
  { key: 'hard.storms', mode: 'hard', kind: 'malus', icon: '⛈️', label: 'Tempêtes', desc: 'Certains jours, une tempête ferme la pêche ou la fouille pendant 3 h (annoncée 2 h avant).', isNew: true },
  // ------------------------------------------------------------------ Chaos
  { key: 'chaos.dailyRule', mode: 'chaos', kind: 'extra', icon: '👾', label: 'Règle du jour', desc: 'Chaque jour une règle surprise (pêche à moitié prix, doublons ×2, marché noir fermé…).' },
  { key: 'chaos.edition', mode: 'chaos', kind: 'bonus', icon: '👾', label: 'Édition Glitch', desc: 'Les cartes des boosters peuvent sortir en édition limitée Glitch.' },
  { key: 'chaos.vote', mode: 'chaos', kind: 'extra', icon: '🗳️', label: 'Règle votée', desc: 'Les joueurs votent la règle de demain parmi 3 tirées au hasard (sinon le hasard décide).', isNew: true },
  { key: 'chaos.mutants', mode: 'chaos', kind: 'extra', icon: '🧬', label: 'Cartes mutantes', desc: '10 % des cartes tirées muteront dans les 24 h : finition ou état qui change, en mieux ou en pire.', isNew: true },
  { key: 'chaos.glitchPack', mode: 'chaos', kind: 'extra', icon: '📦', label: 'Boosters glitchés', desc: 'Un booster sur cinq bugue : une carte hors-série en plus, de n’importe quelle extension, en édition Glitch.', isNew: true },
  { key: 'chaos.unstable', mode: 'chaos', kind: 'extra', icon: '🌀', label: 'Carte instable', desc: 'Une carte Glitch offerte par période Chaos, dont l’image et la finition changent chaque jour (figée à la fin du Chaos).', isNew: true },
  { key: 'chaos.bugs', mode: 'chaos', kind: 'extra', icon: '🐛', label: 'Chasse aux bugs', desc: 'Des « bugs » volontaires se cachent dans l’interface (bouton qui fuit, texte à l’envers…) : les trouver rapporte des poussières.', isNew: true },
  // Exclusivites du 29 novembre 2026 (modex.js).
  { key: 'hard.descent', mode: 'hard', kind: 'extra', icon: '⛏️', label: 'Descente sans retour', desc: 'Une fouille par jour : chaque palier plus bas grossit le butin (poussières, minéraux, boosters), un éboulement fait tout perdre. Remonte à temps !', isNew: true },
  { key: 'hard.mercenary', mode: 'hard', kind: 'extra', icon: '🗡️', label: 'Contrats de mercenaire', desc: 'Des missions de 12 h pour les compagnons (niveau 10) : butin doublé et une pierre de braise, mais un risque de rentrer blessé (24 h sans travailler).', isNew: true },
  { key: 'hard.wager', mode: 'hard', kind: 'extra', icon: '🎲', label: 'Pari du survivant', desc: 'Dans les 3 premiers jours, mise jusqu’à 5 boosters sur ton assiduité : ouvre un booster chaque jour jusqu’à la fin du Hard et récupère le double.', isNew: true },
  { key: 'hard.auction', mode: 'hard', kind: 'extra', icon: '🔨', label: 'Enchère à l’aveugle', desc: 'Chaque semaine, une carte Braise arc-en-ciel en parfait état : mises cachées en poussières, le plus offrant l’emporte, les autres sont remboursés.', isNew: true },
  { key: 'hard.raids', mode: 'hard', kind: 'malus', icon: '🦖', label: 'Raids sur l’enclos', desc: 'Un raptor attaque l’enclos une fois par jour : des dinos heureux et une mangeoire pleine le repoussent (pierre de braise), sinon il vole de la nourriture.', isNew: true },
  { key: 'hard.rations', mode: 'hard', kind: 'extra', icon: '🥫', label: 'Rations de survie', desc: 'Une ration par jour (légumes, herbes, champignon) : 24 h à l’abri de l’usure des doublons et des malédictions.', isNew: true },
  { key: 'hard.duel', mode: 'hard', kind: 'extra', icon: '⚔️', label: 'Duel de la semaine', desc: 'Un adversaire de niveau proche : le plus de points en cartes obtenues dans la semaine gagne un booster et une pierre de braise.', isNew: true },
  { key: 'hard.amulet', mode: 'hard', kind: 'bonus', icon: '🔥', label: 'Amulette de braise', desc: 'Sertis tes pierres de braise (5 au plus) : chacune donne +1 % qu’une carte normale sorte en Holo, pour toujours.', isNew: true },
  { key: 'hard.track', mode: 'hard', kind: 'extra', icon: '🏁', label: 'Piste Survivant', desc: '10 défis de la période Hard (descente, raids, duel, rations…) : poussières, boosters, pierres et un titre de braise.', isNew: true },
  { key: 'hard.wanted', mode: 'hard', kind: 'extra', icon: '🎯', label: 'Avis de recherche', desc: 'Le premier du classement Hard est recherché : +15 % de réussite au larcin contre lui. S’il tient la semaine sans être volé : titre « Intouchable ».', isNew: true },
  // Deuxieme vague Hard du 1er decembre 2026 (hardplus.js) : le Hard a gagne le vote.
  { key: 'hard.lives', mode: 'hard', kind: 'malus', icon: '🩸', label: 'Trois vies', desc: 'Trois vies pour tout le Hard : un éboulement, un raid perdu, une carte volée ou une malédiction échue en coûtent une (une par jour au plus). Chaque vie gardée à la fin rapporte un booster.', isNew: true },
  { key: 'hard.oath', mode: 'hard', kind: 'extra', icon: '📜', label: 'Serment du jour', desc: 'Chaque jour, trois serments au choix (ouvrir 5 boosters, pêcher 8 fois…) : mise des poussières, tiens parole avant minuit et récupère le triple.', isNew: true },
  { key: 'hard.emberPack', mode: 'hard', kind: 'extra', icon: '🔥', label: 'Booster de braise', desc: 'Un jeton booster et une pierre de braise : 3 cartes rares ou mieux, chacune avec une chance de sortir en édition Braise.', isNew: true },
  { key: 'hard.rush', mode: 'hard', kind: 'bonus', icon: '⏱️', label: 'Heure de la ruée', desc: 'Une heure par jour, annoncée une heure avant : chaque booster ouvert donne une carte de plus.', isNew: true },
  { key: 'hard.monster', mode: 'hard', kind: 'extra', icon: '🐙', label: 'Monstre des profondeurs', desc: 'Une fois par jour à la pêche : tire ou donne du mou. Trop de tension et la ligne casse, trop de mou et il s’échappe. Au bout : poussières, pierre de braise et peut-être un booster.', isNew: true },
  { key: 'hard.pests', mode: 'hard', kind: 'malus', icon: '🐛', label: 'Nuisibles du jardin', desc: 'Chaque jour, une bestiole s’invite au jardin : écrase-la dans les 2 h (récompense), sinon elle dévore une partie du garde-manger.', isNew: true },
  { key: 'hard.banquet', mode: 'hard', kind: 'extra', icon: '🍗', label: 'Banquet du survivant', desc: 'Une grande recette par semaine (légumes, herbes, champignons, poissons, miel) : 2 boosters, 2 pierres de braise et des poussières.', isNew: true },
  { key: 'hard.perish', mode: 'hard', kind: 'malus', icon: '🧂', label: 'Denrées périssables', desc: 'Chaque jour, le surplus du garde-manger au-delà de 40 par sorte s’abîme en partie. Cuisine tes réserves !', isNew: true },
  { key: 'hard.arena', mode: 'hard', kind: 'extra', icon: '🏟️', label: 'Arène des dinos', desc: 'Un combat par jour contre l’enclos d’un autre joueur : des dinos heureux et nombreux gagnent une pierre de braise, une défaite coûte des frais de soins.', isNew: true },
  { key: 'hard.sarcophagus', mode: 'hard', kind: 'extra', icon: '⚱️', label: 'Sarcophage maudit', desc: 'Une clé par jour à l’archéologie : trésor (poussières, minéral, pierre de braise) ou malédiction sur un de tes doublons.', isNew: true },
  { key: 'hard.ashTrail', mode: 'hard', kind: 'extra', icon: '🌋', label: 'Col des cendres', desc: 'Un nouveau lieu de promenade : minéraux, vers blancs, poussières et parfois une pierre de braise.', isNew: true },
  { key: 'hard.furnace', mode: 'hard', kind: 'extra', icon: '⚒️', label: 'Fournaise', desc: 'Jette un doublon au feu (3 par jour) : 40 % de chance qu’il en ressorte une carte de la rareté au-dessus, sinon il part en cendres.', isNew: true },
  { key: 'hard.temper', mode: 'hard', kind: 'extra', icon: '🗡️', label: 'Trempe', desc: 'Une fois par jour, tremper une carte : gagne un cran d’état et ne s’use plus jamais… ou se fend et en perd un.', isNew: true },
  { key: 'hard.guard', mode: 'hard', kind: 'extra', icon: '🐕', label: 'Garde de nuit', desc: 'Un compagnon veille sur ta collection pendant 24 h : les larcins contre toi réussissent 15 % moins souvent.', isNew: true },
  { key: 'hard.smuggler', mode: 'hard', kind: 'extra', icon: '🕶️', label: 'Contrebandier', desc: 'Trois offres louches par jour à la boutique (boosters, clés, pierres de braise) : bon prix, mais une chance sur cinq que la marchandise soit saisie.', isNew: true },
  { key: 'hard.rampart', mode: 'hard', kind: 'extra', icon: '🏰', label: 'Rempart commun', desc: 'Tout le serveur renforce le rempart avec des poussières et des pierres de braise. Le dimanche soir, la horde attaque : tenu, les défenseurs gagnent ; percé, le village est pillé.', isNew: true },
  { key: 'hard.lastStanding', mode: 'hard', kind: 'extra', icon: '👑', label: 'Dernier debout', desc: 'Inscription lundi et mardi ; du mercredi au dimanche, celui qui obtient le moins de points en cartes dans la journée est éliminé. Les survivants se partagent la cagnotte.', isNew: true },
  { key: 'hard.scars', mode: 'hard', kind: 'bonus', icon: '🪦', label: 'Carnet de survie', desc: 'Tes exploits du Hard sur ton profil (monstres, arène, fournaise, rempart…) : trois titres à paliers, gardés pour toujours.', isNew: true },
  { key: 'hard.thiefNight', mode: 'hard', kind: 'malus', icon: '🌑', label: 'Nuit des voleurs', desc: 'De 22 h à 6 h, les larcins réussissent 10 % plus souvent et rapportent des poussières en plus. Range tes doublons avant d’aller dormir !', isNew: true },
  { key: 'hard.trap', mode: 'hard', kind: 'extra', icon: '🪤', label: 'Piège à voleur', desc: 'Une pierre de braise arme un piège dans ton coffre pour 3 jours : le prochain larcin contre toi échoue et le voleur te paie une amende.', isNew: true },
  { key: 'chaos.swap', mode: 'chaos', kind: 'extra', icon: '🎰', label: 'Roulette d’échange', desc: 'Une fois par jour, mets un doublon en jeu : il s’échange contre le doublon d’un autre joueur, au hasard.', isNew: true },
  { key: 'chaos.upsideDown', mode: 'chaos', kind: 'bonus', icon: '🙃', label: 'Monde à l’envers', desc: 'Parfois, un booster se retourne : ses raretés s’inversent (les communes deviennent légendaires…).', isNew: true },
  { key: 'chaos.jobSwap', mode: 'chaos', kind: 'extra', icon: '🔄', label: 'Métiers échangés', desc: 'Chaque jour, deux compagnons échangent leur travail : leurs trouvailles viennent du lieu préféré de l’autre.', isNew: true },
  { key: 'chaos.chimera', mode: 'chaos', kind: 'extra', icon: '🧪', label: 'Fusion chimère', desc: 'Fusionne deux doublons en une chimère (images et noms mêlés) pour ta galerie : 12 places.', isNew: true },
  { key: 'chaos.mutantEggs', mode: 'chaos', kind: 'bonus', icon: '🥚', label: 'Œufs mutants', desc: 'Les œufs pondus pendant le Chaos donnent des dinos glitchés.', isNew: true },
  { key: 'chaos.absurdCooking', mode: 'chaos', kind: 'bonus', icon: '👾', label: 'Cuisine absurde', desc: 'Une marmite inconnue peut donner un Plat glitché : un bonus fort, au hasard.', isNew: true },
  { key: 'chaos.clock', mode: 'chaos', kind: 'extra', icon: '🕰️', label: 'Horloge détraquée', desc: 'Chaque heure, le jardin et les œufs de dinos vont deux fois plus vite… ou moins vite. Plante au bon moment !', isNew: true },
  { key: 'chaos.ghostCard', mode: 'chaos', kind: 'extra', icon: '👻', label: 'Carte fantôme', desc: 'Une carte se dévoile à mesure que le serveur ouvre des boosters : tous ceux qui ont participé la reçoivent en Glitch.', isNew: true },
  { key: 'chaos.trap404', mode: 'chaos', kind: 'extra', icon: '📡', label: 'Transmissions corrompues', desc: 'La page d’erreur cache parfois un booster égaré, et un code corrompu se glisse chaque jour dans le fil d’actu.', isNew: true },
  { key: 'chaos.mutationVote', mode: 'chaos', kind: 'extra', icon: '🧬', label: 'Mutation votée', desc: 'Votez pour la carte qui mute demain : elle sort en édition Glitch toute la journée.', isNew: true },
];
// Ou jouer chaque regle dans le jeu (page Mode du moment : bouton « Y aller »).
const RULE_URLS = {
  'cool.hug': 'index.html#fraicheur', 'cool.fishNoEmpty': 'jeux.html#peche', 'cool.decraftUndo': 'collection.html#decrafter', 'cool.dogTwice': 'jeux.html#fouille', 'cool.magicGarden': 'jeux.html#jardin', 'cool.noTax': 'trade.html', 'cool.edition': 'ouverture.html',
  'cool.wishbox': 'collection.html#classeur', 'cool.freeRepair': 'collection.html#qualite', 'cool.secondChance': 'ouverture.html', 'cool.dinoHoliday': 'jeux.html#dinos',
  'cool.cozyPack': 'ouverture.html', 'cool.iceCard': 'ouverture.html', 'cool.boosterWeather': 'ouverture.html', 'cool.freezer': 'collection.html#qualite', 'cool.wax': 'collection.html#qualite', 'cool.snowglobe': 'profile.html#boule',
  'cool.iceFishing': 'jeux.html#peche', 'cool.crystalCave': 'jeux.html#fouille', 'cool.mammoth': 'jeux.html#fouille', 'cool.winterGreenhouse': 'jeux.html#jardin', 'cool.hotChocolate': 'jeux.html#cuisine', 'cool.noFailCook': 'jeux.html#cuisine',
  'cool.iceRink': 'jeux.html#dinos', 'cool.nursery': 'jeux.html#dinos', 'cool.pajama': 'compagnons.html', 'cool.knitwear': 'compagnons.html', 'cool.oneButton': 'index.html#fraicheur', 'cool.fireside': 'feu.html', 'cool.aurora': 'index.html#fraicheur',
  'chill.happyHour': 'boutique.html', 'chill.sharedGarden': 'mode.html#md-garden', 'chill.dinoWalk': 'jeux.html#dinos', 'chill.fourthChallenge': 'index.html#defis',
  'chill.nap': 'index.html#vacances', 'chill.sunset': 'index.html#vacances', 'chill.postcard': 'collection.html#classeur', 'chill.beachFishing': 'jeux.html#peche',
  'chill.cocktails': 'jeux.html#cuisine', 'chill.petHoliday': 'jeux.html#jardin', 'chill.tropicalSeed': 'jeux.html#jardin', 'chill.beachDig': 'jeux.html#fouille',
  'chill.apero': 'communaute.html#ensemble', 'chill.passport': 'profile.html#vacances', 'chill.sunbath': 'collection.html#qualite', 'chill.tides': 'jeux.html#peche',
  'chill.sandcastle': 'jeux.html#fouille', 'chill.seaLore': 'jeux.html#archeologie', 'chill.beachWalk': 'jeux.html#promenade', 'chill.sharedCastle': 'communaute.html#ensemble',
  'chill.friends': 'profile.html#amis', 'chill.vacationCosmetics': 'profile.html#vacances', 'chill.exoticBook': 'profile.html#carnet', 'chill.vacationShop': 'profile.html#kiosque',
  'medium.bet': 'ouverture.html', 'medium.edge': 'ouverture.html', 'medium.contract': 'boutique.html', 'medium.stock': 'mode.html#md-stock', 'medium.draft': 'mode.html#md-draft', 'medium.questChain': 'mode.html#md-quest',
  'hard.ironman': 'collection.html#decrafter', 'hard.bounty': 'communaute.html#metiers', 'hard.cursed': 'collection.html#qualite', 'hard.theft': 'communaute.html#metiers', 'hard.leaderboard': 'communaute.html#metiers', 'hard.storms': 'index.html#survie',
  'chaos.vote': 'mode.html#md-vote', 'chaos.unstable': 'mode.html#md-unstable', 'chaos.bugs': 'mode.html#md-bugs',
  'hard.descent': 'jeux.html#fouille', 'hard.mercenary': 'compagnons.html', 'hard.wager': 'ouverture.html', 'hard.auction': 'communaute.html#encheres', 'hard.raids': 'jeux.html#dinos', 'hard.rations': 'jeux.html#cuisine', 'hard.duel': 'communaute.html#metiers', 'hard.amulet': 'ouverture.html', 'hard.track': 'index.html#survie', 'hard.wanted': 'communaute.html#metiers',
  'hard.lives': 'index.html#survie', 'hard.oath': 'index.html#survie', 'hard.emberPack': 'ouverture.html', 'hard.rush': 'ouverture.html', 'hard.monster': 'jeux.html#peche', 'hard.pests': 'jeux.html#jardin', 'hard.banquet': 'jeux.html#cuisine', 'hard.perish': 'jeux.html#cuisine', 'hard.arena': 'jeux.html#dinos', 'hard.sarcophagus': 'jeux.html#archeologie',
  'hard.ashTrail': 'jeux.html#promenade', 'hard.furnace': 'collection.html#decrafter', 'hard.temper': 'collection.html#qualite', 'hard.guard': 'compagnons.html', 'hard.smuggler': 'boutique.html', 'hard.rampart': 'communaute.html#ensemble', 'hard.lastStanding': 'communaute.html#metiers', 'hard.scars': 'profile.html#survie', 'hard.thiefNight': 'communaute.html#metiers', 'hard.trap': 'coffre.html',
  'chaos.swap': 'mode.html#mx-swap', 'chaos.jobSwap': 'mode.html#mx-job', 'chaos.chimera': 'mode.html#mx-chimera', 'chaos.mutantEggs': 'jeux.html#dinos', 'chaos.absurdCooking': 'jeux.html#cuisine', 'chaos.clock': 'mode.html#mx-clock', 'chaos.ghostCard': 'mode.html#mx-ghost', 'chaos.trap404': 'mode.html#mx-trap', 'chaos.mutationVote': 'mode.html#mx-mutation'
};
for (const r of RULES) if (RULE_URLS[r.key]) r.url = RULE_URLS[r.key];
export const RULE = Object.fromEntries(RULES.map((r) => [r.key, r]));
// Ce qu'une regle demande d'ouvert pour etre jouable (2027-01-01) : une
// fonctionnalite de la matrice par mode (features.js) ou un reglage general.
// Sert a prevenir l'admin (« Fermé dans ce mode » contre une regle active) et a
// ne pas annoncer aux joueurs une exclusivite qu'ils ne peuvent pas jouer.
const NEEDS = {
  fishing: ['cool.fishNoEmpty', 'cool.iceFishing', 'chill.beachFishing', 'chill.tides', 'hard.monster'],
  dig: ['cool.dogTwice', 'cool.crystalCave', 'cool.mammoth', 'chill.beachDig', 'chill.sandcastle', 'hard.descent'],
  garden: ['cool.magicGarden', 'cool.winterGreenhouse', 'chill.tropicalSeed', 'hard.pests'],
  dinos: ['cool.dinoHoliday', 'cool.iceRink', 'cool.nursery', 'chill.dinoWalk', 'hard.raids', 'hard.arena', 'chaos.mutantEggs'],
  archeo: ['chill.seaLore', 'hard.sarcophagus'],
  trade: ['cool.noTax'],
  quality: ['cool.freeRepair', 'cool.freezer', 'cool.wax', 'chill.sunbath', 'hard.cursed', 'hard.temper'],
  auctions: ['hard.auction'],
  blackMarket: ['hard.blackMarket'],
  boss: ['hard.bossEnraged'],
  sundayMarket: ['chill.wednesdayMarket'],
  shop: ['chill.happyHour', 'medium.contract', 'hard.smuggler'],
  vault: ['hard.trap'],
  CookEnabled: ['cool.hotChocolate', 'cool.noFailCook', 'cool.winterGreenhouse', 'chill.cocktails', 'hard.rations', 'hard.banquet', 'hard.perish', 'chaos.absurdCooking'],
  CompanionsEnabled: ['cool.pajama', 'cool.knitwear', 'hard.mercenary', 'hard.guard'],
  WalkEnabled: ['chill.beachWalk', 'hard.ashTrail']
};
const needClosed = (store, need, mode, m = matrix(store)) => (REGISTRY[need] ? !setting(store, need) : (m[need] || []).includes(mode));
export const ruleBlocked = (store, key, mode = modeKeyOf(store)) => { const m = matrix(store); return Object.keys(NEEDS).some((k) => NEEDS[k].includes(key) && needClosed(store, k, mode, m)); };
// Regles actives d'un mode que rien ne permet de jouer, par fonctionnalite fermee.
export function ruleConflicts(store, mode) {
  const m = matrix(store);
  return Object.keys(NEEDS).filter((k) => needClosed(store, k, mode, m))
    .map((k) => { const f = featuresMod && featuresMod.FEATURES.find((x) => x.key === k); return { need: k, label: f ? f.label : (REGISTRY[k] || {}).label || k, icon: f ? f.icon : '⚙️', rules: NEEDS[k].map((x) => RULE[x]).filter((r) => r && activeIn(store, r, mode)).map((r) => `${r.icon} ${r.label}`) }; })
    .filter((c) => c.rules.length);
}
// Ouvre ce qui manque aux regles actives du mode (Admin > Difficultes).
function openNeeds(store, mode, discordId) {
  const list = ruleConflicts(store, mode).map((c) => c.need);
  const on = list.filter((k) => REGISTRY[k]);
  if (on.length) setSettings(store, Object.fromEntries(on.map((k) => [k, true])));
  const m = matrix(store), feats = list.filter((k) => !REGISTRY[k]);
  if (feats.length) featuresMod.routes['POST admin-mode-features']({ store, body: { discordId, action: 'set', matrix: Object.fromEntries(feats.map((k) => [k, m[k].filter((x) => x !== mode)])) } });
}

// ------------------------------------------------------------------ etat
// AppSettings 'mode-rules' = { off: [cles desactivees], also: { cle: [autres modes] } }.
// « also » (2026-11-02) : une regle joue aussi dans d'autres modes que le sien,
// activee a la main dans Admin > Difficultes (ex. tout le Chill en plus en Chaos).
let cache = { store: null, at: 0, off: null, also: null };
function ruleState(store) {
  const t = Date.now();
  if (cache.store === store && t - cache.at < 30000 && cache.off) return cache;
  const row = store.tables.has('AppSettings') ? store.getAll('AppSettings').find((r) => r.Key === KEY) : null;
  const v = parseJson(row && row.Value, {});
  const off = new Set((v.off || []).filter((k) => RULE[k]));
  const also = {};
  for (const [k, modes] of Object.entries(v.also || {})) if (RULE[k] && Array.isArray(modes)) also[k] = modes.filter((m) => MODES.includes(m) && m !== RULE[k].mode);
  cache = { store, at: t, off, also };
  return cache;
}
const offSet = (store) => ruleState(store).off;
const alsoOf = (store, key) => ruleState(store).also[key] || [];
function saveState(store, off, also) {
  const clean = Object.fromEntries(Object.entries(also).filter(([, m]) => m.length));
  const value = JSON.stringify({ off: [...off].sort(), also: clean });
  const row = store.getAll('AppSettings').find((r) => r.Key === KEY);
  if (row) store.update('AppSettings', row.id, { Value: value }); else store.create('AppSettings', { Key: KEY, Value: value });
  cache = { store: null, at: 0, off: null, also: null };
}
const saveOff = (store, off) => saveState(store, off, { ...ruleState(store).also });
export const modeKeyOf = (store) => (currentMode(store) || {}).key || 'medium';
export const ruleEnabled = (store, key) => !!RULE[key] && !offSet(store).has(key);
// La regle joue dans ce mode : le sien ou un mode ajoute a la main, et elle est active.
const activeIn = (store, r, mode) => !offSet(store).has(r.key) && (r.mode === mode || alsoOf(store, r.key).includes(mode));
// La regle joue maintenant.
export function ruleOn(store, key) {
  const r = RULE[key];
  return !!r && activeIn(store, r, modeKeyOf(store));
}
// Libelles des regles actives d'un mode (annonce du changement de mode).
export function modePerks(store, mode) {
  return RULES.filter((r) => activeIn(store, r, mode) && !ruleBlocked(store, r.key, mode)).map((r) => `${r.icon} ${r.label}`);
}

// ------------------------------------------------------------------ heure joyeuse (Chill)
export const HAPPY_FROM = 18, HAPPY_TO = 19, HAPPY_DISCOUNT = 0.3;
// Boutique fermee (Admin > Economie, ou le mode donne) : pas de happy hour a annoncer.
const shopClosed = (store, mode = null) => (mode ? (matrix(store).shop || []).includes(mode) : disabled(store).some((f) => f.key === 'shop'));
const happyHourOn = (store) => ruleOn(store, 'chill.happyHour') && !shopClosed(store);
export const happyHourNow = (store) => happyHourOn(store) && parisHour() >= HAPPY_FROM && parisHour() < HAPPY_TO;
export const happyFactor = (store) => (happyHourNow(store) ? 1 - HAPPY_DISCOUNT : 1);

// ------------------------------------------------------------------ vacances (Chill, vacation.js)
export const vacationCfg = (store) => ({ ...REGISTRY.ChillVacation.def, ...(setting(store, 'ChillVacation') || {}) });
export function sunsetState(store) {
  if (!ruleOn(store, 'chill.sunset')) return null;
  const c = vacationCfg(store);
  const hour = Number(c.sunsetHour) || 0, minutes = Math.min(60, Number(c.sunsetMinutes) || 0);
  return { hour, minutes, active: parisHour() === hour && new Date(Date.now()).getUTCMinutes() < minutes };
}

// ------------------------------------------------------------------ deuxieme vague du Cool (coolplus.js)
export const coolCfg = (store) => ({ ...REGISTRY.CoolPlus.def, ...(setting(store, 'CoolPlus') || {}) });
// Aurore boreale : un soir sur auroraEvery (tire du jour, le meme pour tous).
export function auroraState(store) {
  if (!ruleOn(store, 'cool.aurora')) return null;
  const c = coolCfg(store);
  const from = Number(c.auroraHour) || 0, to = Math.min(24, from + Math.max(1, Number(c.auroraHours) || 1));
  const tonight = hashOf('aurora:' + parisDay(0)) % Math.max(1, Math.floor(Number(c.auroraEvery)) || 1) === 0;
  return { tonight, from, to, active: tonight && parisHour() >= from && parisHour() < to };
}

// ------------------------------------------------------------------ tempetes (Hard)
// Une chance sur deux par jour ; fenetre de 3 h entre 9 h et 21 h ; pêche ou fouille.
function hashOf(s) { let h = 2166136261; for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0; return h; }
export function stormOf(day = parisDay(0)) {
  const h = hashOf('storm:' + day);
  if (h % 2) return null;
  // >>> : hashOf est un entier non signe ; avec >>, un jour sur deux tombait de nuit (GlitchTip #228).
  const from = 9 + ((h >>> 3) % 10);
  return { day, from, to: from + 3, feature: (h >> 7) % 2 ? 'fishing' : 'dig', label: (h >> 7) % 2 ? 'la pêche' : 'la fouille' };
}
// Tempete du jour si la regle joue : { ..., active, soon }.
export function stormState(store) {
  if (!ruleOn(store, 'hard.storms')) return null;
  const s = stormOf();
  if (!s) return null;
  const h = parisHour();
  return { ...s, active: h >= s.from && h < s.to, soon: h >= s.from - 2 && h < s.from, over: h >= s.to };
}
// Fonctionnalites fermees par une tempete en cours (features.js).
export function stormClosed(store) {
  const s = stormState(store);
  return s && s.active ? [s.feature] : [];
}

// ------------------------------------------------------------------ vues
// Reglages chiffres du mode (presets.js), avec les libelles du registre.
function presetSummary(mode) {
  const v = (PRESETS[mode] && PRESETS[mode].values) || {};
  return Object.entries(v).filter(([, val]) => typeof val !== 'object').map(([k, val]) => ({ key: k, label: (REGISTRY[k] && REGISTRY[k].label) || k, value: val }));
}

function adminStatus(store, features) {
  const off = offSet(store);
  const current = modeKeyOf(store);
  const matrix = features ? features.matrix(store) : {};
  return {
    current,
    modes: MODES.map((m) => ({
      key: m, label: PRESET_INFO[m]?.label || m, icon: PRESET_INFO[m]?.icon || '', desc: PRESETS[m]?.desc || '', current: m === current,
      presets: presetSummary(m), conflicts: ruleConflicts(store, m),
      closed: features ? features.FEATURES.filter((f) => (matrix[f.key] || []).includes(m)).map((f) => ({ key: f.key, icon: f.icon, label: f.label })) : [],
      rules: RULES.filter((r) => r.mode === m).map((r) => ({ ...r, on: !off.has(r.key), also: alsoOf(store, r.key) }))
    }))
  };
}

let featuresMod = null;
export function useFeatures(mod) { featuresMod = mod; }

function handleAdmin({ store, body }) {
  if (!isAdmin(body.discordId)) return fail('forbidden', 403);
  const action = body.action || 'status';
  if (action === 'set') {
    if (!RULE[body.key]) return fail('unknown_rule');
    const off = new Set(offSet(store));
    if (body.on) off.delete(body.key); else off.add(body.key);
    saveOff(store, off);
  } else if (action === 'mode') {
    if (!MODES.includes(body.mode)) return fail('unknown_mode');
    const off = new Set(offSet(store));
    RULES.filter((r) => r.mode === body.mode && (!body.onlyNew || r.isNew)).forEach((r) => (body.on ? off.delete(r.key) : off.add(r.key)));
    saveOff(store, off);
  } else if (action === 'also') {
    // Une regle aussi active dans un autre mode que le sien.
    const r = RULE[body.key];
    if (!r) return fail('unknown_rule');
    if (!MODES.includes(body.mode) || body.mode === r.mode) return fail('unknown_mode');
    const st = ruleState(store);
    const list = new Set(st.also[r.key] || []);
    if (body.on) list.add(body.mode); else list.delete(body.mode);
    saveState(store, st.off, { ...st.also, [r.key]: [...list] });
  } else if (action === 'everywhere') {
    // Toutes les regles des autres modes aussi actives dans ce mode (typiquement le Chaos).
    if (!MODES.includes(body.mode)) return fail('unknown_mode');
    const st = ruleState(store);
    const also = { ...st.also };
    for (const r of RULES.filter((x) => x.mode !== body.mode)) {
      const list = new Set(also[r.key] || []);
      if (body.on) list.add(body.mode); else list.delete(body.mode);
      also[r.key] = [...list];
    }
    saveState(store, st.off, also);
  } else if (action === 'open-needs') {
    if (!MODES.includes(body.mode)) return fail('unknown_mode');
    openNeeds(store, body.mode, body.discordId);
  } else if (action === 'reset') {
    saveState(store, new Set(), {});
  } else if (action !== 'status') return fail('unknown_action');
  return ok(adminStatus(store, featuresMod));
}

// Pour le site : regles actives du mode en cours + infos en direct.
export function publicRules(store) {
  const mode = modeKeyOf(store);
  const rules = RULES.filter((r) => activeIn(store, r, mode) && !ruleBlocked(store, r.key, mode) && !(r.key === 'chill.happyHour' && shopClosed(store))).map((r) => ({ key: r.key, kind: r.kind, icon: r.icon, label: r.label, desc: r.desc, url: r.url || null, from: r.mode !== mode ? r.mode : null, isNew: !!r.isNew }));
  const out = { mode, label: PRESET_INFO[mode]?.label || mode, icon: PRESET_INFO[mode]?.icon || '', rules, on: rules.map((r) => r.key) };
  if (happyHourOn(store)) out.happyHour = { from: HAPPY_FROM, to: HAPPY_TO, discount: HAPPY_DISCOUNT, active: happyHourNow(store) };
  const sunset = sunsetState(store);
  if (sunset) out.sunset = sunset;
  const aurora = auroraState(store);
  if (aurora) out.aurora = aurora;
  const storm = stormState(store);
  if (storm) out.storm = storm;
  return out;
}

export const routes = {
  'POST admin-mode-rules': handleAdmin,
  'GET mode-rules': ({ store }) => ok(publicRules(store))
};
