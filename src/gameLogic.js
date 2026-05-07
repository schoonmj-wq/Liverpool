// ─── Constants ────────────────────────────────────────────────────────────────
export const SUITS = ["♠", "♥", "♦", "♣"];
export const VALUES = ["A","2","3","4","5","6","7","8","9","10","J","Q","K"];
export const VALUE_ORDER = { A:1,2:2,3:3,4:4,5:5,6:6,7:7,8:8,9:9,10:10,J:11,Q:12,K:13 };
export const SUIT_ORDER = { "♠":0,"♥":1,"♦":2,"♣":3 };

export const HANDS = [
  { cards: 6,  melds: [{ type:"set", count:2 }],                           label:"2 Sets" },
  { cards: 7,  melds: [{ type:"set", count:1 },{ type:"run", count:1 }],   label:"1 Set + 1 Run" },
  { cards: 8,  melds: [{ type:"run", count:2 }],                           label:"2 Runs" },
  { cards: 9,  melds: [{ type:"set", count:3 }],                           label:"3 Sets" },
  { cards: 10, melds: [{ type:"set", count:2 },{ type:"run", count:1 }],   label:"2 Sets + 1 Run" },
  { cards: 11, melds: [{ type:"run", count:2 },{ type:"set", count:1 }],   label:"2 Runs + 1 Set" },
  { cards: 12, melds: [{ type:"set", count:4 }],                           label:"4 Sets" },
  { cards: 12, melds: [{ type:"run", count:3 }],                           label:"3 Runs" },
];

// ─── Deck ─────────────────────────────────────────────────────────────────────
export function createDeck() {
  const deck = [];
  let id = 0;
  for (let d = 0; d < 2; d++) {
    for (const suit of SUITS) {
      for (const value of VALUES) {
        const isWild = value === "2" && suit === "♣";
        deck.push({ id: id++, value, suit, isWild, isJoker: false });
      }
    }
    deck.push({ id: id++, value:"JKR", suit:"★", isWild:true, isJoker:true });
    deck.push({ id: id++, value:"JKR", suit:"★", isWild:true, isJoker:true });
  }
  return deck;
}

export function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ─── Scoring ──────────────────────────────────────────────────────────────────
export function cardPoints(card) {
  if (!card) return 0;
  if (card.isJoker || card.isWild) return 20;
  if (card.value === "A") return 15;
  if (["J","Q","K"].includes(card.value)) return 10;
  return parseInt(card.value);
}

export function handScore(cards) {
  return (cards || []).reduce((s, c) => s + cardPoints(c), 0);
}

// ─── Wild helpers ─────────────────────────────────────────────────────────────
export function isWild(card) {
  return card && (card.isWild || card.isJoker);
}

// ─── Meld Validation ─────────────────────────────────────────────────────────
export function validateSet(cards) {
  if (!cards || cards.length < 3) return false;
  const naturals = cards.filter(c => !isWild(c));
  if (naturals.length === 0) return false;
  const val = naturals[0].value;
  return naturals.every(c => c.value === val);
}

export function validateRun(cards) {
  if (!cards || cards.length < 4) return false;
  const naturals = cards.filter(c => !isWild(c));
  if (naturals.length === 0) return false;
  const suit = naturals[0].suit;
  if (!naturals.every(c => c.suit === suit)) return false;
  return canFormRun(cards, suit);
}

function canFormRun(cards, suit) {
  const n = cards.length;
  const wilds = cards.filter(c => isWild(c)).length;
  const naturals = cards.filter(c => !isWild(c));
  if (!naturals.every(c => c.suit === suit)) return false;
  const positions = naturals.map(c => VALUE_ORDER[c.value]);
  const uniquePos = [...new Set(positions)].sort((a,b) => a-b);
  if (uniquePos.length !== naturals.length) return false;
  const span = uniquePos[uniquePos.length-1] - uniquePos[0] + 1;
  const gaps = span - uniquePos.length;
  if (span <= n && gaps <= wilds) return true;
  // Try ace high
  const posHigh = naturals.map(c => c.value === "A" ? 14 : VALUE_ORDER[c.value]);
  const uniqueHigh = [...new Set(posHigh)].sort((a,b) => a-b);
  if (uniqueHigh.length !== naturals.length) return false;
  const spanH = uniqueHigh[uniqueHigh.length-1] - uniqueHigh[0] + 1;
  const gapsH = spanH - uniqueHigh.length;
  return spanH <= n && gapsH <= wilds;
}

export function validateMeld(type, cards) {
  return type === "set" ? validateSet(cards) : validateRun(cards);
}

// ─── Sort ─────────────────────────────────────────────────────────────────────
export function sortCards(cards, mode) {
  if (mode === "manual") return cards;
  return [...cards].sort((a, b) => {
    const aw = isWild(a), bw = isWild(b);
    if (aw && !bw) return 1;
    if (!aw && bw) return -1;
    if (mode === "value") {
      const vd = VALUE_ORDER[a.value] - VALUE_ORDER[b.value];
      return vd !== 0 ? vd : SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit];
    }
    if (mode === "suit") {
      const sd = SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit];
      return sd !== 0 ? sd : VALUE_ORDER[a.value] - VALUE_ORDER[b.value];
    }
    return 0;
  });
}

// ─── Deal a new hand ──────────────────────────────────────────────────────────
export function dealHand(players, handIdx) {
  const handDef = HANDS[handIdx];
  const deck = shuffle(createDeck());
  let pos = 0;
  const hands = {};
  players.forEach(p => {
    hands[p.id] = deck.slice(pos, pos + handDef.cards);
    pos += handDef.cards;
  });
  const discard = [deck[pos]];
  const drawPile = deck.slice(pos + 1);
  return { hands, drawPile, discard };
}
