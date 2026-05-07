import { initializeApp } from "firebase/app";
import { getDatabase } from "firebase/database";

const firebaseConfig = {
  apiKey: "AIzaSyB9lDHZ8pj9lfBZYz-jcRjo8RS3d-I372o",
  authDomain: "liverpool-card-game.firebaseapp.com",
  databaseURL: "https://liverpool-card-game-default-rtdb.firebaseio.com",
  projectId: "liverpool-card-game",
  storageBucket: "liverpool-card-game.firebasestorage.app",
  messagingSenderId: "546567387466",
  appId: "1:546567387466:web:3bee5fb1abf1c43ca369b3"
};

const app = initializeApp(firebaseConfig);
export const db = getDatabase(app);
