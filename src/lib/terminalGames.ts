/**
 * Terminal Arcade — puzzle generators for the two Helldivers-style terminal
 * minigames added in the "Wings of Annihilation" update:
 *
 *  - Fuel Routing: a grid with a START and FINISH cell and a hidden random
 *    path between them. Move the fuel cube one cell at a time; a wrong cell
 *    flashes red for a second (all wrong cells found so far flash together)
 *    and the cube resets to START.
 *  - Block Maze: an auto-scrolling grid. Yellow walls scroll down by
 *    themselves; steer the red square through the gaps and survive until the
 *    striped finish line reaches you.
 */

// ---------------------------------------------------------------------------
// Fuel Routing
// ---------------------------------------------------------------------------

export interface GridPos {
  r: number;
  c: number;
}

export interface FuelPuzzle {
  size: number;
  start: GridPos;
  finish: GridPos;
  /** Hidden solution, from start to finish (inclusive). */
  path: GridPos[];
}

export const fuelGridSize = (level: number): number =>
  Math.min(8, 5 + Math.floor((level - 1) / 2));

const shuffle = <T,>(items: T[]): T[] => {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
};

const randInt = (n: number): number => Math.floor(Math.random() * n);
const clampCol = (v: number, cols: number): number => Math.max(0, Math.min(cols - 1, v));

const FUEL_DIRS: GridPos[] = [
  { r: 1, c: 0 },
  { r: -1, c: 0 },
  { r: 0, c: 1 },
  { r: 0, c: -1 },
];

/**
 * Builds a random simple path from the top-left corner to the bottom-right
 * corner. The path is guaranteed to exist and to be longer than the plain
 * diagonal-ish shortest route, so it feels like a pattern rather than a
 * straight line.
 */
export function generateFuelPuzzle(level: number): FuelPuzzle {
  const size = fuelGridSize(level);
  const start: GridPos = { r: 0, c: 0 };
  const finish: GridPos = { r: size - 1, c: size - 1 };
  const manhattan = (size - 1) * 2;
  const minCells = manhattan + size;
  const maxCells = Math.min(size * size - 1, manhattan + size * 2 + 1);

  for (let attempt = 0; attempt < 40; attempt++) {
    const visited: boolean[][] = Array.from({ length: size }, () =>
      Array<boolean>(size).fill(false)
    );
    const path: GridPos[] = [{ ...start }];
    visited[0][0] = true;
    let budget = 18000;

    const dfs = (r: number, c: number): boolean => {
      if (budget-- <= 0) return false;
      if (r === finish.r && c === finish.c) {
        return path.length >= minCells && path.length <= maxCells;
      }
      if (path.length >= maxCells) return false;
      for (const d of shuffle(FUEL_DIRS)) {
        const nr = r + d.r;
        const nc = c + d.c;
        if (nr < 0 || nc < 0 || nr >= size || nc >= size) continue;
        if (visited[nr][nc]) continue;
        // Prune when even the shortest remaining route cannot beat the minimum
        // or the maximum: too far from the finish, or out of room to wiggle.
        const remaining = Math.abs(finish.r - nr) + Math.abs(finish.c - nc);
        if (path.length + 1 + remaining > maxCells) continue;
        if (path.length + 1 > maxCells) continue;
        visited[nr][nc] = true;
        path.push({ r: nr, c: nc });
        if (dfs(nr, nc)) return true;
        path.pop();
        visited[nr][nc] = false;
        if (budget-- <= 0) return false;
      }
      return false;
    };

    if (dfs(0, 0)) {
      return { size, start, finish, path: path.map((p) => ({ ...p })) };
    }
  }

  // Deterministic fallback (should virtually never be needed): down the left
  // side, across the top, then down the right side.
  const fallback: GridPos[] = [];
  for (let r = 0; r < size; r++) fallback.push({ r, c: 0 });
  for (let c = 1; c < size; c++) fallback.push({ r: size - 1, c });
  return { size, start, finish, path: fallback };
}

// ---------------------------------------------------------------------------
// Block Maze (auto-scrolling grid)
// ---------------------------------------------------------------------------

export const MAZE_COLS = 11;
export const MAZE_ROWS = 11;
export const MAZE_PLAYER_START_ROW = 9;
export const MAZE_PLAYER_START_COL = 5;

/** 0 = floor, 1 = yellow wall, 2 = striped finish line. */
export type MazeCell = 0 | 1 | 2;

export interface MazeLevel {
  cols: number;
  rows: number;
  world: MazeCell[][];
  finishIndex: number;
  stepMs: number;
  playerRow: number;
  playerCol: number;
}

/** How often the world shifts down one row — gets faster as levels rise. */
export const mazeStepMs = (level: number): number =>
  Math.max(210, 500 - (level - 1) * 24);

/**
 * Builds the scrolling world. Rows near the top are empty so the player has
 * time to prepare; yellow wall rows then scroll down in bands. Every band has
 * straight vertical lanes (2 lanes early, 3 from level 3) that are reachable
 * from the open row before it, with an open row separating bands. The finish
 * line spans the full width and arrives after the last band.
 */
export function generateMazeLevel(level: number): MazeLevel {
  const cols = MAZE_COLS;
  const rows = MAZE_ROWS;
  const emptyRow = (): MazeCell[] => Array<MazeCell>(cols).fill(0);
  const world: MazeCell[][] = [];

  // Leading calm rows; the player stands on the last visible row, so the first
  // wall reaches them after a few shifts.
  const lead = rows + 2;
  for (let i = 0; i < lead; i++) world.push(emptyRow());

  const laneCount = level <= 2 ? 2 : 3;
  const wallRowsTarget = 5 + Math.min(6, level);
  let built = 0;
  while (built < wallRowsTarget) {
    const band = Math.min(wallRowsTarget - built, 1 + randInt(2));
    // Pick the band's lanes. The first band keeps one lane near the player's
    // starting column so the opening is always fair.
    const lanes = new Set<number>();
    if (built === 0) {
      lanes.add(clampCol(MAZE_PLAYER_START_COL + randInt(3) - 1, cols));
    }
    while (lanes.size < laneCount) lanes.add(randInt(cols));
    for (let i = 0; i < band; i++) {
      const row = Array<MazeCell>(cols).fill(1);
      lanes.forEach((lane) => {
        row[lane] = 0;
      });
      world.push(row);
      built += 1;
    }
    world.push(emptyRow());
  }

  // One more calm row, then the striped finish line spanning the whole width.
  world.push(emptyRow());
  const finishIndex = world.length;
  world.push(Array<MazeCell>(cols).fill(2));

  // Padding below the finish so the transform has rows to slide into.
  for (let i = 0; i < rows + 2; i++) world.push(emptyRow());

  return {
    cols,
    rows,
    world,
    finishIndex,
    stepMs: mazeStepMs(level),
    playerRow: MAZE_PLAYER_START_ROW,
    playerCol: MAZE_PLAYER_START_COL,
  };
}

// ---------------------------------------------------------------------------
// Shared arcade scoring
// ---------------------------------------------------------------------------

export const ARCADE_START_TIME = 60;
export const ARCADE_MAX_TIME = 60;
/** Seconds added back to the clock for every cleared puzzle. */
export const ARCADE_CLEAR_BONUS = 2;
/** Points for clearing a puzzle at the given level. */
export const arcadePointsForLevel = (level: number): number => 100 * level;

export const formatArcadeTime = (seconds: number): string =>
  `${Math.max(0, seconds).toFixed(1)}s`;
