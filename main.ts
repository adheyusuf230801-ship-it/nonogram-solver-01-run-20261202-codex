import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;
const CACHE_LIMIT = 30000;
const WORK_MULTIPLIER = 90;
const BASE_WORK = 60000;
const TOTAL_SEARCH_NODES = 16200;

function readPuzzle(text) {
  const lines = text.trim().split(/\r?\n/);
  const [width, height] = lines[0].trim().split(/\s+/).map(Number);
  const clue = (line) => line.trim() === '0' ? [] : line.trim().split(/\s+/).map(Number);
  return {
    width,
    height,
    rows: lines.slice(1, 1 + height).map(clue),
    cols: lines.slice(1 + height, 1 + height + width).map(clue),
  };
}

function solvePuzzle(puzzle, nodeBudget, workBudget) {
  const { width: W, height: H, rows, cols } = puzzle;
  const gridSize = W * H;
  const lineCount = H + W;
  const clueNames = new Map();
  const cache = new Map();
  let usedWork = 0;
  let nodes = 0;
  let stopped = false;
  let answer = null;
  let best = new Uint8Array(gridSize);
  let bestFilled = 0;

  function solveLine(line, clue) {
    const clueText = clue.join(',');
    let clueId = clueNames.get(clueText);
    if (clueId === undefined) {
      clueId = clueNames.size;
      clueNames.set(clueText, clueId);
    }
    const key = clueId + '/' + String.fromCharCode(...line);
    if (cache.has(key)) return cache.get(key);
    if (++usedWork > workBudget) {
      stopped = true;
      return null;
    }

    const L = line.length;
    const K = clue.length;
    const emptyPrefix = new Int16Array(L + 1);
    const filledPrefix = new Int16Array(L + 1);
    for (let i = 0; i < L; i++) {
      emptyPrefix[i + 1] = emptyPrefix[i] + (line[i] === EMPTY ? 1 : 0);
      filledPrefix[i + 1] = filledPrefix[i] + (line[i] === FILLED ? 1 : 0);
    }
    const noEmpty = (a, b) => emptyPrefix[b] === emptyPrefix[a];
    const noFilled = (a, b) => filledPrefix[b] === filledPrefix[a];
    const cap = 1e15;
    const add = (a, b) => Math.min(cap, a + b);
    const mul = (a, b) => Math.min(cap, a * b);

    // Counts are capped only for branch ordering; zero/nonzero feasibility remains exact.
    const fw = new Float64Array((K + 1) * (L + 1));
    const bw = new Float64Array((K + 1) * (L + 1));
    const stride = L + 1;
    for (let i = 0; i <= L; i++) fw[i] = noFilled(0, i) ? 1 : 0;
    for (let j = 1; j <= K; j++) {
      const len = clue[j - 1];
      const row = j * stride;
      const prev = (j - 1) * stride;
      for (let i = 1; i <= L; i++) {
        let ways = line[i - 1] === FILLED ? 0 : fw[row + i - 1];
        const s = i - len;
        if (s >= 0 && noEmpty(s, i)) {
          const before = j === 1
            ? fw[s]
            : (s >= 1 && line[s - 1] !== FILLED ? fw[prev + s - 1] : 0);
          ways = add(ways, before);
        }
        fw[row + i] = ways;
      }
    }
    for (let i = 0; i <= L; i++) bw[K * stride + i] = noFilled(i, L) ? 1 : 0;
    for (let j = K - 1; j >= 0; j--) {
      const len = clue[j];
      const row = j * stride;
      const next = (j + 1) * stride;
      for (let i = L - 1; i >= 0; i--) {
        let ways = line[i] === FILLED ? 0 : bw[row + i + 1];
        const end = i + len;
        if (end <= L && noEmpty(i, end)) {
          const after = j === K - 1
            ? bw[K * stride + end]
            : (end < L && line[end] !== FILLED ? bw[next + end + 1] : 0);
          ways = add(ways, after);
        }
        bw[row + i] = ways;
      }
    }

    const total = fw[K * stride + L];
    if (total === 0) {
      if (cache.size < CACHE_LIMIT) cache.set(key, null);
      return null;
    }
    const fillDiff = new Float64Array(L + 1);
    const fillSupport = new Float64Array(L);
    const emptySupport = new Float64Array(L);
    for (let j = 0; j < K; j++) {
      const len = clue[j];
      for (let s = 0; s + len <= L; s++) {
        const e = s + len;
        if (!noEmpty(s, e)) continue;
        const before = j === 0
          ? fw[s]
          : (s >= 1 && line[s - 1] !== FILLED ? fw[j * stride + s - 1] : 0);
        if (before === 0) continue;
        const after = j === K - 1
          ? bw[K * stride + e]
          : (e < L && line[e] !== FILLED ? bw[(j + 1) * stride + e + 1] : 0);
        if (after === 0) continue;
        const combinations = mul(before, after);
        fillDiff[s] += combinations;
        fillDiff[e] -= combinations;
      }
    }
    let running = 0;
    for (let i = 0; i < L; i++) {
      running += fillDiff[i];
      fillSupport[i] = Math.max(0, Math.min(cap, running));
      if (line[i] !== FILLED) {
        for (let j = 0; j <= K; j++) {
          const left = fw[j * stride + i];
          const right = bw[j * stride + i + 1];
          if (left > 0 && right > 0) {
            emptySupport[i] = add(emptySupport[i], mul(left, right));
          }
        }
      }
    }
    const out = new Uint8Array(L);
    for (let i = 0; i < L; i++) {
      const canFill = fillSupport[i] > 0;
      const canEmpty = emptySupport[i] > 0;
      if (!canFill && !canEmpty) {
        if (cache.size < CACHE_LIMIT) cache.set(key, null);
        return null;
      }
      out[i] = canFill && canEmpty ? UNKNOWN : canFill ? FILLED : EMPTY;
    }
    const result = { out, fillSupport, emptySupport, total };
    if (cache.size < CACHE_LIMIT) cache.set(key, result);
    return result;
  }

  function propagate(grid, stats, seedCells = null) {
    const queued = new Uint8Array(lineCount);
    const queue = [];
    let head = 0;
    const enqueue = (lineId) => {
      if (!queued[lineId]) {
        queued[lineId] = 1;
        queue.push(lineId);
      }
    };
    if (seedCells === null) {
      for (let i = 0; i < lineCount; i++) enqueue(i);
    } else {
      for (const cell of seedCells) {
        enqueue(Math.floor(cell / W));
        enqueue(H + (cell % W));
      }
    }
    const rowBuf = new Uint8Array(W);
    const colBuf = new Uint8Array(H);
    while (head < queue.length) {
      if (stopped) return false;
      const lineId = queue[head++];
      queued[lineId] = 0;
      let len, clue, buf;
      if (lineId < H) {
        const y = lineId;
        len = W;
        clue = rows[y];
        const start = y * W;
        for (let x = 0; x < W; x++) rowBuf[x] = grid[start + x];
        buf = rowBuf;
      } else {
        const x = lineId - H;
        len = H;
        clue = cols[x];
        for (let y = 0; y < H; y++) colBuf[y] = grid[y * W + x];
        buf = colBuf;
      }
      const result = solveLine(buf.subarray(0, len), clue);
      if (stopped) return false;
      if (!result) return false;
      stats[lineId] = result;
      if (lineId < H) {
        const start = lineId * W;
        for (let x = 0; x < W; x++) {
          const cell = start + x;
          const value = result.out[x];
          if (grid[cell] === UNKNOWN && value !== UNKNOWN) {
            grid[cell] = value;
            enqueue(H + x);
          }
        }
      } else {
        const x = lineId - H;
        for (let y = 0; y < H; y++) {
          const cell = y * W + x;
          const value = result.out[y];
          if (grid[cell] === UNKNOWN && value !== UNKNOWN) {
            grid[cell] = value;
            enqueue(y);
          }
        }
      }
    }
    return true;
  }

  function isSolved(grid) {
    for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) return false;
    return true;
  }

  function remember(grid) {
    let filled = 0;
    for (let i = 0; i < grid.length; i++) if (grid[i] !== UNKNOWN) filled++;
    if (filled > bestFilled) {
      bestFilled = filled;
      best = grid.slice();
    }
  }

  function probeCandidates(grid, stats, limit) {
    const candidates = [];
    for (let cell = 0; cell < gridSize; cell++) {
      if (grid[cell] !== UNKNOWN) continue;
      const y = Math.floor(cell / W);
      const x = cell % W;
      const row = stats[y];
      const col = stats[H + x];
      if (!row || !col) continue;
      const rp = x;
      const cp = y;
      const result = row.total <= col.total ? row : col;
      const p = result === row ? rp : cp;
      if (result.total <= 1) continue;
      const f = result.fillSupport[p];
      const e = result.emptySupport[p];
      if (f <= 0 || e <= 0) continue;
      const balance = Math.min(f, e) / (f + e);
      candidates.push({ cell, balance, total: result.total, score: balance / Math.log2(result.total + 1) });
    }
    candidates.sort((a, b) => b.score - a.score || b.balance - a.balance || a.total - b.total || a.cell - b.cell);
    return candidates.slice(0, limit).map((x) => x.cell);
  }

  function enumeratePlacements(line, clue, limit) {
    const L = line.length;
    const K = clue.length;
    const suffix = new Int16Array(K + 1);
    for (let j = K - 1; j >= 0; j--) suffix[j] = suffix[j + 1] + clue[j];
    const pattern = new Uint8Array(L).fill(EMPTY);
    const placements = [];
    function visitBlock(j, minStart) {
      if (placements.length > limit) return;
      if (j === K) {
        for (let p = minStart; p < L; p++) if (line[p] === FILLED) return;
        placements.push(pattern.slice());
        return;
      }
      const remaining = suffix[j] + (K - j - 1);
      const maxStart = L - remaining;
      for (let start = minStart; start <= maxStart; start++) {
        let possible = true;
        for (let p = minStart; p < start; p++) {
          if (line[p] === FILLED) { possible = false; break; }
        }
        const end = start + clue[j];
        if (possible) {
          for (let p = start; p < end; p++) {
            if (line[p] === EMPTY) { possible = false; break; }
          }
        }
        if (possible && j + 1 < K && line[end] === FILLED) possible = false;
        if (!possible) continue;
        for (let p = start; p < end; p++) pattern[p] = FILLED;
        visitBlock(j + 1, end + 1);
        for (let p = start; p < end; p++) pattern[p] = EMPTY;
        if (placements.length > limit) return;
      }
    }
    visitBlock(0, 0);
    return placements;
  }

  function branchChoice(grid, stats) {
    let bestCell = -1;
    let bestScore = -1;
    let bestTotal = Infinity;
    let bestLine = -1;
    for (let cell = 0; cell < gridSize; cell++) {
      if (grid[cell] !== UNKNOWN) continue;
      const y = Math.floor(cell / W);
      const x = cell % W;
      const row = stats[y];
      const col = stats[H + x];
      if (!row || !col) continue;
      const selected = row.total <= col.total ? row : col;
      const p = selected === row ? x : y;
      const f = selected.fillSupport[p];
      const e = selected.emptySupport[p];
      if (f <= 0 || e <= 0) continue;
      const balance = Math.min(f, e) / (f + e);
      const score = balance / Math.log2(selected.total + 1);
      if (score > bestScore || (score === bestScore && selected.total < bestTotal)) {
        bestCell = cell;
        bestScore = score;
        bestTotal = selected.total;
      }
    }
    for (let id = 0; id < lineCount; id++) {
      const result = stats[id];
      if (!result || result.total < 2 || result.total > 24) continue;
      const isRow = id < H;
      const len = isRow ? W : H;
      let unknown = false;
      for (let p = 0; p < len; p++) {
        const cell = isRow ? id * W + p : p * W + (id - H);
        if (grid[cell] === UNKNOWN) { unknown = true; break; }
      }
      if (unknown && (bestLine < 0 || result.total < stats[bestLine].total)) bestLine = id;
    }
    if (bestLine >= 0) {
      const isRow = bestLine < H;
      const len = isRow ? W : H;
      const clue = isRow ? rows[bestLine] : cols[bestLine - H];
      const line = new Uint8Array(len);
      if (isRow) {
        const start = bestLine * W;
        for (let p = 0; p < len; p++) line[p] = grid[start + p];
      } else {
        const x = bestLine - H;
        for (let p = 0; p < len; p++) line[p] = grid[p * W + x];
      }
      const placements = enumeratePlacements(line, clue, 24);
      if (placements.length === stats[bestLine].total && placements.length > 1) {
        const scored = placements.map((placement) => {
          let score = 0;
          for (let p = 0; p < len; p++) {
            const cell = isRow ? bestLine * W + p : p * W + (bestLine - H);
            if (grid[cell] !== UNKNOWN) continue;
            const cross = isRow ? stats[H + p] : stats[Math.floor(cell / W)];
            const crossPos = isRow ? bestLine : cell % W;
            const fill = cross.fillSupport[crossPos];
            const empty = cross.emptySupport[crossPos];
            const matching = placement[p] === FILLED ? fill : empty;
            score += Math.log((matching + 1) / (fill + empty + 2));
          }
          return { placement, score };
        });
        scored.sort((a, b) => b.score - a.score);
        return { line: bestLine, placements: scored.map((x) => x.placement) };
      }
    }
    return { cell: bestCell, firstValue: FILLED };
  }

  function visit(grid, stats, seeds, depth) {
    if (answer || stopped || nodes >= nodeBudget) return;
    nodes++;
    if (!propagate(grid, stats, seeds)) return;
    remember(grid);
    if (isSolved(grid)) {
      answer = grid.slice();
      return;
    }

    // Probe a small deterministic sample at the root and periodically down the tree.
    if (depth < 4 || depth % 3 === 0) {
      for (const cell of probeCandidates(grid, stats, depth === 0 ? 20 : 2)) {
        if (answer || stopped) return;
        if (grid[cell] !== UNKNOWN) continue;
        const yes = grid.slice();
        yes[cell] = FILLED;
        const yesStats = stats.slice();
        const yesOk = propagate(yes, yesStats, [cell]);
        if (stopped) return;
        const no = grid.slice();
        no[cell] = EMPTY;
        const noStats = stats.slice();
        const noOk = propagate(no, noStats, [cell]);
        if (stopped) return;
        if (!yesOk && !noOk) return;
        if (!yesOk || !noOk) {
          const chosen = yesOk ? yes : no;
          const chosenStats = yesOk ? yesStats : noStats;
          grid.set(chosen);
          stats = chosenStats;
          remember(grid);
          if (isSolved(grid)) {
            answer = grid.slice();
            return;
          }
          continue;
        }
        let changed = false;
        const changedCells = [];
        for (let i = 0; i < gridSize; i++) {
          if (grid[i] === UNKNOWN && yes[i] !== UNKNOWN && yes[i] === no[i]) {
            grid[i] = yes[i];
            changed = true;
            changedCells.push(i);
          }
        }
        if (changed) {
          const mergedStats = stats.slice();
          if (!propagate(grid, mergedStats, changedCells)) return;
          stats = mergedStats;
          remember(grid);
          if (isSolved(grid)) {
            answer = grid.slice();
            return;
          }
        }
      }
    }

    const choice = branchChoice(grid, stats);
    if (choice.line !== undefined) {
      const isRow = choice.line < H;
      const changed = [];
      for (const placement of choice.placements) {
        if (answer || stopped || nodes >= nodeBudget) return;
        const child = grid.slice();
        for (let p = 0; p < placement.length; p++) {
          const cell = isRow ? choice.line * W + p : p * W + (choice.line - H);
          if (child[cell] !== placement[p]) {
            child[cell] = placement[p];
            changed.push(cell);
          }
        }
        visit(child, stats.slice(), changed, depth + 1);
        changed.length = 0;
      }
      return;
    }
    if (choice.cell < 0) return;
    const first = grid.slice();
    first[choice.cell] = choice.firstValue;
    visit(first, stats.slice(), [choice.cell], depth + 1);
    if (answer || stopped || nodes >= nodeBudget) return;
    const second = grid.slice();
    second[choice.cell] = choice.firstValue === FILLED ? EMPTY : FILLED;
    visit(second, stats.slice(), [choice.cell], depth + 1);
  }

  visit(new Uint8Array(gridSize), new Array(lineCount), null, 0);
  return { grid: answer ?? best, solved: answer !== null };
}

function gridText(puzzle, grid) {
  const rows = [];
  for (let y = 0; y < puzzle.height; y++) {
    let row = '';
    for (let x = 0; x < puzzle.width; x++) row += grid[y * puzzle.width + x] === FILLED ? '#' : '.';
    rows.push(row);
  }
  return rows.join('\n') + '\n';
}

const inputDir = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const ids = readdirSync(inputDir).sort();
const areas = ids.map((id) => {
  const first = readFileSync(join(inputDir, id, 'puzzle.txt'), 'utf8').trim().split(/\r?\n/, 1)[0];
  const [w, h] = first.split(/\s+/).map(Number);
  return w * h;
});
const NODE_FLOOR = 40;
const variableBudget = TOTAL_SEARCH_NODES - NODE_FLOOR * ids.length;
const weights = areas.map((area) => area ** 1.25);
const weightTotal = weights.reduce((a, b) => a + b, 0);
const rawBudgets = weights.map((weight) => variableBudget * weight / weightTotal);
const nodeBudgets = rawBudgets.map((budget) => NODE_FLOOR + Math.floor(budget));
let remainingNodes = TOTAL_SEARCH_NODES - nodeBudgets.reduce((a, b) => a + b, 0);
const budgetOrder = rawBudgets.map((budget, i) => ({ i, remainder: budget - Math.floor(budget) }))
  .sort((a, b) => b.remainder - a.remainder || a.i - b.i);
for (let i = 0; i < remainingNodes; i++) nodeBudgets[budgetOrder[i].i]++;
for (let i = 0; i < ids.length; i++) {
  const id = ids[i];
  const puzzle = readPuzzle(readFileSync(join(inputDir, id, 'puzzle.txt'), 'utf8'));
  const nodeBudget = nodeBudgets[i];
  const workBudget = Math.max(BASE_WORK, areas[i] * WORK_MULTIPLIER);
  const result = solvePuzzle(puzzle, nodeBudget, workBudget);
  const dir = join(outputDir, id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'solution.txt'), gridText(puzzle, result.grid));
}
