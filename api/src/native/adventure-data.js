// Bibliotheque d'Aventures (2026-12-18) : contenu par defaut. Tout est
// reglable dans l'admin (Reglages > groupe « Bibliothèque d'Aventures ») :
//   AdventureBooks  la liste des livres (un objet par livre, format du cahier
//                   des charges 5.1 + playerPower, desc, glyph...)
//   AdventureCards  les cartes exclusives aux boss (jamais dans les boosters)
//   AdventureRules  les regles du combat (PV, main, energie, plateau, deck)
// Un deck de boss melange librement des ids de cartes exclusives
// ("adv_iris_guard_01") et des cartes de la communaute ("card:12").

export const LAUNCH_AT = '2027-01-01T00:00:00+01:00';

export const DEFAULT_RULES = {
  playerHp: 25, startHand: 3, handMax: 7, energyMax: 6, boardMax: 4,
  deckMin: 12, deckMax: 15, maxCopies: 2, maxCopiesRare: 1, maxRounds: 30, fatigue: true,
  maxDecks: 6,
  // Deck de pret : ids de cartes (vide = 14 communes et rares choisies automatiquement).
  loanDeck: []
};

// Cartes exclusives : cle = id utilise dans les decks des boss.
export const DEFAULT_CARDS = {
  // Chapitre 1 - L'Intrus du Hall
  adv_iris_trainee: { name: 'Vigile stagiaire', glyph: '🔦', rarity: 'commune', tags: ['iris'], cost: 1, atk: 1, def: 2 },
  adv_iris_badge: { name: 'Badge cloné', glyph: '🪪', rarity: 'commune', tags: ['intrus'], cost: 1, atk: 2, def: 1, passive: { id: 'stealth' } },
  adv_iris_camera: { name: 'Caméra du hall', glyph: '📹', rarity: 'commune', tags: ['iris', 'tech'], cost: 2, atk: 0, def: 4, passive: { id: 'taunt' } },
  adv_iris_hood: { name: 'Intrus en capuche', glyph: '🥷', rarity: 'commune', tags: ['intrus'], cost: 2, atk: 3, def: 2 },
  adv_iris_snoop: { name: 'Fouineur', glyph: '🔎', rarity: 'rare', tags: ['intrus'], cost: 3, atk: 2, def: 3, active: { id: 'draw_card', value: 1, trigger: 'on_play' } },
  adv_iris_alarm: { name: 'Alarme stridente', glyph: '🚨', rarity: 'rare', tags: ['iris', 'tech'], cost: 3, atk: 2, def: 2, active: { id: 'deal_dmg', value: 2, trigger: 'on_play' } },
  adv_iris_nightguard: { name: 'Garde de nuit', glyph: '💂', rarity: 'rare', tags: ['iris'], cost: 4, atk: 3, def: 5, passive: { id: 'taunt' } },
  // Chapitre 2 - Alistair, l'agent de terrain
  adv_iris_liaison: { name: 'Agent de liaison', glyph: '📨', rarity: 'commune', tags: ['iris'], cost: 1, atk: 1, def: 2, active: { id: 'draw_card', value: 1, trigger: 'on_death' } },
  adv_iris_mole: { name: 'Taupe', glyph: '🐀', rarity: 'commune', tags: ['espion'], cost: 2, atk: 3, def: 2, passive: { id: 'stealth' } },
  adv_iris_bug: { name: 'Micro espion', glyph: '🎙️', rarity: 'rare', tags: ['iris', 'tech'], cost: 2, atk: 1, def: 3, active: { id: 'deal_dmg', value: 1, trigger: 'on_turn_end' } },
  adv_iris_tail: { name: 'Équipe de filature', glyph: '🕶️', rarity: 'commune', tags: ['espion'], cost: 3, atk: 3, def: 4 },
  adv_iris_cover: { name: 'Couverture parfaite', glyph: '🎭', rarity: 'rare', tags: ['espion'], cost: 3, atk: 3, def: 4, passive: { id: 'shield', value: 1 } },
  adv_iris_sniper: { name: 'Tireur embusqué', glyph: '🎯', rarity: 'epique', tags: ['espion'], cost: 4, atk: 4, def: 4, active: { id: 'deal_dmg', value: 2, trigger: 'on_play' } },
  adv_iris_night_op: { name: 'Opération Nocturne', glyph: '🌙', rarity: 'epique', tags: ['iris'], cost: 5, atk: 5, def: 5, active: { id: 'freeze', value: 1, trigger: 'on_play' } },
  // Chapitre 3 - Ophelia B, la Directrice
  adv_iris_archivist: { name: 'Archiviste', glyph: '🗄️', rarity: 'commune', tags: ['iris'], cost: 1, atk: 1, def: 2, active: { id: 'heal_hero', value: 2, trigger: 'on_play' } },
  adv_iris_agent: { name: 'Agent I.R.I.S', glyph: '🕵️', rarity: 'commune', tags: ['iris'], cost: 2, atk: 2, def: 3 },
  adv_iris_jammer: { name: 'Brouilleur', glyph: '📡', rarity: 'rare', tags: ['iris', 'tech'], cost: 3, atk: 2, def: 3, active: { id: 'silence', trigger: 'on_play' } },
  adv_iris_firewall: { name: 'Pare-feu', glyph: '🧱', rarity: 'rare', tags: ['iris', 'tech'], cost: 3, atk: 1, def: 5, passives: [{ id: 'taunt' }, { id: 'thorns', value: 1 }] },
  adv_iris_analyst: { name: 'Analyste', glyph: '📊', rarity: 'epique', tags: ['iris'], cost: 4, atk: 3, def: 4, passive: { id: 'aura_atk', value: 1 } },
  adv_iris_enforcer: { name: 'Exécuteur', glyph: '🗡️', rarity: 'epique', tags: ['iris'], cost: 5, atk: 5, def: 4, passive: { id: 'lifesteal' } },
  adv_iris_prism: { name: 'Projet Prisme', glyph: '🔺', rarity: 'legendaire', tags: ['iris', 'tech'], cost: 6, atk: 5, def: 6, active: { id: 'deal_dmg_all', value: 1, trigger: 'on_play' } },
  adv_iris_omega: { name: 'Directive Oméga', glyph: '📜', rarity: 'legendaire', tags: ['iris'], cost: 6, atk: 6, def: 5, passive: { id: 'shield', value: 1 }, active: { id: 'summon_token', value: 1, trigger: 'on_play', token: { name: 'Drone I.R.I.S', atk: 1, def: 2, glyph: '🛸', passive: { id: 'taunt' } } } }
};

export const DEFAULT_BOOKS = [
  {
    id: 'book_iris_01',
    title: 'Les Mystères d’I.R.I.S',
    subtitle: 'Dossier classé confidentiel',
    desc: 'Quelqu’un s’est introduit dans les archives d’I.R.I.S. Remonte la piste, du hall d’entrée jusqu’au bureau de la Directrice.',
    theme: 'iris',
    glyph: '🗂️',
    // Vide = ouvert avec la bibliotheque (AdventureSchedule.launchAt) ; une date
    // ISO pour un livre qui sort plus tard.
    unlockDate: '',
    coverImage: '',
    bonusTag: 'iris',
    bonusEffect: { stat: 'def', value: 1 },
    rewardCardId: 'promo_iris_001',
    playerPower: { name: 'Coup de crayon', cost: 2, effect: 'deal_dmg', value: 1, target: 'choose', desc: 'Inflige 1 dégât à la cible ennemie de ton choix.' },
    chapters: [
      {
        id: 'ch_1',
        title: 'L’Intrus du Hall',
        bossName: 'L’Intrus',
        bossGlyph: '🥷',
        bossPortrait: '',
        bossDesc: 'Une silhouette encapuchonnée fouille le hall d’accueil. Elle n’aurait jamais dû passer le portique.',
        bossHp: 20,
        bossPower: { name: 'Scan', cost: 2, desc: 'Pioche 1 carte, ou inflige 1 dégât au hasard quand sa main est pleine.', options: [{ effect: 'draw_card', value: 1, if: 'hand_lt_3' }, { effect: 'deal_dmg', value: 1 }] },
        dialogues: {
          intro: 'Halte. Identifiez-vous avant d’aller plus loin.',
          halfHp: 'Vous êtes plus coriace que prévu…',
          victory: 'Accès accordé. Mais la suite ne sera pas si simple.',
          defeat: 'Zone sécurisée. Retournez à vos archives.'
        },
        deck: ['adv_iris_trainee', 'adv_iris_trainee', 'adv_iris_badge', 'adv_iris_badge', 'adv_iris_camera', 'adv_iris_camera', 'adv_iris_hood', 'adv_iris_hood', 'adv_iris_snoop', 'adv_iris_snoop', 'adv_iris_alarm', 'adv_iris_alarm', 'adv_iris_nightguard', 'adv_iris_nightguard']
      },
      {
        id: 'ch_2',
        title: 'L’Agent de Terrain',
        bossName: 'Alistair',
        bossGlyph: '🕴️',
        bossPortrait: '',
        bossDesc: 'Le meilleur agent de terrain d’I.R.I.S. Il connaît chaque couloir, chaque caméra… et chacun de tes gestes.',
        bossHp: 25,
        bossPower: { name: 'Manœuvre', cost: 2, desc: 'Donne +1/+1 à une de ses cartes.', options: [{ effect: 'buff_random', value: 1 }] },
        dialogues: {
          intro: 'Alors c’est vous, la fuite dans les archives ? Voyons ce que vous valez.',
          halfHp: 'Pas mal. Mais je n’ai pas encore sorti mon meilleur dossier.',
          victory: 'Bien joué… La Directrice voudra vous rencontrer en personne.',
          defeat: 'Trop prévisible. Je vous avais lu dès la première carte.'
        },
        deck: ['adv_iris_liaison', 'adv_iris_liaison', 'adv_iris_mole', 'adv_iris_mole', 'adv_iris_bug', 'adv_iris_bug', 'adv_iris_tail', 'adv_iris_tail', 'adv_iris_cover', 'adv_iris_cover', 'adv_iris_sniper', 'adv_iris_sniper', 'adv_iris_night_op', 'adv_iris_night_op']
      },
      {
        id: 'ch_3',
        title: 'La Directrice',
        bossName: 'Ophelia B',
        bossGlyph: '👩‍💼',
        bossPortrait: '',
        bossDesc: 'La Directrice d’I.R.I.S en personne. Derrière son bureau, le dernier dossier : celui qui explique tout.',
        bossHp: 30,
        bossPower: { name: 'Protocole I.R.I.S', cost: 2, desc: 'Neutralise une de tes cartes à effet, sinon invoque un Drone I.R.I.S 1/2 avec Rempart.', options: [{ effect: 'silence', if: 'enemy_effects' }, { effect: 'summon_token', value: 1, token: { name: 'Drone I.R.I.S', atk: 1, def: 2, glyph: '🛸', passive: { id: 'taunt' } } }] },
        dialogues: {
          intro: 'Vous avez traversé tout le bâtiment pour arriver jusqu’ici. Asseyez-vous.',
          halfHp: 'Intéressant. Le protocole n’avait pas prévu ce scénario.',
          victory: 'Le dossier est à vous. Gardez-le précieusement… I.R.I.S n’oublie jamais.',
          defeat: 'Dossier classé. Cette conversation n’a jamais eu lieu.'
        },
        deck: ['adv_iris_archivist', 'adv_iris_archivist', 'adv_iris_agent', 'adv_iris_agent', 'adv_iris_jammer', 'adv_iris_jammer', 'adv_iris_firewall', 'adv_iris_firewall', 'adv_iris_analyst', 'adv_iris_analyst', 'adv_iris_enforcer', 'adv_iris_enforcer', 'adv_iris_prism', 'adv_iris_omega']
      }
    ]
  }
];

// Cartes promo des livres, creees au demarrage (extension « Aventures »,
// inactive : jamais dans les boosters). La cle est le rewardCardId du livre.
export const REWARD_CARDS = {
  promo_iris_001: { name: 'Dossier I.R.I.S', description: 'Remis à qui a percé les Mystères d’I.R.I.S. Bibliothèque d’Aventures, livre 1.', rarity: 'legendaire', tags: ['iris', 'tech'], combatStats: { cost: 4, atk: 3, def: 5, passive: { id: 'shield', value: 1 }, active: { id: 'draw_card', value: 1, trigger: 'on_play' } } }
};
