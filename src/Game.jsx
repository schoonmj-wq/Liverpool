import { useState, useEffect, useRef } from "react";
import { db } from "./firebase";
import { ref, onValue, update, get } from "firebase/database";
import {
  HANDS, shuffle, cardPoints, handScore, isWild,
  validateSet, validateRun, validateMeld, sortCards, dealHand,
} from "./gameLogic";

// ─── Colors ───────────────────────────────────────────────────────────────────
const green = "#1b4332";
const felt = "#2d6a4f";
const gold = "#f59e0b";
const cream = "#fef9ef";
const redSuits = ["♥", "♦"];

// ─── Card Component ───────────────────────────────────────────────────────────
function CardEl({ card, selected, onClick, small, faceDown }) {
  if (!card) return null;
  const isRed = redSuits.includes(card.suit);
  const isSpecial = card.isJoker || card.isWild;
  const bg = faceDown ? "#1a3a5c"
    : card.isJoker ? "linear-gradient(135deg,#2c1654,#6b21a8)"
    : card.isWild  ? "linear-gradient(135deg,#1a3a1a,#16a34a)"
    : "white";
  const textColor = faceDown ? "transparent"
    : isSpecial ? "#fde68a"
    : isRed ? "#c0392b" : "#1a1a2e";

  return (
    <div onClick={onClick} style={{
      width: small ? 44 : 58,
      height: small ? 64 : 84,
      borderRadius: 8,
      background: bg,
      border: selected ? "3px solid #f59e0b" : "2px solid #cbd5e1",
      boxShadow: selected ? "0 0 12px #f59e0b88" : "0 2px 6px #0002",
      display: "flex", flexDirection: "column",
      alignItems: "center", justifyContent: "center",
      cursor: onClick ? "pointer" : "default",
      transform: selected ? "translateY(-8px)" : "none",
      transition: "transform 0.12s",
      flexShrink: 0, userSelect: "none",
    }}>
      {!faceDown && (
        <>
          <span style={{ fontSize: small ? 11 : 13, fontWeight: 700, color: textColor, lineHeight: 1 }}>
            {card.isJoker ? "JKR" : card.value}
          </span>
          <span style={{ fontSize: small ? 14 : 20, color: textColor, lineHeight: 1 }}>
            {card.suit}
          </span>
        </>
      )}
      {faceDown && <div style={{ fontSize: 22, color: "#4a9eff" }}>🂠</div>}
    </div>
  );
}

// ─── Main Game Component ──────────────────────────────────────────────────────
export default function Game({ roomCode, playerId, players }) {
  const [gameState, setGameState] = useState(null);
  const [selectedCards, setSelectedCards] = useState([]);
  const [meldDraft, setMeldDraft] = useState([]);
  const [meldError, setMeldError] = useState("");
  const [layoffTarget, setLayoffTarget] = useState(null);
  const [showScores, setShowScores] = useState(false);
  const [sortMode, setSortMode] = useState("manual");
  const [handOrder, setHandOrder] = useState([]);
  const [dragIdx, setDragIdx] = useState(null);
  const [dragOverIdx, setDragOverIdx] = useState(null);
  const [buyDialog, setBuyDialog] = useState(false);
  const [handEndData, setHandEndData] = useState(null);
  const [screen, setScreen] = useState("game"); // game | handEnd | gameEnd
  const prevPlayerRef = useRef(null);

  const gsRef = ref(db, `rooms/${roomCode}/gameState`);

  // ── Listen to Firebase ──
  useEffect(() => {
    const unsub = onValue(gsRef, snap => {
      const data = snap.val();
      if (!data) return;
      setGameState(data);
      if (data.handOver && !handEndData) {
        setHandEndData({ handScores: data.lastHandScores, winner: data.lastWinner, handIdx: data.handIdx });
        setScreen("handEnd");
      }
    });
    return () => unsub();
  }, [roomCode]);

  // ── My hand ──
  const myHand = gameState?.hands?.[playerId] || [];
  const isMyTurn = gameState?.currentPlayerIdx === playerId;
  const handDef = gameState ? HANDS[gameState.handIdx] : null;
  const myMelds = gameState?.melds?.[playerId] || [];
  const hasGoneDown = myMelds.length > 0;

  // ── Sync hand order ──
  useEffect(() => {
    if (!myHand.length) return;
    const curIds = myHand.map(c => c.id);
    if (prevPlayerRef.current !== playerId) {
      prevPlayerRef.current = playerId;
      setHandOrder(applySortToIds(curIds, myHand, sortMode));
      return;
    }
    setHandOrder(prev => {
      const filtered = prev.filter(id => curIds.includes(id));
      const added = curIds.filter(id => !prev.includes(id));
      return applySortToIds([...filtered, ...added], myHand, sortMode);
    });
  }, [myHand.map(c => c.id).join(",")]);

  function applySortToIds(ids, hand, mode) {
    if (mode === "manual") return ids;
    const map = Object.fromEntries(hand.map(c => [c.id, c]));
    const cards = ids.map(id => map[id]).filter(Boolean);
    return sortCards(cards, mode).map(c => c.id);
  }

  function changeSortMode(mode) {
    setSortMode(mode);
    const curIds = myHand.map(c => c.id);
    setHandOrder(applySortToIds(curIds, myHand, mode));
  }

  // ── Firebase write helper ──
  async function writeState(updates) {
    await update(gsRef, updates);
  }

  // ── Draw from deck ──
  async function drawFromDeck() {
    if (!isMyTurn || gameState.phase !== "draw") return;
    let pile = [...(gameState.drawPile || [])];
    if (pile.length === 0) pile = shuffle([...(gameState.discard || []).slice(0, -1)]);
    const card = pile[0];
    const newPile = pile.slice(1);
    const newHand = [...myHand, card];
    await writeState({
      [`hands/${playerId}`]: newHand,
      drawPile: newPile,
      phase: "discard",
      lastAction: `${players.find(p=>p.id===playerId)?.name} drew from deck`,
    });
    setSelectedCards([]);
  }

  // ── Draw from discard ──
  async function drawFromDiscard() {
    if (!isMyTurn || gameState.phase !== "draw") return;
    const discard = gameState.discard || [];
    if (!discard.length) return;
    const card = discard[discard.length - 1];
    const newDiscard = discard.slice(0, -1);
    const newHand = [...myHand, card];
    await writeState({
      [`hands/${playerId}`]: newHand,
      discard: newDiscard,
      phase: "discard",
      lastAction: `${players.find(p=>p.id===playerId)?.name} took ${card.value}${card.suit}`,
    });
    setSelectedCards([]);
  }

  // ── Buy ──
  async function confirmBuy(buyerId) {
    const discard = gameState.discard || [];
    const topCard = discard[discard.length - 1];
    if (!topCard) return;
    const buys = gameState.buys || {};
    if ((buys[buyerId] || 0) >= 3) { setMeldError("That player has no buys left!"); return; }
    let pile = [...(gameState.drawPile || [])];
    if (pile.length === 0) pile = shuffle([...(gameState.discard || []).slice(0,-1)]);
    const penalty = pile[0];
    const newPile = pile.slice(1);
    const buyerHand = [...(gameState.hands[buyerId] || []), topCard, penalty];
    await writeState({
      [`hands/${buyerId}`]: buyerHand,
      discard: discard.slice(0, -1),
      drawPile: newPile,
      [`buys/${buyerId}`]: (buys[buyerId] || 0) + 1,
      lastAction: `${players.find(p=>p.id===buyerId)?.name} bought ${topCard.value}${topCard.suit}`,
    });
    setBuyDialog(false);
    setMeldError("");
  }

  // ── Select cards ──
  function toggleCard(cardId) {
    setSelectedCards(sel =>
      sel.includes(cardId) ? sel.filter(id => id !== cardId) : [...sel, cardId]
    );
    setMeldError("");
  }

  // ── Add to meld draft ──
  function addToMeldDraft(type) {
    if (!selectedCards.length) { setMeldError("Select cards first"); return; }
    const cards = myHand.filter(c => selectedCards.includes(c.id));
    if (!validateMeld(type, cards)) {
      setMeldError(`Invalid ${type}! ${type === "set" ? "Need 3+ of same value" : "Need 4+ same suit in sequence"}`);
      return;
    }
    setMeldDraft(d => [...d, { type, cards }]);
    setSelectedCards([]);
    setMeldError("");
  }

  // ── Go down ──
  async function goDown() {
    if (!isMyTurn || gameState.phase !== "discard") { setMeldError("Not your turn or draw first!"); return; }
    if (hasGoneDown) { setMeldError("You already went down!"); return; }
    if (!meldDraft.length) { setMeldError("Prepare your melds first"); return; }
    const reqSets = handDef.melds.filter(r=>r.type==="set").reduce((s,r)=>s+r.count,0);
    const reqRuns = handDef.melds.filter(r=>r.type==="run").reduce((s,r)=>s+r.count,0);
    const draftSets = meldDraft.filter(m=>m.type==="set").length;
    const draftRuns = meldDraft.filter(m=>m.type==="run").length;
    if (draftSets < reqSets || draftRuns < reqRuns) {
      setMeldError(`Need ${reqSets} set(s) and ${reqRuns} run(s) for this hand!`);
      return;
    }
    const meldedIds = meldDraft.flatMap(m => m.cards.map(c => c.id));
    const newHand = myHand.filter(c => !meldedIds.includes(c.id));
    const newMelds = [...myMelds, ...meldDraft];
    const updates = {
      [`hands/${playerId}`]: newHand,
      [`melds/${playerId}`]: newMelds,
      lastAction: `${players.find(p=>p.id===playerId)?.name} went down!`,
    };
    if (newHand.length === 0) await endHand(updates, playerId);
    else await writeState(updates);
    setMeldDraft([]);
    setSelectedCards([]);
  }

  // ── Lay off ──
  async function layOff() {
    if (!layoffTarget) { setMeldError("Select a meld to lay off onto"); return; }
    if (!selectedCards.length) { setMeldError("Select cards to lay off"); return; }
    if (!hasGoneDown) { setMeldError("Go down before laying off!"); return; }
    const { ownerId, meldIdx } = layoffTarget;
    const allMelds = gameState.melds || {};
    const targetMeld = allMelds[ownerId]?.[meldIdx];
    if (!targetMeld) return;
    const cards = myHand.filter(c => selectedCards.includes(c.id));
    let newMeldCards = [...targetMeld.cards];
    for (const card of cards) {
      const test = [...newMeldCards, card];
      if (!validateMeld(targetMeld.type, test)) {
        setMeldError(`Can't lay off ${card.value}${card.suit} onto that meld!`);
        return;
      }
      newMeldCards = test;
    }
    const meldedIds = cards.map(c => c.id);
    const newHand = myHand.filter(c => !meldedIds.includes(c.id));
    const ownerMelds = [...(allMelds[ownerId] || [])];
    ownerMelds[meldIdx] = { ...targetMeld, cards: newMeldCards };
    const updates = {
      [`hands/${playerId}`]: newHand,
      [`melds/${ownerId}`]: ownerMelds,
      lastAction: `${players.find(p=>p.id===playerId)?.name} laid off cards`,
    };
    if (newHand.length === 0) await endHand(updates, playerId);
    else await writeState(updates);
    setSelectedCards([]);
    setLayoffTarget(null);
  }

  // ── Joker swap ──
  async function jokerSwap() {
    if (!layoffTarget) { setMeldError("Select a meld with a joker"); return; }
    if (selectedCards.length !== 1) { setMeldError("Select exactly 1 natural card"); return; }
    const { ownerId, meldIdx } = layoffTarget;
    const allMelds = gameState.melds || {};
    const targetMeld = allMelds[ownerId]?.[meldIdx];
    if (!targetMeld) return;
    const naturalCard = myHand.find(c => c.id === selectedCards[0]);
    if (!naturalCard || isWild(naturalCard)) { setMeldError("Must use a natural card"); return; }
    const jokerIdx = targetMeld.cards.findIndex(c => isWild(c));
    if (jokerIdx === -1) { setMeldError("No joker in that meld!"); return; }
    const newMeldCards = [...targetMeld.cards];
    const jokerCard = newMeldCards[jokerIdx];
    newMeldCards[jokerIdx] = naturalCard;
    if (!validateMeld(targetMeld.type, newMeldCards)) { setMeldError("That card doesn't fit!"); return; }
    const ownerMelds = [...(allMelds[ownerId] || [])];
    ownerMelds[meldIdx] = { ...targetMeld, cards: newMeldCards };
    const newHand = myHand.filter(c => c.id !== naturalCard.id);
    newHand.push(jokerCard);
    await writeState({
      [`hands/${playerId}`]: newHand,
      [`melds/${ownerId}`]: ownerMelds,
      lastAction: `${players.find(p=>p.id===playerId)?.name} swapped a joker!`,
    });
    setSelectedCards([]);
    setLayoffTarget(null);
  }

  // ── Discard ──
  async function discardCard() {
    if (!isMyTurn || gameState.phase !== "discard") { setMeldError("Not your turn or draw first!"); return; }
    if (selectedCards.length !== 1) { setMeldError("Select exactly 1 card to discard"); return; }
    const card = myHand.find(c => c.id === selectedCards[0]);
    if (!card) return;
    const newHand = myHand.filter(c => c.id !== card.id);
    const newDiscard = [...(gameState.discard || []), card];
    if (newHand.length === 0) {
      await endHand({ [`hands/${playerId}`]: newHand, discard: newDiscard }, playerId);
    } else {
      const nextIdx = (gameState.currentPlayerIdx + 1) % players.length;
      await writeState({
        [`hands/${playerId}`]: newHand,
        discard: newDiscard,
        currentPlayerIdx: nextIdx,
        phase: "draw",
        lastAction: `${players.find(p=>p.id===playerId)?.name} discarded ${card.value}${card.suit}`,
      });
    }
    setSelectedCards([]);
    setMeldError("");
    setMeldDraft([]);
  }

  // ── End hand ──
  async function endHand(extraUpdates, winnerId) {
    const snap = await get(gsRef);
    const gs = snap.val();
    const lastHandScores = {};
    players.forEach(p => {
      lastHandScores[p.id] = p.id === winnerId ? 0 : handScore(gs.hands?.[p.id] || []);
    });
    const newScores = {};
    players.forEach(p => {
      newScores[p.id] = (gs.scores?.[p.id] || 0) + lastHandScores[p.id];
    });
    const newHandScores = {};
    players.forEach(p => {
      newHandScores[p.id] = [...(gs.handScores?.[p.id] || []), lastHandScores[p.id]];
    });
    await update(gsRef, {
      ...extraUpdates,
      scores: newScores,
      handScores: newHandScores,
      lastHandScores,
      lastWinner: players.find(p => p.id === winnerId),
      handOver: true,
      phase: "over",
      lastAction: `${players.find(p=>p.id===winnerId)?.name} went out!`,
    });
  }

  // ── Next hand / game end ──
  async function startNextHand() {
    const nextHandIdx = gameState.handIdx + 1;
    if (nextHandIdx >= HANDS.length) {
      await update(ref(db, `rooms/${roomCode}/gameState`), { gameOver: true, handOver: false });
      setScreen("gameEnd");
      return;
    }
    const { hands, drawPile, discard } = dealHand(players, nextHandIdx);
    const firstIdx = (gameState.currentPlayerIdx + 1) % players.length;
    await update(gsRef, {
      handIdx: nextHandIdx,
      currentPlayerIdx: firstIdx,
      phase: "draw",
      hands,
      drawPile,
      discard,
      melds: {},
      buys: Object.fromEntries(players.map(p => [p.id, 0])),
      handOver: false,
      lastHandScores: null,
      lastWinner: null,
      lastAction: `Hand ${nextHandIdx + 1}: ${HANDS[nextHandIdx].label}. ${players[firstIdx].name}'s turn!`,
    });
    setHandEndData(null);
    setMeldDraft([]);
    setSelectedCards([]);
    setLayoffTarget(null);
    setScreen("game");
  }

  // ── Drag handlers ──
  function onDragStart(idx) { setDragIdx(idx); }
  function onDragEnter(idx) { setDragOverIdx(idx); }
  function onDragEnd() {
    if (dragIdx !== null && dragOverIdx !== null && dragIdx !== dragOverIdx) {
      setHandOrder(prev => {
        const next = [...prev];
        const [moved] = next.splice(dragIdx, 1);
        next.splice(dragOverIdx, 0, moved);
        return next;
      });
      setSortMode("manual");
    }
    setDragIdx(null);
    setDragOverIdx(null);
  }

  if (!gameState) {
    return (
      <div style={{ minHeight:"100vh", background:`radial-gradient(ellipse at center,${felt},${green})`, display:"flex", alignItems:"center", justifyContent:"center" }}>
        <div style={{ color: cream, fontSize: 20, fontFamily: "Georgia" }}>Loading game...</div>
      </div>
    );
  }

  // ── Hand end screen ──
  if (screen === "handEnd" && handEndData) {
    const isGameOver = gameState.handIdx >= HANDS.length - 1;
    const isHost = playerId === 0;
    return (
      <div style={{ minHeight:"100vh", background:`radial-gradient(ellipse at center,${felt},${green})`, display:"flex", alignItems:"center", justifyContent:"center", fontFamily:"Georgia,serif", padding:20 }}>
        <div style={{ background:cream, borderRadius:16, padding:32, width:"100%", maxWidth:440, boxShadow:"0 8px 40px #0008" }}>
          <h2 style={{ color:green, textAlign:"center", margin:"0 0 4px" }}>🎉 Hand {handEndData.handIdx+1} Over!</h2>
          <p style={{ color:"#6b7280", textAlign:"center", marginTop:0 }}>{handEndData.winner?.name} went out!</p>
          <table style={{ width:"100%", borderCollapse:"collapse", marginBottom:20 }}>
            <thead>
              <tr style={{ borderBottom:"2px solid #d1fae5" }}>
                <th style={{ textAlign:"left", padding:"6px 8px", color:green }}>Player</th>
                <th style={{ textAlign:"right", padding:"6px 8px", color:green }}>This Hand</th>
                <th style={{ textAlign:"right", padding:"6px 8px", color:green }}>Total</th>
              </tr>
            </thead>
            <tbody>
              {players.map(p => (
                <tr key={p.id} style={{ background: p.id===handEndData.winner?.id ? "#d1fae5":"transparent" }}>
                  <td style={{ padding:"8px", fontWeight: p.id===handEndData.winner?.id?700:400 }}>
                    {p.id===handEndData.winner?.id?"🏆 ":""}{p.name}{p.id===playerId?" (you)":""}
                  </td>
                  <td style={{ textAlign:"right", padding:"8px", color:"#dc2626", fontWeight:700 }}>
                    {handEndData.handScores?.[p.id] ?? "—"}
                  </td>
                  <td style={{ textAlign:"right", padding:"8px", fontWeight:700 }}>
                    {gameState.scores?.[p.id] ?? 0}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {isHost ? (
            <button onClick={startNextHand} style={{ width:"100%", padding:"14px 0", borderRadius:10, border:"none", background:`linear-gradient(135deg,${gold},#d97706)`, color:"white", fontSize:18, fontWeight:700, cursor:"pointer" }}>
              {isGameOver ? "See Final Results" : `Deal Hand ${handEndData.handIdx+2}: ${HANDS[handEndData.handIdx+1]?.label} ▶`}
            </button>
          ) : (
            <div style={{ textAlign:"center", color:"#6b7280", fontSize:14, padding:"12px 0" }}>
              ⏳ Waiting for host to deal next hand...
            </div>
          )}
        </div>
      </div>
    );
  }

  // ── Game end screen ──
  if (screen === "gameEnd" || gameState.gameOver) {
    const sorted = [...players].sort((a,b) => (gameState.scores?.[a.id]||0)-(gameState.scores?.[b.id]||0));
    return (
      <div style={{ minHeight:"100vh", background:`radial-gradient(ellipse at center,${felt},${green})`, display:"flex", alignItems:"center", justifyContent:"center", fontFamily:"Georgia,serif", padding:20 }}>
        <div style={{ background:cream, borderRadius:16, padding:32, width:"100%", maxWidth:480, boxShadow:"0 8px 40px #0008" }}>
          <h1 style={{ color:green, textAlign:"center", margin:"0 0 4px", fontSize:32 }}>🏆 Game Over!</h1>
          <p style={{ textAlign:"center", color:"#6b7280", marginTop:0 }}>
            {sorted[0].name} wins with {gameState.scores?.[sorted[0].id]} points!
          </p>
          <table style={{ width:"100%", borderCollapse:"collapse", marginBottom:20 }}>
            <thead>
              <tr style={{ borderBottom:"2px solid #d1fae5" }}>
                <th style={{ textAlign:"left", padding:8, color:green }}>Rank</th>
                <th style={{ textAlign:"left", padding:8, color:green }}>Player</th>
                {HANDS.map((_,i) => <th key={i} style={{ textAlign:"right", padding:8, color:green, fontSize:12 }}>H{i+1}</th>)}
                <th style={{ textAlign:"right", padding:8, color:green }}>Total</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((p,rank) => (
                <tr key={p.id} style={{ background: rank===0?"#fef9c3":"transparent" }}>
                  <td style={{ padding:8, fontSize:20 }}>{["🥇","🥈","🥉","4️⃣","5️⃣","6️⃣","7️⃣","8️⃣"][rank]}</td>
                  <td style={{ padding:8, fontWeight:700 }}>{p.name}{p.id===playerId?" (you)":""}</td>
                  {(gameState.handScores?.[p.id]||[]).map((s,i) => (
                    <td key={i} style={{ textAlign:"right", padding:8, fontSize:12, color:s===0?"#16a34a":"#dc2626" }}>{s}</td>
                  ))}
                  <td style={{ textAlign:"right", padding:8, fontWeight:700, fontSize:18 }}>{gameState.scores?.[p.id]||0}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // ── Main game screen ──
  const topDiscard = gameState.discard?.slice(-1)[0];
  const reqSets = handDef?.melds.filter(r=>r.type==="set").reduce((s,r)=>s+r.count,0)||0;
  const reqRuns = handDef?.melds.filter(r=>r.type==="run").reduce((s,r)=>s+r.count,0)||0;
  const draftSets = meldDraft.filter(m=>m.type==="set").length;
  const draftRuns = meldDraft.filter(m=>m.type==="run").length;
  const meldReady = draftSets >= reqSets && draftRuns >= reqRuns && meldDraft.length > 0;
  const curPlayerName = players.find(p=>p.id===gameState.currentPlayerIdx)?.name || "...";
  const allMelds = gameState.melds || {};

  return (
    <div style={{
      minHeight:"100vh",
      background:`radial-gradient(ellipse at 50% 30%,${felt},${green})`,
      fontFamily:"Georgia,serif", display:"flex", flexDirection:"column",
      color:cream, userSelect:"none",
    }}>
      {/* Header */}
      <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", padding:"10px 14px", background:"#0006", borderBottom:"1px solid #ffffff22" }}>
        <div>
          <span style={{ color:gold, fontWeight:700, fontSize:17 }}>LIVERPOOL</span>
          <span style={{ color:"#a7f3d0", fontSize:11, marginLeft:8 }}>
            Hand {(gameState.handIdx||0)+1}/8 · {handDef?.label}
          </span>
        </div>
        <button onClick={()=>setShowScores(s=>!s)} style={{ background:"#ffffff22", border:"1px solid #ffffff33", color:cream, borderRadius:8, padding:"4px 10px", cursor:"pointer", fontSize:12 }}>
          Scores
        </button>
      </div>

      {/* Score panel */}
      {showScores && (
        <div style={{ background:"#0009", padding:10, borderBottom:"1px solid #ffffff22" }}>
          <div style={{ display:"flex", gap:12, justifyContent:"center", flexWrap:"wrap" }}>
            {players.map(p => (
              <div key={p.id} style={{ textAlign:"center" }}>
                <div style={{ color:"#a7f3d0", fontSize:11 }}>{p.name}{p.id===playerId?" ★":""}</div>
                <div style={{ color:gold, fontWeight:700, fontSize:18 }}>{gameState.scores?.[p.id]||0}</div>
                <div style={{ color:"#6ee7b7", fontSize:10 }}>Buys:{gameState.buys?.[p.id]||0}/3</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Turn banner */}
      <div style={{ background:`linear-gradient(90deg,#d97706,${gold})`, padding:"7px 14px", textAlign:"center" }}>
        <span style={{ fontWeight:700, color:"white", fontSize:15 }}>
          {isMyTurn ? "⭐ Your Turn" : `${curPlayerName}'s Turn`}
        </span>
        <span style={{ color:"#fff9", fontSize:12, marginLeft:10 }}>
          {isMyTurn ? (gameState.phase==="draw" ? "Draw a card" : "Meld or Discard") : "Wait for your turn"}
        </span>
      </div>

      {/* Last action */}
      {gameState.lastAction && (
        <div style={{ background:"#00000044", padding:"5px 14px", fontSize:12, color:"#d1fae5", textAlign:"center" }}>
          {gameState.lastAction}
        </div>
      )}
      {meldError && (
        <div style={{ background:"#7f1d1d88", padding:"5px 14px", fontSize:12, color:"#fca5a5", textAlign:"center" }}>
          ⚠ {meldError}
        </div>
      )}

      {/* Draw / Discard / Buy */}
      <div style={{ display:"flex", alignItems:"center", justifyContent:"center", gap:24, padding:"12px 14px 6px" }}>
        {/* Draw pile */}
        <div style={{ textAlign:"center" }}>
          <div style={{ color:"#a7f3d0", fontSize:10, marginBottom:3 }}>DRAW ({gameState.drawPile?.length||0})</div>
          <div onClick={isMyTurn && gameState.phase==="draw" ? drawFromDeck : undefined} style={{ cursor: isMyTurn && gameState.phase==="draw" ? "pointer":"default" }}>
            <CardEl card={{ id:-1, value:"?", suit:"★" }} faceDown />
          </div>
        </div>

        {/* Discard pile */}
        <div style={{ textAlign:"center" }}>
          <div style={{ color:"#a7f3d0", fontSize:10, marginBottom:3 }}>DISCARD</div>
          {topDiscard ? (
            <div onClick={isMyTurn && gameState.phase==="draw" ? drawFromDiscard : undefined} style={{ cursor: isMyTurn && gameState.phase==="draw" ? "pointer":"default" }}>
              <CardEl card={topDiscard} />
            </div>
          ) : (
            <div style={{ width:58, height:84, borderRadius:8, border:"2px dashed #ffffff44" }} />
          )}
        </div>

        {/* Buy button */}
        <div style={{ textAlign:"center" }}>
          <div style={{ color:"#a7f3d0", fontSize:10, marginBottom:3 }}>BUY</div>
          <button
            onClick={() => { setMeldError(""); setBuyDialog(true); }}
            disabled={!topDiscard || gameState.phase!=="draw"}
            style={{
              background: topDiscard && gameState.phase==="draw" ? "#7c3aed":"#ffffff22",
              border:"none", borderRadius:8, color:"white", padding:"8px 12px",
              cursor: topDiscard && gameState.phase==="draw" ? "pointer":"not-allowed",
              fontSize:12, fontFamily:"Georgia",
            }}
          >Buy Card</button>
          <div style={{ color:"#6ee7b7", fontSize:10, marginTop:2 }}>
            {gameState.buys?.[playerId]||0}/3 used
          </div>
        </div>
      </div>

      {/* Other players' hand sizes */}
      <div style={{ display:"flex", gap:8, justifyContent:"center", padding:"4px 14px", flexWrap:"wrap" }}>
        {players.filter(p=>p.id!==playerId).map(p => (
          <div key={p.id} style={{ fontSize:11, color: p.id===gameState.currentPlayerIdx?"#fde68a":"#a7f3d0" }}>
            {p.name}: {gameState.hands?.[p.id]?.length||0} cards
            {(gameState.melds?.[p.id]?.length||0)>0 ? " ✓down":""}
          </div>
        ))}
      </div>

      {/* All melds on table */}
      {Object.entries(allMelds).map(([ownerId, ownerMelds]) => {
        if (!ownerMelds?.length) return null;
        const owner = players.find(p=>p.id===parseInt(ownerId));
        return (
          <div key={ownerId} style={{ padding:"3px 14px" }}>
            <div style={{ color: parseInt(ownerId)===playerId?"#fde68a":"#a7f3d0", fontSize:10, marginBottom:3 }}>
              {parseInt(ownerId)===playerId?"Your melds":owner?.name+"'s melds"}:
            </div>
            <div style={{ display:"flex", flexWrap:"wrap", gap:8 }}>
              {ownerMelds.map((meld,mIdx) => {
                const isTarget = layoffTarget?.ownerId===parseInt(ownerId) && layoffTarget?.meldIdx===mIdx;
                return (
                  <div key={mIdx}
                    onClick={() => {
                      if (!isMyTurn) return;
                      setLayoffTarget(isTarget ? null : { ownerId:parseInt(ownerId), meldIdx });
                    }}
                    style={{
                      display:"flex", gap:2, padding:"5px 7px", borderRadius:8,
                      background: isTarget?"#065f4633":"#ffffff11",
                      border: isTarget?"2px solid #34d399":"1px solid #ffffff22",
                      cursor: isMyTurn?"pointer":"default",
                    }}
                  >
                    <span style={{ color:"#6ee7b7", fontSize:9, alignSelf:"center", marginRight:2 }}>{meld.type}</span>
                    {(meld.cards||[]).map(c => <CardEl key={c.id} card={c} small />)}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}

      {/* Meld draft */}
      {meldDraft.length > 0 && (
        <div style={{ padding:"3px 14px" }}>
          <div style={{ color:"#fbbf24", fontSize:10, marginBottom:3 }}>
            Draft ({draftSets}/{reqSets} sets · {draftRuns}/{reqRuns} runs):
          </div>
          <div style={{ display:"flex", flexWrap:"wrap", gap:8 }}>
            {meldDraft.map((meld,i) => (
              <div key={i} style={{ display:"flex", gap:2, padding:"5px 7px", borderRadius:8, background:"#fbbf2422", border:"1px solid #fbbf24" }}>
                <span style={{ color:"#fbbf24", fontSize:9, alignSelf:"center", marginRight:2 }}>{meld.type}</span>
                {meld.cards.map(c => <CardEl key={c.id} card={c} small />)}
                <button onClick={()=>setMeldDraft(d=>d.filter((_,j)=>j!==i))} style={{ background:"none", border:"none", color:"#fca5a5", cursor:"pointer", fontSize:14, padding:"0 3px" }}>×</button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Action buttons */}
      {isMyTurn && gameState.phase==="discard" && (
        <div style={{ padding:"6px 14px", display:"flex", flexWrap:"wrap", gap:6, justifyContent:"center" }}>
          {!hasGoneDown && (
            <>
              <button onClick={()=>addToMeldDraft("set")} style={btn("#1e40af")}>+ Set</button>
              <button onClick={()=>addToMeldDraft("run")} style={btn("#065f46")}>+ Run</button>
              {meldReady && <button onClick={goDown} style={btn("#7c3aed")}>▼ Go Down!</button>}
            </>
          )}
          {hasGoneDown && (
            <>
              <button onClick={layOff} disabled={!layoffTarget} style={btn("#065f46", !!layoffTarget)}>Lay Off</button>
              <button onClick={jokerSwap} disabled={!layoffTarget} style={btn("#1e40af", !!layoffTarget)}>Swap Joker</button>
            </>
          )}
          <button onClick={discardCard} disabled={selectedCards.length!==1} style={btn("#991b1b", selectedCards.length===1)}>
            Discard ✓
          </button>
        </div>
      )}

      {/* My hand */}
      <div style={{ flex:1, padding:"6px 14px 20px", overflow:"auto" }}>
        {/* Sort controls */}
        <div style={{ display:"flex", alignItems:"center", gap:5, marginBottom:6, flexWrap:"wrap" }}>
          <span style={{ color:"#a7f3d0", fontSize:10 }}>Sort:</span>
          {["manual","value","suit"].map(mode => (
            <button key={mode} onClick={()=>changeSortMode(mode)} style={{
              padding:"2px 8px", borderRadius:5, border:"1px solid",
              borderColor: sortMode===mode?"#f59e0b":"#ffffff33",
              background: sortMode===mode?"#f59e0b22":"transparent",
              color: sortMode===mode?"#f59e0b":"#a7f3d0",
              fontSize:10, cursor:"pointer", fontFamily:"Georgia",
            }}>
              {mode==="manual"?"✋ Manual":mode==="value"?"# Value":"♠ Suit"}
            </button>
          ))}
          <span style={{ color:"#6ee7b7", fontSize:10, marginLeft:4 }}>
            {myHand.length} cards {sortMode==="manual"?"· drag to reorder":""}
          </span>
          {selectedCards.length>0 && (
            <button onClick={()=>setSelectedCards([])} style={{ marginLeft:"auto", background:"none", border:"none", color:"#fca5a5", cursor:"pointer", fontSize:11 }}>
              Clear ({selectedCards.length})
            </button>
          )}
        </div>

        {/* Cards */}
        <div style={{ display:"flex", flexWrap:"wrap", gap:5 }}>
          {handOrder.map((cardId, idx) => {
            const card = myHand.find(c=>c.id===cardId);
            if (!card) return null;
            return (
              <div key={card.id}
                draggable={sortMode==="manual"}
                onDragStart={()=>onDragStart(idx)}
                onDragEnter={()=>onDragEnter(idx)}
                onDragOver={e=>e.preventDefault()}
                onDragEnd={onDragEnd}
                style={{
                  opacity: dragIdx===idx ? 0.4:1,
                  borderLeft: dragOverIdx===idx&&dragIdx!==null?"3px solid #f59e0b":"3px solid transparent",
                  borderRadius:10, transition:"opacity 0.1s",
                  cursor: sortMode==="manual"?"grab":"pointer",
                }}
              >
                <CardEl card={card} selected={selectedCards.includes(card.id)} onClick={()=>toggleCard(card.id)} />
              </div>
            );
          })}
        </div>
      </div>

      {/* Buy dialog */}
      {buyDialog && (
        <div style={{ position:"fixed", inset:0, background:"#000000cc", display:"flex", alignItems:"center", justifyContent:"center", zIndex:100 }}>
          <div style={{ background:cream, borderRadius:16, padding:24, maxWidth:360, width:"90%", boxShadow:"0 8px 40px #000a" }}>
            <h3 style={{ color:green, margin:"0 0 8px", textAlign:"center" }}>Who's Buying?</h3>
            <div style={{ display:"flex", justifyContent:"center", marginBottom:12 }}>
              {topDiscard && <CardEl card={topDiscard} />}
            </div>
            <p style={{ color:"#6b7280", fontSize:12, textAlign:"center", margin:"0 0 14px" }}>
              Select a player to buy this card (+1 penalty card from deck)
            </p>
            <div style={{ display:"flex", flexDirection:"column", gap:7, marginBottom:10 }}>
              {players.map(p => {
                const used = gameState.buys?.[p.id]||0;
                const full = used >= 3;
                return (
                  <button key={p.id} onClick={()=>confirmBuy(p.id)} disabled={full} style={{
                    padding:"9px 14px", borderRadius:8, border:"none",
                    background: full?"#e5e7eb":`linear-gradient(135deg,${gold},#d97706)`,
                    color: full?"#9ca3af":"white",
                    fontWeight:700, cursor:full?"not-allowed":"pointer",
                    fontSize:14, fontFamily:"Georgia",
                  }}>
                    {p.name}{p.id===playerId?" (you)":""} {full?"(no buys left)":`(${used}/3 used)`}
                  </button>
                );
              })}
            </div>
            <button onClick={()=>setBuyDialog(false)} style={{ width:"100%", padding:"9px 0", borderRadius:8, border:"2px solid #d1fae5", background:"white", color:green, fontWeight:700, cursor:"pointer", fontSize:14 }}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function btn(bg, active=true) {
  return {
    padding:"7px 14px", borderRadius:8, border:"none",
    background: active?bg:"#ffffff22",
    color:"white", cursor:active?"pointer":"not-allowed",
    fontWeight:700, fontSize:13, fontFamily:"Georgia",
    opacity:active?1:0.5,
  };
}
