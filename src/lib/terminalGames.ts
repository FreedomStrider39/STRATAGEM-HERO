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
  Math.min(12, 9 + Math.floor((level - 1) / 2));

const shuffle = <T,>(items: T[]): T[] => {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
};

const randInt = (n: number): number => Math.floor(Math.random() * n);
const clampIndex = (v: number, max: number): number => Math.max(0, Math.min(max - 1, v));

const FUEL_DIRS: GridPos[] = [
  { r: 1, c: 0 },
  { r: -1, c: 0 },
  { r: 0, c: 1 },
  { r: 0, c: -1 },
];

/**
 * Builds a random simple path that runs LEFT TO RIGHT: START sits somewhere on
 * the left edge, FINISH somewhere on the right edge, and the hidden route
 * between them winds around the grid (always longer than the direct route).
 */
export function generateFuelPuzzle(level: number): FuelPuzzle {
  const size = fuelGridSize(level);
  const start: GridPos = { r: randInt(size), c: 0 };
  const finish: GridPos = { r: randInt(size), c: size - 1 };
  const manhattan = Math.abs(finish.r - start.r) + (size - 1);
  const minCells = manhattan + size;
  const maxCells = Math.min(size * size - 2, manhattan + size * 2 + 1);

  for (let attempt = 0; attempt < 40; attempt++) {
    const visited: boolean[][] = Array.from({ length: size }, () =>
      Array<boolean>(size).fill(false)
    );
    const path: GridPos[] = [{ ...start }];
    visited[start.r][start.c] = true;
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
        // Prune when the remaining distance makes it impossible to stay
        // within the maximum length.
        const remaining = Math.abs(finish.r - nr) + Math.abs(finish.c - nc);
        if (path.length + 1 + remaining > maxCells) continue;
        visited[nr][nc] = true;
        path.push({ r: nr, c: nc });
        if (dfs(nr, nc)) return true;
        path.pop();
        visited[nr][nc] = false;
        if (budget-- <= 0) return false;
      }
      return false;
    };

    if (dfs(start.r, start.c)) {
      return { size, start, finish, path: path.map((p) => ({ ...p })) };
    }
  }

  // Deterministic fallback (should virtually never be needed): straight to the
  // finish row in the first column, then right along that row.
  const fallback: GridPos[] = [{ r: start.r, c: 0 }];
  if (finish.r !== start.r) {
    const step = finish.r > start.r ? 1 : -1;
    for (let r = start.r + step; r !== finish.r + step; r += step) {
      fallback.push({ r, c: 0 });
    }
  }
  for (let c = 1; c < size; c++) fallback.push({ r: finish.r, c });
  return { size, start, finish, path: fallback };
}

// ---------------------------------------------------------------------------
// Block Maze (auto-scrolling grid)
// ---------------------------------------------------------------------------

export const MAZE_COLS = 11;
export const MAZE_ROWS = 11;
export const MAZE_PLAYER_START_ROW = 5;
export const MAZE_PLAYER_START_COL = 2;

/** 0 = floor, 1 = yellow wall, 2 = striped finish line. */
export type MazeCell = 0 | 1 | 2;

export interface MazeLevel {
  cols: number;
  rows: number;
  /**
   * Scrolling world stored column-major: world[columnIndex][rowIndex].
   * Column 0 enters first; the world slides right-to-left so play progresses
   * from the left side of the board toward the finish line on the right.
   */
  world: MazeCell[][];
  finishIndex: number;
  stepMs: number;
  playerRow: number;
  playerCol: number;
}

/** How often the world shifts left one column — gets faster as levels rise. */
export const mazeStepMs = (level: number): number =>
  Math.max(210, 500 - (level - 1) * 24);

/**
 * Builds the scrolling world (left to right). The first columns are empty so
 * the player has time to prepare; yellow wall columns then scroll in from the
 * right in bands. Every band has straight horizontal lanes (2 lanes early, 3
 * from level 3) that are reachable from the open column before it, with an
 * open column separating bands. The finish line spans the full height and
 * arrives from the right after the last band.
 */
export function generateMazeLevel(level: number): MazeLevel {
  const cols = MAZE_COLS;
  const rows = MAZE_ROWS;
  const emptyCol = (): MazeCell[] => Array<MazeCell>(rows).fill(0);
  const world: MazeCell[][] = [];

  // Leading calm columns before the first wall column scrolls in.
  const lead = 6;
  for (let i = 0; i < lead; i++) world.push(emptyCol());

  const laneCount = level <= 2 ? 2 : 3;
  const wallColsTarget = 5 + Math.min(6, level);
  let built = 0;
  while (built < wallColsTarget) {
    const band = Math.min(wallColsTarget - built, 1 + randInt(2));
    // Each band has persistent lane rows. The first band keeps one lane near
    // the player's starting row so the opening is always fair.
    const lanes = new Set<number>();
    if (built === 0) {
      lanes.add(clampIndex(MAZE_PLAYER_START_ROW + randInt(3) - 1, rows));
    }
    while (lanes.size < laneCount) lanes.add(randInt(rows));
    for (let i = 0; i < band; i++) {
      const column = Array<MazeCell>(rows).fill(1);
      lanes.forEach((lane) => {
        column[lane] = 0;
      });
      world.push(column);
      built += 1;
    }
    world.push(emptyCol());
  }

  // One more calm column, then the striped finish line spanning full height.
  world.push(emptyCol());
  const finishIndex = world.length;
  world.push(Array<MazeCell>(rows).fill(2));

  // Padding past the finish so the transform has columns to slide into.
  for (let i = 0; i < cols + 2; i++) world.push(emptyCol());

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
