/**
 * Английские строки интерфейса. Тип Strings берётся от ru.ts —
 * пропущенный или лишний ключ поймает tsc при сборке.
 */
import type { Strings } from './ru'

/** How long ago, shortly: 12s, 5 min, 2 h. */
function agoShort(ms: number): string {
  const seconds = Math.floor(ms / 1000)
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes} min`
  return `${Math.floor(minutes / 60)} h`
}

export const en: Strings = {
  loading: 'Loading your pet…',
  ageLabel: 'Age:',
  streakConverted: '⭐ Your accumulated streak days became stars!',
  syncOffline: '📶 Server unreachable — progress is saved on this device',
  syncOnline: '✅ Server connection restored',
  syncReloaded: '🔄 App restarted to refresh the server connection',
  syncStatus: (serverAgoMs: number | null, failingForMs: number | null, cloudAgoMs: number | null): string => {
    if (failingForMs === null) {
      if (serverAgoMs === null) return '☁️ Sync: connecting…'
      return serverAgoMs < 5_000 ? '☁️ Sync: just now' : `☁️ Sync: ${agoShort(serverAgoMs)} ago`
    }
    const viaCloud = cloudAgoMs !== null && cloudAgoMs < 60_000 ? ' · via cloud' : ''
    return `☁️ Sync: offline ${agoShort(failingForMs)}${viaCloud}`
  },
  stage: {
    egg: '🥚 Egg',
    baby: '🐣 Baby',
    child: '🐤 Child',
    teen: '🐓 Teen',
    adult: '🐥 Adult',
  },
  mood: {
    happy: '🤩 Happy',
    content: '😌 Content',
    sad: '😢 Sad',
    sick: '🤒 Sick — needs care',
    sleeping: '😴 Sleeping',
  },
  formatAge: (ageMs: number): string => {
    const minutes = Math.floor(ageMs / 60_000)
    if (minutes < 60) return `${minutes} min`
    const hours = Math.floor(minutes / 60)
    if (hours < 24) return `${hours} h ${minutes % 60} min`
    return `${Math.floor(hours / 24)} d ${hours % 24} h`
  },

  petFallbackName: 'Pet',
  reason: {
    'not-hatched': '🥚 The pet hasn’t hatched yet',
    sleeping: '🤫 The pet is sleeping — wake it up first',
    'too-tired': '😵 Too tired — let it sleep',
    'already-full': '😋 Already full — it would burst',
    'already-happy': '😄 Already happy to the brim',
    'already-clean': '✨ Already sparkling clean',
    'already-named': '🏷️ Already named — no renaming',
    'invalid-name': '✏️ 1 to 16 characters',
    'no-stars': '⭐ Not enough stars',
    overfed: '😴 Too full — resting, feed later',
    runaway: '💔 The pet has left…',
  },
  actionSuccess: { feed: '🍗 Yum-yum!', play: '😄 That was fun!', wash: '🛁 Squeaky clean!', pet: '💗 Purr-purr!' },
  sleepStart: '😴 Good night!',
  sleepWake: '☀️ Woke up!',
  missYou: (name: string) => `💗 ${name} missed you!`,
  hatched: (name: string) => `🎉 ${name} hatched!`,
  named: (name: string) => `🎉 ${name} is a great name!`,
  eggAppeared: '🥚 An egg appeared!',
  daysInRow: (n: number, stars: number) =>
    stars > 0 ? `📅 ${n} ${n === 1 ? 'day' : 'days'} in a row — +${stars} ⭐!` : `📅 ${n} ${n === 1 ? 'day' : 'days'} in a row!`,
  weeksOfFriendship: (n: number) => `🎂 ${n} ${n === 1 ? 'week' : 'weeks'} of friendship!`,
  claimReward: (bonus: number) => `🎁 Daily quests done: +${bonus} ⭐ into your wallet!`,
  claimAlready: '🎁 Reward already claimed',
  claimNotReady: '🎯 Finish the daily quests first',
  newGame: '🥚 New game — name your pet!',
  // возвращение после долгой разлуки: правило недели проговариваем сразу
  awayToast: (days: number) => `⏳ You were away for ${days} ${days === 1 ? 'day' : 'days'} — after 7 days without a visit, I’ll leave!`,
  hintLeaveWarn: '⏳ The rule of Eggo: 7 days without a visit — and I’ll leave. Drop by for at least a minute!',

  create: {
    headline: 'Name your pet',
    sub: 'The pet hatches once it gets a name',
    namePlaceholder: 'Pet name',
    nameButton: 'Name it',
    pitch: 'Feed, play and watch it grow',
  },

  // --- экран прощания: питомец ушёл после недели без визита ---
  farewell: {
    emoji: '💔',
    headline: (name: string) => `${name} won’t wait anymore…`,
    sub: 'A week without a visit — and the pet left to find an owner who stays around. That’s how Eggo works.',
    restart: 'Take a new egg',
    contact: 'Contact the author',
  },

  actionsAria: 'Actions',
  action: { feed: 'Feed', play: 'Play', wash: 'Wash', wake: 'Wake up', sleep: 'Sleep', shop: 'Shop' },
  statsAria: 'Stats',
  stat: { fullness: 'Fullness', happiness: 'Happiness', energy: 'Energy', cleanliness: 'Cleanliness' },
  questsAria: 'Daily quests',
  quest: {
    feed: 'Feed',
    play: 'Play',
    wash: 'Wash',
    pet: 'Pet',
    gameOfDay: 'Play the daily game',
    catchStar: 'Catch a star',
    shopVisit: 'Visit the shop',
    sleep: 'Tuck in to sleep',
  },
  // Short names for the quests panel columns; full names stay in tap-toasts.
  questShort: {
    feed: 'Feed',
    play: 'Play',
    wash: 'Wash',
    pet: 'Pet',
    gameOfDay: 'Daily game',
    catchStar: 'Star',
    shopVisit: 'Shop',
    sleep: 'Sleep',
  },
  questExplainDone: (label: string, t: number) =>
    `✅ “${label}” — ${t}/${t} today. Quests count your care; stats drop on their own.`,
  questExplainProgress: (label: string, p: number, t: number) => `🎯 “${label}” — ${p}/${t} today.`,
  questCellAria: (label: string, p: number, t: number) => `Quest “${label}”: ${p} of ${t} today`,
  questClaim: 'Claim',
  questClaimed: 'Claimed',
  questClaimAria: 'Claim the daily reward',
  questClaimedAria: 'Reward claimed',

  sceneHint: { feedCatch: 'Tap — Eggo will run for the food!', wash: 'Rub the pet with your finger', stars: '⭐ Caring earns stars!' },

  // --- minigames (the “Play” button) ---
  mgPause: 'Pause',
  mgResume: 'Resume',
  mgExit: 'Exit',
  mgStart: 'Start',
  mgAgain: 'Play again',
  mgDone: 'Done',
  mgBest: (n: number) => `Best: ${n}`,
  mgNewRecord: '🏆 New record!',
  mgBonus: (n: number) => `Eggo is thrilled: +${n} happiness`,
  mgStars: (n: number) => `⭐ +${n} for playing`,
  mgTooShort: (sec: number) => `Under ${sec}s — no star for this run. Hang in there longer!`,
  mgRecordStars: (n: number) => `⭐ +${n} for the record`,
  mgGameOver: 'Game over',
  mgRecordToast: (n: number) => `🏆 New record: ${n}!`,
  mgTime: (s: number) => `${s} s`,
  mgMatched: 'pair matched',
  mgCardHidden: 'Hidden card',
  mgPairsLeft: (n: number) => `Pairs left: ${n}`,
  mgLevel: (n: number) => `Level ${n}`,
  game: {
    memory: { title: '🧠 Memory', hint: 'Flip cards and match pairs — a cleared level adds time, but the clock ticks faster' },
    runner: { title: '🏃 Runner', hint: 'Tap above — jump. Hold the bottom — duck' },
    flappy: { title: '🎈 Flight', hint: 'Tap anywhere — the pet flaps' },
    snake: { title: '🐍 Snake', hint: 'Swipe or arrows — eat and don’t bite yourself or hit the walls' },
    bubbles: { title: '🫧 Bubbles', hint: 'Pop groups of three — bigger groups score a bonus' },
  },
  // on-canvas hints shown during the first seconds of a round
  mgHint: {
    runnerJump: '👆 Tap — jump',
    runnerDuck: '👇 Hold the bottom — duck',
    flappy: '👆 Tap — flap',
    snake: '👉 Swipe or arrows — turn',
    bubbles: '👆 Pop groups of three',
  },

  // --- minigame picker ---
  pickTitle: 'What shall we play?',
  pickRandom: 'Random',
  pickDayTitle: 'Game of the day — a new record earns double bonus',
  lbTitle: '🏆 Player records',
  lbYou: (n: number) => `You are #${n}`,
  lbAnon: 'Player',
  lbEmpty: 'Nobody has played this one yet — be the first!',
  lbOffline: 'Leaderboard failed to load',
  lbLoading: 'Loading the table…',
  renameAria: 'Rename pet',
  renameSave: 'Save name',
  renameCancel: 'Keep the name',
  renamePriceHint: (n: number) => `⭐ ${n} to change the name`,

  // --- friendship level ---
  friendshipTitles: ['Acquaintance', 'Buddy', 'Companion', 'Friend', 'Best friend', 'Soulmate'],
  levelUp: (title: string) => `💖 Your friendship grows: you are now “${title}”!`,

  // --- achievements: keys = stable ids from game/achievements ---
  menuAchievements: 'Achievements',
  achievementsCount: (n: number, total: number) => `${n} of ${total}`,
  achievementUnlocked: (title: string) => `🏅 Achievement: ${title}!`,
  achievements: {
    'streak-7': { title: '📅 Week in rhythm' },
    'streak-14': { title: '📅 Two weeks straight' },
    'streak-30': { title: '📅 A month of care' },
    'age-7': { title: '🎂 One-week pet' },
    'age-30': { title: '🎂 A month together' },
    'age-100': { title: '🎂 Hundred days together' },
    'age-180': { title: '🎂 Half a year together' },
    'age-365': { title: '🎂 A year together' },
    'score-100': { title: '🎯 Century score' },
    'all-games': { title: '🎮 Tried them all' },
    'weeks-2': { title: '✨ Two weeks of friendship' },
    'weeks-6': { title: '✨ Six weeks of friendship' },
    'ref-1': { title: '🤝 First friend' },
    'ref-3': { title: '🤝 Friend circle' },
    'lvl-3': { title: '💖 Strong bond' },
    'lvl-5': { title: '💖 Inseparable' },
    'stars-100': { title: '🌟 Hundred stars' },
    'stars-300': { title: '🌟 Star capital' },
  } as Record<string, { title: string }>,

  // --- shop ---
  menuShop: 'Shop',
  shopDishes: 'Food',
  shopAccessories: 'Accessories',
  shopDecor: 'Scene decor',
  shopServices: 'Helpers',
  shopNameSection: 'Pet name',
  shopRenameTitle: 'Change the name',
  renameDone: '✏️ Name changed!',
  shopActive: 'Awaiting feeding',
  shopOwned: 'Owned',
  shopBought: (title: string) => `🛍 Bought: ${title}`,
  shopNoStars: '⭐ Not enough stars yet — keep caring!',
  shopDishActive: '🍽 Feed first — a dish is already waiting',
  shopStarsHint: '⭐ Stars come from mini-games, daily quests and friends — spend them in the shop',
  walletAria: 'Star wallet',
  whatsNewText: '⭐ Eggo now has stars! Earn them in mini-games, daily quests, daily streaks and by inviting friends — spend them in the shop',
  whatsNewOpen: '🛍 Open the shop',
  serviceLeft: (h: number) => `${h} h left`,
  serviceHealthy: '💚 The pet is healthy — no vitamin needed',
  // helper cards in the shop; keys match the prices in config.services.prices
  svc: {
    feed: { title: 'Auto-feeder', desc: 'Feeds by itself for a day when your pet is hungry' },
    wash: { title: 'Auto-wash', desc: 'Cleans by itself for a day when your pet gets dirty' },
    sleep: { title: 'Auto-sleep', desc: 'Tucks in by itself for a day when your pet gets tired' },
    vitamin: { title: 'Vitamin', desc: 'Cures your pet right away' },
    nanny: { title: 'Nanny', desc: 'All three helpers for a day — cheaper than apart' },
  },
  shopItem: {
    'dish-icecream': { title: 'Ice cream' },
    'dish-cake': { title: 'Cake' },
    'dish-pizza': { title: 'Pizza' },
    'dish-feast': { title: 'Feast' },
    'acc-party': { title: 'Party hat', desc: 'A cone with a pompom — a party every day' },
    'acc-bell': { title: 'Bell collar', desc: 'A red strap and a ringing bell' },
    'acc-bowtie': { title: 'Bow tie', desc: 'A pink bow under the chin' },
    'acc-cap': { title: 'Cap', desc: 'Blue classic with a straight brim' },
    'acc-bandana': { title: 'Scarf', desc: 'Warm and knitted, with tassels' },
    'acc-shades': { title: 'Sunglasses', desc: 'Hides the eyes. Style turned up' },
    'acc-glasses': { title: 'Glasses', desc: 'A clever look: has read every book' },
    'acc-tophat': { title: 'Top hat', desc: 'Black felt and a red band. A gentleman' },
    'acc-halo': { title: 'Halo', desc: 'A golden ring floating above the head' },
    'acc-crown': { title: 'Crown', desc: 'Gold, a ruby and sapphires. Pricey — and it knows' },
    'dec-flower': { title: 'Flower bed', desc: 'Three flowers to the left of your pet' },
    'dec-mushroom': { title: 'Fly agaric', desc: 'Red with white dots and a little one. Do not eat!' },
    'dec-house': { title: 'House', desc: 'Home to the left of your pet: smoking chimney, warm light' },
    'dec-tree': { title: 'Tree', desc: 'A spreading tree with apples' },
    'dec-whale': { title: 'Whale', desc: 'Surfaces in the sea and spouts water' },
    'dec-boat': { title: 'Sailboat', desc: 'Rocks on the waves with a pennant and foam' },
  } as Record<string, { title: string; desc?: string }>,
  /** dish benefit: lives in the tile tooltip and is read by screen readers; the «+N» badge is the visual part */
  dishBonusDesc: (n: number) => `Next feeding: +${n} fullness for every caught bite`,
  wear: 'Wear',
  remove: 'Remove',

  // --- pet requests ---
  requestHint: '💡 Eggo is asking for something! Do it in time — the effect is doubled',
  sickHint: '🤒 While Eggo is sick, friendship does not grow. Heal it — and the XP flows again',
  requestBonus: (name: string) => `✨ Request fulfilled — ${name} is delighted!`,

  // --- scene events ---
  eventHint: '✨ Something appeared on the meadow — tap to catch it!',
  eventStar: (n: number) => `⭐ +${n} — star caught!`,
  eventButterfly: (n: number) => `🦋 Eggo admires the butterfly: +${n} happiness`,
  eventBubbles: (n: number) => `🫧 Bubbles popped: +${n} cleanliness`,

  // --- pet character ---
  traits: { sweetTooth: 'Sweet tooth', playful: 'Playful', affectionate: 'Cuddly' },
  traitUp: (t: string) => `✨ Character revealed: ${t}!`,
  characterAria: 'Pet character',

  // --- catch-the-food feeding ---
  overfed: '🤢 Eggo overate! It will rest a bit now',

  notifOn: '🔔 Notifications on',
  notifOff: '🔕 Notifications off',
  notifBlocked: '✋ Open the bot chat, tap “Start”, then try again',
  notifError: '⚠️ Something went wrong — try again',

  // --- header: share and contact the author ---
  shareText: (stage: string, days: number) =>
    `My Eggo has been with me for ${days} ${days === 1 ? 'day' : 'days'}! Stage: ${stage}. Get your own 🥚`,
  authorAria: 'Message the author',

  // --- invite panel ---
  inviteAria: 'Invite a friend',
  inviteTitle: 'Invite a friend!',
  inviteSub: 'A friend launches Eggo via your link — your pet earns a friendship star and ⭐',
  invitePerFriend: (n: number) => `⭐ +${n} per friend`,
  inviteCount: (n: number) => `Friends joined: ${n}`,
  inviteShare: 'Share the link',
  inviteReward: (n: number, stars: number) =>
    stars > 0
      ? `✨ Your pet earned ${n} friendship star${n === 1 ? '' : 's'} and +${stars} ⭐ — thank you!`
      : `✨ Your pet earned ${n} friendship star${n === 1 ? '' : 's'} — thank you!`,

  // --- menu screen ---
  menuAria: 'Menu',
  menuClose: 'Close',
  menuBack: 'Back',
  menuSettings: 'Settings',
  menuNotifOn: 'Notifications on',
  menuNotifOff: 'Notifications off',
  menuSoundOn: 'Sound on',
  menuSoundOff: 'Sound off',
  menuLang: 'Language',
  menuHelp: 'How to play',
  menuVersion: 'version',
  helpTitle: 'How to play',
  helpSections: [
    {
      title: 'Care',
      lines: [
        '🍔 Feed, play and wash — stats drop on their own, keep an eye on them',
        '😴 Put it to sleep at night — energy returns by morning',
        '🤒 Sick? Good care heals: keep every stat in the clear. No friendship XP until healed',
        '💡 Eggo is asking for something? Do it in time — the effect is doubled',
        '🎯 Daily quests differ every day: care, the game of the day, a meadow star or the shop',
        '⏳ A week without a visit — and the pet leaves: drop by at least once a week',
      ],
    },
    {
      title: 'Catch the food',
      lines: [
        '👆 Tap the screen — the pet runs and catches food with its mouth',
        '🥫 Cans aren’t food: they make the pet feel bad and break the streak',
        '🤢 Overate? The pet rests a bit and is ready to eat again',
      ],
    },
    {
      title: 'Mini-games',
      lines: [
        '🎮 The “Play” button launches one of five: memory, runner, flight, snake, bubbles',
        '🏃 Runner: tap above — jump, hold the bottom — duck',
        '⭐ Every finished run earns a star — even without a record',
        '🎯 The game of the day changes daily: its record earns double stars',
        '🏆 Winning delights your pet; records survive even on a new device',
      ],
    },
    {
      title: 'Character',
      lines: [
        '🍭 Feed shop dishes — the Sweet tooth grows: dishes delight even more',
        '🎾 Finish mini-game runs — the Playful one grows: every run brings more joy',
        '💗 Pet Eggo often — the Cuddly one grows: petting warms even more',
        '✨ Traits live in the menu profile and reveal at the second level',
      ],
    },
    {
      title: 'Stars',
      lines: [
        '⭐ Stars are Eggo’s currency — the counter sits in the screen header',
        '🎮 A mini-game run earns a star, a new record a couple more',
        '🎯 Complete all daily quests and claim the reward — the stars are yours',
        '📅 Every daily visit extends the streak and brings a star',
        '✨ A friend launches Eggo via your link — stars for every new friend',
      ],
    },
    {
      title: 'Shop',
      lines: [
        '🛍 The “Shop” button is on the main screen — stars are spent there',
        '🍰 Dishes are premium food for one feeding session; basic food is free',
        '🧢 Accessories go on the pet, 🌸 decor adorns the meadow',
        '🔧 Helpers feed, wash and put the pet to sleep on their own for a day',
        '✏️ Renaming the pet is done right in the shop',
      ],
    },
    {
      title: 'Settings',
      lines: ['🔊 Sound and language switch in the menu', '🔔 A push will tell you what happened and what to do'],
    },
  ],

  gate: {
    title: 'Eggo lives in Telegram',
    textInTg:
      'Open the bot chat and launch Eggo via the menu button — it sits to the left of the message input. The game won’t open from a link in the chat.',
    textOutside:
      'Your pet is tied to Telegram — that’s how it’s saved on the server and waits for you on any device. Open the mini app via the bot.',
    features: [
      '🍽️ Feed and care — your pet grows',
      '🎮 Mini-games, quests and daily star rewards',
      '🐣 Hatches from an egg through 5 growth stages',
    ],
    button: 'Sign in with Telegram',
    debugNoSdk: 'no SDK',
    debugYes: 'yes',
    debugNo: 'no',
  },

  dev: {
    timeBadge: (n: number) => `⚡ time ×${n}`,
    plusHour: '+1 hour',
    plusDay: '+1 day',
    skyButton: (label: string) => `Sky: ${label}`,
    skyAuto: 'auto',
    skyMorning: '🌅 morning',
    skyDay: '☀️ day',
    skyEvening: '🌆 evening',
    skyNight: '🌙 night',
    reset: 'Reset',
    resetConfirm: 'Start a new game?',
  },
}
