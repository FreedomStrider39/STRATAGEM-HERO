/**
 * Terminal Arcade — puzzle generators for the two Helldivers-style terminal
 * minigames added in the "Wings of Annihilation" update:
 *
 *  - Fuel Routing: a grid with a LOCAL STORAGE start cell on the left and a
 *    yellow NEW TARGET cell on the right, linked by a hidden random path.
 *    Move the fuel token one cell at a time; the next square ahead is shown
 *    white and the one after that grey. A wrong move flashes the whole grid
 *    red for a second, then resets the token to the start.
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

const randInt = (n: number): number => Math.floor(Math.random() * n);
const clampIndex = (v: number, max: number): number => Math.max(0, Math.min(max - 1, v));

/**
 * Builds a simple hidden path that runs LEFT TO RIGHT: START sits somewhere on
 * the left edge, FINISH on the right edge. The route steps right one column at
 * a time with small up/down jogs, so it is readable rather than a sprawling
 * maze: no leftward detours, no crossing itself.
 */
export function generateFuelPuzzle(level: number): FuelPuzzle {
  const size = fuelGridSize(level);
  const startRow = randInt(size);
  let r = startRow;
  const path: GridPos[] = [{ r, c: 0 }];
  let verticalSteps = 0;

  // Step across columns 0 .. size-2, optionally jogging one row up/down first.
  for (let c = 0; c < size - 1; c++) {
    if (randInt(2) === 1) {
      let dir = randInt(2) === 0 ? -1 : 1;
      if (r + dir < 0 || r + dir >= size) dir = -dir;
      const nr = r + dir;
      if (nr >= 0 && nr < size) {
        r = nr;
        path.push({ r, c });
        verticalSteps += 1;
      }
    }
    path.push({ r, c: c + 1 });
  }

  // Finish row is near where the path arrives, so the last jog stays short.
  let finishRow = clampIndex(r + randInt(5) - 2, size);
  if (finishRow === r && verticalSteps < 2) {
    finishRow = clampIndex(r + (r === 0 ? 1 : -1), size);
  }
  while (r !== finishRow) {
    r += finishRow > r ? 1 : -1;
    path.push({ r, c: size - 1 });
    verticalSteps += 1;
  }

  return {
    size,
    start: { r: startRow, c: 0 },
    finish: { r: finishRow, c: size - 1 },
    path,
  };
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
