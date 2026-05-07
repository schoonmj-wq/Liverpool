import { useState, useEffect } from "react";
import { db } from "./firebase";
import { ref, set, get, onValue, update } from "firebase/database";
import { dealHand, HANDS } from "./gameLogic";
import Game from "./Game";

const green = "#1b4332";
const felt = "#2d6a4f";
const gold = "#f59e0b";
const cream = "#fef9ef";

function generateRoomCode() {
  return Math.random().toString(36).substring(2, 6).toUpperCase();
}

export default function App() {
  const [screen, setScreen] = useState("home"); // home | lobby | game
  const [playerName, setPlayerName] = useState("");
  const [roomCode, setRoomCode] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [playerId, setPlayerId] = useState(null);
  const [room, setRoom] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  // Listen to room changes
  useEffect(() => {
    if (!roomCode) return;
    const roomRef = ref(db, `rooms/${roomCode}`);
    const unsub = onValue(roomRef, snap => {
      const data = snap.val();
      if (!data) return;
      setRoom(data);
      if (data.phase === "playing" && screen === "lobby") {
        setScreen("game");
      }
    });
    return () => unsub();
  }, [roomCode]);

  async function createRoom() {
    if (!playerName.trim()) { setError("Enter your name first"); return; }
    setLoading(true);
    setError("");
    const code = generateRoomCode();
    const pid = 0;
    const roomData = {
      code,
      phase: "lobby",
      hostId: pid,
      players: { [pid]: { id: pid, name: playerName.trim() } },
      gameState: null,
    };
    await set(ref(db, `rooms/${code}`), roomData);
    setRoomCode(code);
    setPlayerId(pid);
    setRoom(roomData);
    setScreen("lobby");
    setLoading(false);
  }

  async function joinRoom() {
    if (!playerName.trim()) { setError("Enter your name first"); return; }
    if (!joinCode.trim()) { setError("Enter a room code"); return; }
    setLoading(true);
    setError("");
    const code = joinCode.toUpperCase().trim();
    const snap = await get(ref(db, `rooms/${code}`));
    if (!snap.exists()) { setError("Room not found — check the code"); setLoading(false); return; }
    const data = snap.val();
    if (data.phase !== "lobby") { setError("That game has already started"); setLoading(false); return; }
    const existingIds = Object.keys(data.players || {}).map(Number);
    if (existingIds.length >= 8) { setError("Room is full (max 8 players)"); setLoading(false); return; }
    const pid = existingIds.length;
    await update(ref(db, `rooms/${code}/players`), { [pid]: { id: pid, name: playerName.trim() } });
    setRoomCode(code);
    setPlayerId(pid);
    setScreen("lobby");
    setLoading(false);
  }

  async function startGame() {
    const players = Object.values(room.players);
    if (players.length < 2) { setError("Need at least 2 players to start"); return; }
    const { hands, drawPile, discard } = dealHand(players, 0);
    const gameState = {
      handIdx: 0,
      currentPlayerIdx: 0,
      phase: "draw",
      hands,
      drawPile,
      discard,
      melds: {},
      buys: Object.fromEntries(players.map(p => [p.id, 0])),
      scores: Object.fromEntries(players.map(p => [p.id, 0])),
      handScores: Object.fromEntries(players.map(p => [p.id, []])),
      lastAction: `Game started! ${players[0].name}'s turn.`,
    };
    await update(ref(db, `rooms/${roomCode}`), { phase: "playing", gameState });
  }

  // ── Home screen ──
  if (screen === "home") {
    return (
      <div style={{
        minHeight: "100vh",
        background: `radial-gradient(ellipse at center, ${felt} 0%, ${green} 100%)`,
        display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
        fontFamily: "Georgia, serif", padding: 20,
      }}>
        <div style={{ textAlign: "center", marginBottom: 32 }}>
          <div style={{ fontSize: 56, marginBottom: 8 }}>🃏</div>
          <h1 style={{ color: gold, fontSize: 44, margin: 0, letterSpacing: 3, textShadow: "0 2px 12px #0009" }}>
            LIVERPOOL
          </h1>
          <p style={{ color: "#a7f3d0", fontSize: 15, margin: "8px 0 0" }}>
            8 Hands · 2 Decks · Low score wins
          </p>
        </div>

        <div style={{
          background: cream, borderRadius: 16, padding: 28, width: "100%", maxWidth: 380,
          boxShadow: "0 8px 40px #0008",
        }}>
          <input
            placeholder="Your name"
            value={playerName}
            onChange={e => { setPlayerName(e.target.value); setError(""); }}
            style={inputStyle}
            maxLength={20}
          />

          <button onClick={createRoom} disabled={loading} style={{
            ...bigBtn(gold), marginBottom: 12,
          }}>
            🏠 Create New Room
          </button>

          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
            <div style={{ flex: 1, height: 1, background: "#d1fae5" }} />
            <span style={{ color: "#9ca3af", fontSize: 13 }}>or join existing</span>
            <div style={{ flex: 1, height: 1, background: "#d1fae5" }} />
          </div>

          <input
            placeholder="Room code (e.g. KXQT)"
            value={joinCode}
            onChange={e => { setJoinCode(e.target.value.toUpperCase()); setError(""); }}
            style={{ ...inputStyle, letterSpacing: 4, textAlign: "center", fontWeight: 700 }}
            maxLength={4}
          />
          <button onClick={joinRoom} disabled={loading} style={bigBtn("#1e40af")}>
            🚪 Join Room
          </button>

          {error && (
            <div style={{ color: "#dc2626", fontSize: 13, textAlign: "center", marginTop: 12 }}>
              ⚠ {error}
            </div>
          )}
        </div>
      </div>
    );
  }

  // ── Lobby screen ──
  if (screen === "lobby") {
    const players = room ? Object.values(room.players) : [];
    const isHost = playerId === room?.hostId;
    return (
      <div style={{
        minHeight: "100vh",
        background: `radial-gradient(ellipse at center, ${felt} 0%, ${green} 100%)`,
        display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
        fontFamily: "Georgia, serif", padding: 20,
      }}>
        <div style={{
          background: cream, borderRadius: 16, padding: 28, width: "100%", maxWidth: 400,
          boxShadow: "0 8px 40px #0008",
        }}>
          <h2 style={{ color: green, textAlign: "center", margin: "0 0 4px" }}>Game Lobby</h2>

          {/* Room code */}
          <div style={{
            background: green, borderRadius: 10, padding: "12px 16px", textAlign: "center",
            marginBottom: 20,
          }}>
            <div style={{ color: "#a7f3d0", fontSize: 11, marginBottom: 4 }}>ROOM CODE — share with friends</div>
            <div style={{ color: gold, fontSize: 40, fontWeight: 700, letterSpacing: 8 }}>{roomCode}</div>
            <div style={{ color: "#6ee7b7", fontSize: 11, marginTop: 4 }}>
              Go to <strong style={{ color: "white" }}>liverpool-ashy.vercel.app</strong> and enter this code
            </div>
          </div>

          {/* Player list */}
          <div style={{ marginBottom: 20 }}>
            <div style={{ color: "#6b7280", fontSize: 12, marginBottom: 8 }}>
              Players ({players.length}/8):
            </div>
            {players.map(p => (
              <div key={p.id} style={{
                display: "flex", alignItems: "center", gap: 8,
                padding: "8px 12px", borderRadius: 8,
                background: p.id === playerId ? "#d1fae5" : "#f3f4f6",
                marginBottom: 6,
              }}>
                <span style={{ fontSize: 18 }}>{p.id === room.hostId ? "👑" : "🃏"}</span>
                <span style={{ fontWeight: p.id === playerId ? 700 : 400, color: green }}>
                  {p.name} {p.id === playerId ? "(you)" : ""}
                </span>
              </div>
            ))}
            {players.length < 8 && (
              <div style={{
                padding: "8px 12px", borderRadius: 8, border: "2px dashed #d1fae5",
                color: "#9ca3af", fontSize: 13, textAlign: "center",
              }}>
                Waiting for more players...
              </div>
            )}
          </div>

          {isHost ? (
            <>
              <button
                onClick={startGame}
                disabled={players.length < 2}
                style={bigBtn(players.length >= 2 ? gold : "#9ca3af")}
              >
                {players.length < 2 ? "Waiting for players..." : "▶ Start Game"}
              </button>
              {error && <div style={{ color: "#dc2626", fontSize: 13, textAlign: "center", marginTop: 8 }}>⚠ {error}</div>}
            </>
          ) : (
            <div style={{ textAlign: "center", color: "#6b7280", fontSize: 14, padding: "12px 0" }}>
              ⏳ Waiting for host to start the game...
            </div>
          )}
        </div>
      </div>
    );
  }

  // ── Game screen ──
  if (screen === "game") {
    return (
      <Game
        roomCode={roomCode}
        playerId={playerId}
        players={room?.players ? Object.values(room.players) : []}
      />
    );
  }

  return null;
}

const inputStyle = {
  width: "100%", padding: "11px 14px", borderRadius: 8, border: "2px solid #d1fae5",
  marginBottom: 12, fontSize: 16, fontFamily: "Georgia, serif", boxSizing: "border-box",
  outline: "none",
};

function bigBtn(bg) {
  return {
    width: "100%", padding: "13px 0", borderRadius: 10, border: "none",
    background: bg, color: "white", fontSize: 16, fontWeight: 700,
    cursor: "pointer", fontFamily: "Georgia, serif", letterSpacing: 0.5,
  };
}
