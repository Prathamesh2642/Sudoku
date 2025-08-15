import React, { useEffect, useRef, useState } from "react";

/**
 * SudokuApp.jsx
 * Complete single-file Sudoku application component.
 *
 * Includes:
 * - Responsive layout (no half-screen on laptops)
 * - Pencil notes (colored) with auto-prune on placements in row/col/box
 * - Immediate duplicate conflict animation (transient pulse)
 * - Persistent mistake highlighting
 * - Timer reset on New
 * - Save status reset on New (localStorage cleared)
 * - Keypad visibility fixes (light mode)
 * - Satisfying micro-animations (ripple, number pop, shake, selection glow)
 * - Celebration overlay (confetti + sparkles)
 * - Autosave to localStorage (key: sudoku_save_v1)
 * - Auto-check solved after any placement (keyboard, keypad, Hint)
 * - CONSISTENT hint time penalty via timePenalty accumulator
 */

/* ---------- Utilities ---------- */
const clone = (v) => JSON.parse(JSON.stringify(v));

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function canPlace(board, r, c, val) {
  for (let i = 0; i < 9; i++) if (board[r][i] === val) return false;
  for (let i = 0; i < 9; i++) if (board[i][c] === val) return false;
  const br = Math.floor(r / 3) * 3;
  const bc = Math.floor(c / 3) * 3;
  for (let i = br; i < br + 3; i++)
    for (let j = bc; j < bc + 3; j++) if (board[i][j] === val) return false;
  return true;
}

function countSolutions(board, limit = 2) {
  let count = 0;
  function helper(bd) {
    if (count >= limit) return;
    for (let r = 0; r < 9; r++) {
      for (let c = 0; c < 9; c++) {
        if (bd[r][c] === 0) {
          for (let v = 1; v <= 9; v++) {
            if (canPlace(bd, r, c, v)) {
              bd[r][c] = v;
              helper(bd);
              bd[r][c] = 0;
            }
          }
          return;
        }
      }
    }
    count++;
  }
  helper(board);
  return count;
}

function generateFullBoard() {
  const board = Array.from({ length: 9 }, () => Array(9).fill(0));
  const nums = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  function fill() {
    for (let r = 0; r < 9; r++) {
      for (let c = 0; c < 9; c++) {
        if (board[r][c] === 0) {
          for (let v of shuffle([...nums])) {
            if (canPlace(board, r, c, v)) {
              board[r][c] = v;
              if (fill()) return true;
              board[r][c] = 0;
            }
          }
          return false;
        }
      }
    }
    return true;
  }
  fill();
  return board;
}

function makePuzzleFromFull(full, difficulty = "medium") {
  const puzzle = clone(full);
  let attempts;
  if (difficulty === "easy") attempts = 36;
  else if (difficulty === "medium") attempts = 46;
  else attempts = 52;

  const cells = [];
  for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) cells.push([r, c]);
  shuffle(cells);

  while (attempts > 0 && cells.length) {
    const [r, c] = cells.pop();
    const backup = puzzle[r][c];
    puzzle[r][c] = 0;

    const copy = clone(puzzle);
    const sols = countSolutions(copy, 2);
    if (sols !== 1) {
      puzzle[r][c] = backup;
    } else {
      attempts--;
    }
  }
  return puzzle;
}

function baseScoreForDifficulty(diff) {
  if (diff === "easy") return 1000;
  if (diff === "medium") return 2000;
  return 3000;
}

function cellKey(r, c) {
  return `${r}-${c}`;
}

/* ---------- Component ---------- */
export default function SudokuApp() {
  // game state
  const [difficulty, setDifficulty] = useState("medium");
  const [fullSolution, setFullSolution] = useState(null);
  const [puzzle, setPuzzle] = useState(null);
  const [board, setBoard] = useState(null);
  const [fixed, setFixed] = useState(null);
  const [selected, setSelected] = useState([0, 0]);
  const [pencilMode, setPencilMode] = useState(false);
  const [candidates, setCandidates] = useState(
    () =>
      Array.from({ length: 9 }, () =>
        Array.from({ length: 9 }, () => new Set())
      )
  );

  // history and undo/redo
  const [history, setHistory] = useState([]);
  const [redoStack, setRedoStack] = useState([]);

  // timer & scoring
  const [startTime, setStartTime] = useState(null);
  const [elapsed, setElapsed] = useState(0);
  const [timePenalty, setTimePenalty] = useState(0); // ms penalty accumulator
  const timerRef = useRef(null);
  const [running, setRunning] = useState(false);
  const [score, setScore] = useState(null);

  // UI & status
  const [dark, setDark] = useState(false);
  const [mistakes, setMistakes] = useState(new Set()); // persistent duplicates
  const [conflicts, setConflicts] = useState(new Set()); // transient pulse when a conflict occurs
  const [showCelebrate, setShowCelebrate] = useState(false);
  const [saveStamp, setSaveStamp] = useState(0); // forces save-status re-read

  // init / load
  useEffect(() => {
    const saved = localStorage.getItem("sudoku_save_v1");
    if (saved) {
      try {
        const obj = JSON.parse(saved);
        if (obj.board && obj.puzzle && obj.fullSolution) {
          setDifficulty(obj.difficulty || "medium");
          setFullSolution(obj.fullSolution);
          setPuzzle(obj.puzzle);
          setBoard(obj.board);
          setFixed(obj.fixed);
          setCandidates(
            obj.candidates
              ? obj.candidates.map((r) => r.map((s) => new Set(s)))
              : Array.from({ length: 9 }, () =>
                  Array.from({ length: 9 }, () => new Set())
                )
          );
          setHistory(obj.history || []);
          setRedoStack([]);
          setSelected(obj.selected || [0, 0]);

          // Restore timer baseline and penalty
          const restoredElapsed = obj.elapsed || 0;
          const restoredPenalty = obj.timePenalty || 0;
          // Convert stored elapsed to a new baseline startTime: now - elapsedWithoutPenalty?
          // Since we store elapsed including penalties (computed display), we should derive:
          // elapsed_display = (now - startTime) + timePenalty => startTime = now - (elapsed_display - timePenalty)
          const now = Date.now();
          const baseline = now - Math.max(0, restoredElapsed - restoredPenalty);
          setStartTime(baseline);
          setTimePenalty(restoredPenalty);
          setElapsed(restoredElapsed);
          setRunning(true);
        } else {
          startNew(difficulty);
        }
      } catch (e) {
        console.warn("failed to parse save", e);
        startNew(difficulty);
      }
    } else {
      startNew(difficulty);
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // timer effect: elapsed = (now - startTime) + timePenalty
  useEffect(() => {
    if (running && startTime != null) {
      if (timerRef.current) clearInterval(timerRef.current);
      timerRef.current = setInterval(() => {
        setElapsed(Date.now() - startTime + timePenalty);
      }, 250);
    } else {
      if (timerRef.current) clearInterval(timerRef.current);
    }
  }, [running, startTime, timePenalty]);

  // autosave every 5 seconds
  useEffect(() => {
    const t = setInterval(() => saveGame(), 5000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  });

  // theme toggle
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);

  /* ---------- Game functions ---------- */
  function startNew(diff = "medium") {
    // stop any running timer
    if (timerRef.current) clearInterval(timerRef.current);
    setRunning(false);

    // new puzzle
    setDifficulty(diff);
    const full = generateFullBoard();
    const puzzleGrid = makePuzzleFromFull(full, diff);
    const initialBoard = clone(puzzleGrid);
    const fixedGrid = initialBoard.map((row) => row.map((v) => v !== 0));

    // reset state
    setFullSolution(full);
    setPuzzle(puzzleGrid);
    setBoard(initialBoard);
    setFixed(fixedGrid);
    setCandidates(
      Array.from({ length: 9 }, () =>
        Array.from({ length: 9 }, () => new Set())
      )
    );
    setHistory([]);
    setRedoStack([]);
    setSelected([0, 0]);
    setMistakes(new Set());
    setConflicts(new Set());
    setScore(null);
    setShowCelebrate(false);

    // reset timer and penalties
    const now = Date.now();
    setStartTime(now);
    setTimePenalty(0);
    setElapsed(0);
    setRunning(true);

    // clear saved game (reset save status)
    try {
      localStorage.removeItem("sudoku_save_v1");
      setSaveStamp((s) => s + 1);
    } catch (e) {
      console.warn("failed to clear save", e);
    }
  }

  function saveGame() {
    if (!board) return;
    // Persist a display-consistent elapsed for convenience
    const displayElapsed = (startTime ? Date.now() - startTime : 0) + timePenalty;
    const obj = {
      difficulty,
      fullSolution,
      puzzle,
      board,
      fixed,
      candidates: candidates.map((r) => r.map((s) => [...s])),
      history,
      selected,
      elapsed: displayElapsed,
      timePenalty,
    };
    try {
      localStorage.setItem("sudoku_save_v1", JSON.stringify(obj));
      setSaveStamp((s) => s + 1);
    } catch (e) {
      console.warn("save failed", e);
    }
  }

  // Remove pencil candidates equal to `val` from row/col/box (only pencil notes)
  function pruneCandidatesAround(r, c, val) {
    setCandidates((prev) => {
      const nc = prev.map((row) => row.map((s) => new Set(s)));
      // Row
      for (let j = 0; j < 9; j++) if (!(r === r && j === c)) nc[r][j].delete(val);
      // Col
      for (let i = 0; i < 9; i++) if (!(i === r && c === c)) nc[i][c].delete(val);
      // Box
      const br = Math.floor(r / 3) * 3;
      const bc = Math.floor(c / 3) * 3;
      for (let i = br; i < br + 3; i++)
        for (let j = bc; j < bc + 3; j++)
          if (!(i === r && j === c)) nc[i][j].delete(val);
      // Clear candidates in the filled cell
      nc[r][c].clear();
      return nc;
    });
  }

  // transient conflict pulse based on current board after placing val at r,c
  function flashConflicts(r, c, val) {
    if (!val) return;
    const keys = new Set();
    // row
    for (let j = 0; j < 9; j++) {
      if (j !== c && board?.[r]?.[j] === val) {
        keys.add(cellKey(r, j));
        keys.add(cellKey(r, c));
      }
    }
    // col
    for (let i = 0; i < 9; i++) {
      if (i !== r && board?.[i]?.[c] === val) {
        keys.add(cellKey(i, c));
        keys.add(cellKey(r, c));
      }
    }
    // box
    const br = Math.floor(r / 3) * 3;
    const bc = Math.floor(c / 3) * 3;
    for (let i = br; i < br + 3; i++) {
      for (let j = bc; j < bc + 3; j++) {
        if ((i !== r || j !== c) && board?.[i]?.[j] === val) {
          keys.add(cellKey(i, j));
          keys.add(cellKey(r, c));
        }
      }
    }
    if (keys.size) {
      setConflicts(keys);
      setTimeout(() => setConflicts(new Set()), 800);
    }
  }

  // Unified post-update auto-check: run mistakes recompute, then check complete
  function recomputeAndAutoCheck() {
    setTimeout(() => {
      checkDuplicatesAfterChange();
      setTimeout(() => {
        checkComplete();
      }, 0);
    }, 0);
  }

  function setCell(r, c, val, pushHistory = true) {
    if (fixed?.[r]?.[c]) return;
    if (!board) return;
    if (pushHistory) {
      setHistory((h) => [
        ...h,
        {
          board: clone(board),
          candidates: candidates.map((r) => r.map((s) => [...s])),
          selected,
        },
      ]);
      setRedoStack([]);
    }
    setBoard((prev) => {
      const nb = clone(prev);
      nb[r][c] = val;
      return nb;
    });
    setCandidates((prev) => {
      const nc = prev.map((row) => row.map((s) => new Set(s)));
      nc[r][c].clear();
      return nc;
    });
    if (val) {
      pruneCandidatesAround(r, c, val);
      flashConflicts(r, c, val);
    }
    recomputeAndAutoCheck();
  }

  function toggleCandidate(r, c, val) {
    if (fixed?.[r]?.[c]) return;
    setCandidates((prev) => {
      const nc = prev.map((row) => row.map((s) => new Set(s)));
      if (nc[r][c].has(val)) nc[r][c].delete(val);
      else nc[r][c].add(val);
      return nc;
    });
    setHistory((h) => [
      ...h,
      {
        board: clone(board),
        candidates: candidates.map((r) => r.map((s) => [...s])),
        selected,
      },
    ]);
    setRedoStack([]);
  }

  function confirmNumber(val) {
    const [r, c] = selected;
    if (fixed?.[r]?.[c]) return;
    if (pencilMode) {
      toggleCandidate(r, c, val);
      return;
    }
    setHistory((h) => [
      ...h,
      {
        board: clone(board),
        candidates: candidates.map((r) => r.map((s) => [...s])),
        selected,
      },
    ]);
    setBoard((prev) => {
      const nb = clone(prev);
      nb[r][c] = val;
      return nb;
    });
    setRedoStack([]);
    if (val) {
      pruneCandidatesAround(r, c, val);
      flashConflicts(r, c, val);
    }
    recomputeAndAutoCheck();
  }

  function eraseCell() {
    const [r, c] = selected;
    if (fixed?.[r]?.[c]) return;
    setHistory((h) => [
      ...h,
      {
        board: clone(board),
        candidates: candidates.map((r) => r.map((s) => [...s])),
        selected,
      },
    ]);
    setBoard((prev) => {
      const nb = clone(prev);
      nb[r][c] = 0;
      return nb;
    });
    setRedoStack([]);
    recomputeAndAutoCheck();
  }

  function undo() {
    if (!history.length) return;
    const last = history[history.length - 1];
    setRedoStack((rs) => [
      ...rs,
      {
        board: clone(board),
        candidates: candidates.map((r) => r.map((s) => [...s])),
        selected,
      },
    ]);
    setBoard(clone(last.board));
    setCandidates(last.candidates.map((r) => r.map((v) => new Set(v))));
    setSelected(last.selected);
    setHistory((h) => h.slice(0, -1));
    recomputeAndAutoCheck();
  }

  function redo() {
    if (!redoStack.length) return;
    const last = redoStack[redoStack.length - 1];
    setHistory((h) => [
      ...h,
      {
        board: clone(board),
        candidates: candidates.map((r) => r.map((s) => [...s])),
        selected,
      },
    ]);
    setBoard(clone(last.board));
    setCandidates(last.candidates.map((r) => r.map((v) => new Set(v))));
    setSelected(last.selected);
    setRedoStack((rs) => rs.slice(0, -1));
    recomputeAndAutoCheck();
  }

  function giveHint() {
    if (!fullSolution || !board) return;
    const empties = [];
    for (let r = 0; r < 9; r++)
      for (let c = 0; c < 9; c++) if (!board[r][c]) empties.push([r, c]);
    if (empties.length === 0) return;
    const [r, c] = empties[Math.floor(Math.random() * empties.length)];
    const correct = fullSolution[r][c];
    setHistory((h) => [
      ...h,
      {
        board: clone(board),
        candidates: candidates.map((r) => r.map((s) => [...s])),
        selected,
      },
    ]);
    setBoard((prev) => {
      const nb = clone(prev);
      nb[r][c] = correct;
      return nb;
    });
    pruneCandidatesAround(r, c, correct);
    flashConflicts(r, c, correct);

    // Apply consistent penalty to accumulator (NOT elapsed directly)
    setTimePenalty((p) => p + 15000);

    setRedoStack([]);
    recomputeAndAutoCheck();
  }

  function checkDuplicatesAfterChange() {
    if (!board) return;
    const errs = new Set();
    for (let r = 0; r < 9; r++) {
      for (let c = 0; c < 9; c++) {
        const v = board[r][c] ?? 0;
        if (!v || v === 0) continue;
        // row/col
        for (let i = 0; i < 9; i++) {
          if (i !== c && board[r][i] === v) errs.add(cellKey(r, i)), errs.add(cellKey(r, c));
          if (i !== r && board[i][c] === v) errs.add(cellKey(i, c)), errs.add(cellKey(r, c));
        }
        // box
        const br = Math.floor(r / 3) * 3;
        const bc = Math.floor(c / 3) * 3;
        for (let i = br; i < br + 3; i++)
          for (let j = bc; j < bc + 3; j++) {
            if ((i !== r || j !== c) && board[i][j] === v) errs.add(cellKey(i, j)), errs.add(cellKey(r, c));
          }
      }
    }
    setMistakes(errs);
  }

  function handleSolved() {
    setRunning(false);
    if (timerRef.current) clearInterval(timerRef.current);
    setShowCelebrate(true);
  }

  function checkComplete() {
    if (!board || !fullSolution) return false;
    for (let r = 0; r < 9; r++)
      for (let c = 0; c < 9; c++) if ((board[r][c] ?? 0) === 0) return false;
    let solved = true;
    for (let r = 0; r < 9; r++)
      for (let c = 0; c < 9; c++) if (board[r][c] !== fullSolution[r][c]) solved = false;
    if (solved) {
      const timeSec = Math.floor(((startTime ? Date.now() - startTime : 0) + timePenalty) / 1000);
      const base = baseScoreForDifficulty(difficulty);
      const final = Math.max(0, base - timeSec * 5);
      setScore(final);
      handleSolved();
      return true;
    }
    return false;
  }

  function fmt(ms) {
    if (ms == null) return "00:00";
    const s = Math.floor(ms / 1000);
    const mm = Math.floor(s / 60).toString().padStart(2, "0");
    const ss = (s % 60).toString().padStart(2, "0");
    return `${mm}:${ss}`;
  }

  // keypad ripple helper
  function withRipple(handler) {
    return (e) => {
      const rect = e.currentTarget.getBoundingClientRect();
      e.currentTarget.style.setProperty("--rx", `${((e.clientX - rect.left) / rect.width) * 100}%`);
      e.currentTarget.style.setProperty("--ry", `${((e.clientY - rect.top) / rect.height) * 100}%`);
      handler?.(e);
    };
  }

  // helpers
  function isFixedCell(r, c) {
    return fixed?.[r]?.[c];
  }
  function getCandidatesFor(r, c) {
    return candidates?.[r]?.[c] ?? new Set();
  }

  /* ---------- Render ---------- */
  if (!board) {
    return (
      <div style={{ padding: 20, fontFamily: "Inter, system-ui, sans-serif" }}>
        <div>Preparing puzzle... (this may take a second)</div>
      </div>
    );
  }

  return (
    <div className={dark ? "sudoku-root dark" : "sudoku-root"}>
      <style>{`
        /* Theme and contrast fixes */
        :root {
          --bg: #ffffff;
          --panel: #ffffff;
          --text: #0f172a;
          --muted: #475569;
          --border: #e2e8f0;
          --cell-bg: #ffffff;
          --accent: #4f46e5;
          --accent-soft: rgba(79,70,229,0.08);
          --danger: #ef4444;
          --pencil: #0ea5e9;
          --celebrate-bg: rgba(0,0,0,0.35);
          --btn-bg: #f8fafc;
          --btn-text: #0f172a;
          --btn-hover: #eef2ff;
          --key-bg: #f1f5f9;
          --key-text: #0f172a;
          --key-hover: #e2e8f0;
          --conflict-ring: rgba(239,68,68,0.35);
        }
        .dark {
          --bg: #071025;
          --panel: #0b1220;
          --text: #e6eef8;
          --muted: #94a3b8;
          --border: #1f2a37;
          --cell-bg: #071025;
          --accent: #7c3aed;
          --accent-soft: rgba(124,58,237,0.12);
          --danger: #ef4444;
          --pencil: #38bdf8;
          --celebrate-bg: rgba(0,0,0,0.55);
          --btn-bg: #0e1729;
          --btn-text: #e6eef8;
          --btn-hover: #111c32;
          --key-bg: #0d1628;
          --key-text: #e6eef8;
          --key-hover: #12203a;
          --conflict-ring: rgba(239,68,68,0.45);
        }

        .sudoku-root {
          min-height: 100vh;
          background: var(--bg);
          color: var(--text);
          font-family: Inter, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial;
          padding: 20px;
          box-sizing: border-box;
        }
        .container { max-width: 1400px; margin: 0 auto; }
        .top { display:flex; justify-content:space-between; align-items:center; gap:12px; margin-bottom:16px; }
        .title { font-size:20px; font-weight:700; }
        .controls-row { display:flex; gap:8px; align-items:center; flex-wrap: wrap; }

        .btn {
          padding:8px 12px;
          border-radius:10px;
          border:1px solid var(--border);
          background: var(--btn-bg);
          color: var(--btn-text);
          cursor:pointer;
          transition: transform 120ms ease, background 160ms ease, box-shadow 160ms ease;
          box-shadow: 0 2px 8px rgba(2,6,23,0.05);
        }
        .btn:hover { background: var(--btn-hover); transform: translateY(-1px); }
        .btn:active { transform: translateY(0); }

        .panel {
          background: var(--panel);
          border-radius:14px;
          padding:16px;
          box-shadow: 0 12px 30px rgba(2,6,23,0.08);
        }

        /* Responsive main layout */
        .main-grid {
          display:grid;
          grid-template-columns: minmax(0, 1fr) 320px;
          gap:18px;
          align-items: start;
        }
        @media (max-width: 1400px) { .main-grid { grid-template-columns: 1fr; } }
        @media (max-width: 1200px) { .main-grid { grid-template-columns: 1fr; } }

        /* Board panel centered */
        .panel.board-panel { display: flex; flex-direction: column; align-items: center; }

        /* Board and cells */
        .board {
          width:100%;
          max-width: 100%;
          aspect-ratio:1/1;
          display:grid;
          grid-template-columns: repeat(9, 1fr);
          grid-template-rows: repeat(9, 1fr);
          border-radius:10px;
          overflow:hidden;
          border:3px solid var(--border);
          background: linear-gradient(180deg, transparent, rgba(0,0,0,0.01));
          animation: boardIn 400ms ease;
        }
        @keyframes boardIn {
          from { opacity:0; transform: translateY(8px) scale(0.98); }
          to   { opacity:1; transform: translateY(0) scale(1); }
        }

        .cell {
          position: relative;
          box-sizing:border-box;
          display:flex;
          align-items:center;
          justify-content:center;
          font-weight:700;
          font-size: clamp(15px, 2vw, 22px);
          user-select:none;
          transition: background 120ms ease, transform 80ms ease, color 120ms ease, box-shadow 120ms ease;
          background: var(--cell-bg);
        }
        .cell:not(.fixed):hover { background: rgba(99,102,241,0.05); }
        .cell:not(.fixed):active { transform: scale(0.985); }
        .cell.fixed { color: var(--muted); font-weight:700; }

        .cell.selected {
          outline: 3px solid var(--accent-soft);
          box-shadow: inset 0 0 0 1px rgba(99,102,241,0.08), 0 0 0 6px var(--accent-soft);
        }
        .cell.mistake {
          background: rgba(239,68,68,0.08);
          animation: shake 300ms ease, pulse 900ms 300ms infinite;
        }
        @keyframes pulse { 0%{opacity:1} 50%{opacity:.6} 100%{opacity:1} }
        @keyframes shake {
          0% { transform: translateX(0); }
          20% { transform: translateX(-2px); }
          40% { transform: translateX(2px); }
          60% { transform: translateX(-1px); }
          80% { transform: translateX(1px); }
          100% { transform: translateX(0); }
        }

        /* Transient conflict ring animation */
        .cell.conflict-anim::before {
          content: "";
          position: absolute;
          inset: -2px;
          border-radius: 6px;
          box-shadow: 0 0 0 0 var(--conflict-ring);
          animation: ringPulse 800ms ease-out forwards;
          pointer-events: none;
        }
        @keyframes ringPulse {
          0% { box-shadow: 0 0 0 0 var(--conflict-ring); }
          60% { box-shadow: 0 0 0 6px rgba(239,68,68,0.0); }
          100% { box-shadow: 0 0 0 0 rgba(239,68,68,0.0); }
        }

        .side { min-width: 0; }
        .digits-grid { display:grid; grid-template-columns: repeat(3,1fr); gap:8px; margin-top:10px; width:100%; max-width: 520px; }
        .digit-btn {
          position: relative;
          padding:12px 10px;
          border-radius:12px;
          border:1px solid var(--border);
          font-weight:700;
          cursor:pointer;
          background: var(--key-bg);
          color: var(--key-text);
          overflow: hidden;
          transition: transform 90ms ease, background 160ms ease, box-shadow 160ms ease;
          box-shadow: 0 2px 8px rgba(2,6,23,0.05);
        }
        .digit-btn:hover { background: var(--key-hover); transform: translateY(-1px); }
        .digit-btn:active { transform: translateY(0); }
        /* Ripple on keypad press */
        .digit-btn::after {
          content: "";
          position: absolute;
          inset: 0;
          background: radial-gradient(circle at var(--rx,50%) var(--ry,50%), rgba(99,102,241,0.25), transparent 40%);
          opacity: 0;
          transform: scale(0.5);
          transition: opacity 350ms ease, transform 350ms ease;
        }
        .digit-btn:active::after { opacity: 1; transform: scale(1); }

        .small { font-size:13px; }
        .muted { color:var(--muted); }
        .score { font-weight:700; font-size:18px; }
        .footer-note { font-size:12px; color:var(--muted); margin-top:12px; }

        /* Pencil candidates grid and color */
        .cands-grid {
          font-size: clamp(9px, 1.3vw, 12px);
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 2px;
          width: 85%;
          line-height: 1.15;
          color: var(--pencil);
          text-shadow: 0 0 6px color-mix(in srgb, var(--pencil) 15%, transparent);
        }

        /* Number pop when a number is placed */
        .cell .num-pop { animation: numPop 180ms ease; }
        @keyframes numPop {
          from { transform: scale(0.85); opacity: 0.6; }
          to   { transform: scale(1); opacity: 1; }
        }

        /* Celebration overlay */
        .celebrate-overlay {
          position: fixed;
          inset: 0;
          background: var(--celebrate-bg);
          display: flex;
          align-items: center;
          justify-content: center;
          z-index: 50;
          animation: fadeIn 300ms ease;
        }
        @keyframes fadeIn { from{opacity:0} to{opacity:1} }

        .celebrate-panel {
          background: var(--panel);
          color: var(--text);
          border: 1px solid var(--border);
          border-radius: 16px;
          padding: 24px;
          min-width: 300px;
          max-width: 90vw;
          text-align: center;
          position: relative;
          overflow: hidden;
        }
        .celebrate-title { font-size: 22px; font-weight: 800; margin-bottom: 4px; }
        .celebrate-sub { color: var(--muted); margin-bottom: 12px; }
        .celebrate-actions { display:flex; gap:10px; justify-content:center; margin-top: 12px; }

        /* Confetti */
        .confetti {
          position: absolute;
          inset: 0;
          pointer-events: none;
          overflow: hidden;
        }
        .confetti > i {
          position: absolute;
          width: 8px;
          height: 14px;
          opacity: 0.9;
          border-radius: 2px;
          animation: fall linear forwards;
        }
        @keyframes fall {
          0% { transform: translateY(-100vh) rotate(0deg); }
          100% { transform: translateY(100vh) rotate(720deg); }
        }

        /* Sparkles */
        .sparkles {
          position: absolute;
          inset: 0;
          pointer-events: none;
        }
        .sparkles i {
          position: absolute;
          width: 6px;
          height: 6px;
          border-radius: 50%;
          filter: blur(0.2px);
          animation: sparkle 1000ms ease forwards;
        }
        @keyframes sparkle {
          0% { transform: translateY(0) scale(0.6); opacity: 0; }
          30% { opacity: 1; }
          100% { transform: translateY(-40px) scale(1.4); opacity: 0; }
        }
      `}</style>

      <div className="container">
        <div className="top">
          <div>
            <div className="title">Sudoku</div>
            <div className="muted small">
              Difficulty: <strong>{difficulty}</strong>
            </div>
          </div>

          <div className="controls-row">
            <button className="btn" onClick={() => setDark((d) => !d)}>
              {dark ? "Light" : "Dark"}
            </button>
            <button className="btn" onClick={() => startNew(difficulty)}>
              New
            </button>
            <select
              value={difficulty}
              onChange={(e) => startNew(e.target.value)}
              className="btn"
            >
              <option value="easy">Easy</option>
              <option value="medium">Medium</option>
              <option value="hard">Hard</option>
            </select>
          </div>
        </div>

        <div className="main-grid">
          <div className="panel board-panel">
            <div
              style={{
                display: "flex",
                gap: 12,
                alignItems: "center",
                marginBottom: 12,
                width: "100%",
                maxWidth: 520,
              }}
            >
              <div style={{ flex: 1 }}>
                <div className="small muted">Timer</div>
                <div style={{ fontFamily: "monospace", fontSize: 18 }}>
                  {fmt(elapsed)}
                </div>
              </div>
              <div style={{ textAlign: "right" }}>
                <div className="small muted">Score</div>
                <div className="score">{score ?? "-"}</div>
              </div>
            </div>

            <div
              className="board"
              role="grid"
              aria-label="Sudoku board"
              onKeyDown={(e) => {
                const key = e.key;
                const [r, c] = selected;
                if (!isNaN(parseInt(key)) && key !== "0") {
                  confirmNumber(parseInt(key, 10));
                } else if (key === "Backspace" || key === "Delete") {
                  eraseCell();
                } else if (key === "ArrowUp") {
                  setSelected([(r + 8) % 9, c]);
                } else if (key === "ArrowDown") {
                  setSelected([(r + 1) % 9, c]);
                } else if (key === "ArrowLeft") {
                  setSelected([r, (c + 8) % 9]);
                } else if (key === "ArrowRight") {
                  setSelected([r, (c + 1) % 9]);
                }
              }}
              tabIndex={0}
            >
              {Array.from({ length: 9 }).map((_, r) =>
                Array.from({ length: 9 }).map((__, c) => {
                  const val = board?.[r]?.[c] ?? 0;
                  const isFixed = isFixedCell(r, c);
                  const isSelected = selected[0] === r && selected[1] === c;
                  const key = cellKey(r, c);
                  const isMistake = mistakes.has(key);
                  const isConflict = conflicts.has(key);

                  const selR = selected,
                    selC = selected[1];
                  const inSameRow = r === selR;
                  const inSameCol = c === selC;
                  const inSameBox =
                    Math.floor(r / 3) === Math.floor(selR / 3) &&
                    Math.floor(c / 3) === Math.floor(selC / 3);

                  const borderStyle = {
                    borderRight:
                      c % 3 === 2 && c !== 8
                        ? `3px solid var(--border)`
                        : `1px solid var(--border)`,
                    borderBottom:
                      r % 3 === 2 && r !== 8
                        ? `3px solid var(--border)`
                        : `1px solid var(--border)`,
                    borderLeft: c === 0 ? `3px solid var(--border)` : "none",
                    borderTop: r === 0 ? `3px solid var(--border)` : "none",
                    cursor: isFixed ? "default" : "pointer",
                    background: isSelected
                      ? "var(--cell-highlight, rgba(99,102,241,0.06))"
                      : inSameRow || inSameCol || inSameBox
                      ? "rgba(99,102,241,0.05)"
                      : undefined,
                  };

                  return (
                    <div
                      role="gridcell"
                      key={key}
                      className={
                        "cell" +
                        (isFixed ? " fixed" : "") +
                        (isSelected ? " selected" : "") +
                        (isMistake ? " mistake" : "") +
                        (isConflict ? " conflict-anim" : "")
                      }
                      style={borderStyle}
                      onClick={() => setSelected([r, c])}
                    >
                      {val !== 0 ? (
                        <span className="num-pop">{val}</span>
                      ) : getCandidatesFor(r, c).size > 0 ? (
                        <div className="cands-grid">
                          {Array.from({ length: 9 }).map((_, i) => (
                            <div
                              key={i}
                              style={{
                                textAlign: "center",
                                opacity: getCandidatesFor(r, c).has(i + 1)
                                  ? 1
                                  : 0.15,
                              }}
                            >
                              {getCandidatesFor(r, c).has(i + 1) ? i + 1 : ""}
                            </div>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  );
                })
              )}
            </div>

            <div
              style={{
                display: "flex",
                gap: 8,
                marginTop: 12,
                alignItems: "center",
                flexWrap: "wrap",
                width: "100%",
                maxWidth: 520,
              }}
            >
              <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <input
                  type="checkbox"
                  checked={pencilMode}
                  onChange={(e) => setPencilMode(e.target.checked)}
                />
                <span className="small">Pencil</span>
              </label>

              <div style={{ display: "flex", gap: 6 }}>
                <button className="btn" onClick={undo}>
                  Undo
                </button>
                <button className="btn" onClick={redo}>
                  Redo
                </button>
                <button
                  className="btn"
                  onClick={() => {
                    setBoard(clone(puzzle));
                    setCandidates(
                      Array.from({ length: 9 }, () =>
                        Array.from({ length: 9 }, () => new Set())
                      )
                    );
                    setHistory([]);
                    setRedoStack([]);
                    setMistakes(new Set());
                    setConflicts(new Set());
                  }}
                >
                  Reset
                </button>
                <button
                  className="btn"
                  onClick={() => {
                    saveGame();
                    alert("Saved");
                  }}
                >
                  Save
                </button>
              </div>
            </div>

            <div className="digits-grid" style={{ marginTop: 12 }}>
              {Array.from({ length: 9 }).map((_, i) => (
                <button
                  key={i}
                  className="digit-btn"
                  onClick={withRipple(() => confirmNumber(i + 1))}
                >
                  {i + 1}
                </button>
              ))}
              <button
                className="digit-btn"
                style={{ gridColumn: "span 3" }}
                onClick={withRipple(eraseCell)}
              >
                Erase
              </button>
            </div>

            <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
              <button className="btn" onClick={giveHint}>
                Hint (+15s)
              </button>
              <button
                className="btn"
                onClick={() => {
                  if (!checkComplete()) {
                    alert("Not solved yet");
                  }
                }}
              >
                Check
              </button>
            </div>

            <div className="footer-note">
              Tip: Click a cell to select it, use number buttons (or keyboard
              1-9). Toggle Pencil to add candidates.
            </div>
          </div>

          <div className="panel side">
            <div style={{ marginBottom: 10 }}>
              <div className="small muted">Selected</div>
              <div>
                Row {selected[0] + 1}, Col {selected[1] + 1}
              </div>
            </div>

            <div
              style={{
                marginBottom: 8,
                display: "flex",
                gap: 8,
                flexWrap: "wrap",
              }}
            >
              <button
                className="btn"
                onClick={() => {
                  const [r, c] = selected;
                  if (board[r][c] === 0) {
                    const nc = candidates.map((row) =>
                      row.map((s) => new Set(s))
                    );
                    for (let v = 1; v <= 9; v++) {
                      if (canPlace(board, r, c, v)) nc[r][c].add(v);
                    }
                    setCandidates(nc);
                  }
                }}
              >
                Auto-calc candidates
              </button>
              <button
                className="btn"
                onClick={() =>
                  setCandidates(
                    Array.from({ length: 9 }, () =>
                      Array.from({ length: 9 }, () => new Set())
                    )
                  )
                }
              >
                Clear candidates
              </button>
            </div>

            <div style={{ marginBottom: 8 }}>
              <div className="small muted">Mistakes</div>
              <div>{mistakes.size}</div>
            </div>

            <div style={{ marginTop: 12 }}>
              <div className="small muted">Game Info</div>
              <div>
                Save status:{" "}
                <span style={{ fontFamily: "monospace" }}>
                  {saveStamp >= 0 && localStorage.getItem("sudoku_save_v1")
                    ? "Saved"
                    : "No save"}
                </span>
              </div>
            </div>

            <div style={{ marginTop: 12 }} className="small muted">
              Made with a custom generator.
            </div>
          </div>
        </div>
      </div>

      {showCelebrate && (
        <div className="celebrate-overlay" role="dialog" aria-label="Victory">
          <div className="celebrate-panel">
            <div className="confetti" aria-hidden="true">
              {Array.from({ length: 80 }).map((_, i) => {
                const left = Math.random() * 100;
                const delay = Math.random() * 0.8;
                const duration = 1.8 + Math.random() * 1.2;
                const colors = [
                  "#f43f5e",
                  "#f59e0b",
                  "#22c55e",
                  "#3b82f6",
                  "#a855f7",
                  "#14b8a6",
                ];
                const bg = colors[i % colors.length];
                return (
                  <i
                    key={i}
                    style={{
                      left: `${left}%`,
                      top: "-10vh",
                      background: bg,
                      animationDuration: `${duration}s`,
                      animationDelay: `${delay}s`,
                    }}
                  />
                );
              })}
            </div>
            <div className="sparkles" aria-hidden="true">
              {Array.from({ length: 40 }).map((_, i) => {
                const left = Math.random() * 100;
                const top = 30 + Math.random() * 40;
                const delay = Math.random() * 0.8;
                const colors = [
                  "#f43f5e",
                  "#f59e0b",
                  "#22c55e",
                  "#3b82f6",
                  "#a855f7",
                  "#14b8a6",
                ];
                const bg = colors[i % colors.length];
                return (
                  <i
                    key={i}
                    style={{
                      left: `${left}%`,
                      top: `${top}%`,
                      background: bg,
                      animationDelay: `${delay}s`,
                    }}
                  />
                );
              })}
            </div>
            <div className="celebrate-title">Puzzle Solved!</div>
            <div className="celebrate-sub">
              Score: {score ?? "-"} • Time: {fmt(elapsed)}
            </div>
            <div className="celebrate-actions">
              <button className="btn" onClick={() => setShowCelebrate(false)}>
                Close
              </button>
              <button className="btn" onClick={() => startNew(difficulty)}>
                New {difficulty} Game
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------- End of component ---------- */
