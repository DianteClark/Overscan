import {
  CollisionMap,
  COLLISION_ALL,
  COLLISION_TOP,
  TILE_PROP_LADDER,
} from "shared/lib/overscan/engine/collision";

describe("CollisionMap", () => {
  // 4x3 map with a wall at (2,1) and a one-way platform at (1,2)
  const tiles = [
    0,
    0,
    0,
    0,
    0,
    0,
    COLLISION_ALL,
    0,
    0,
    COLLISION_TOP,
    TILE_PROP_LADDER,
    0,
  ];
  const map = new CollisionMap(tiles, 4, 3);

  test("reads tiles and treats outside as solid", () => {
    expect(map.at(2, 1)).toBe(COLLISION_ALL);
    expect(map.at(-1, 0)).toBe(COLLISION_ALL);
    expect(map.at(4, 0)).toBe(COLLISION_ALL);
    expect(map.atOpenTop(1, -1)).toBe(0);
  });

  test("walls block movement into them", () => {
    const box = { x: 8, y: 8, w: 8, h: 8 };
    expect(map.blocksMove(box, 8, 0)).toBe(true);
    expect(map.blocksMove(box, 0, -8)).toBe(false);
  });

  test("one way platforms only block from above", () => {
    const above = { x: 8, y: 8, w: 8, h: 8 };
    expect(map.blocksMove(above, 0, 1)).toBe(true);
    const below = { x: 8, y: 24, w: 8, h: 8 };
    expect(map.blocksMove(below, 0, -8)).toBe(false);
  });

  test("ladders", () => {
    expect(map.isLadder(2, 2)).toBe(true);
    expect(map.isLadder(1, 2)).toBe(false);
  });
});
