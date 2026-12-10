/** Dependency-free broad phase for world-space AABBs. Narrow phase stays in the game. */
export class SpatialHash3D {
  #cells = new Map();
  #entries = new Map();
  #overflow = new Set();
  #stamp = 0;

  constructor({ cellSize = 8, maxCellsPerItem = 512, maxCellsPerQuery = 4096 } = {}) {
    if (!Number.isFinite(cellSize) || cellSize <= 0) throw new RangeError('cellSize must be positive and finite');
    for (const value of [maxCellsPerItem, maxCellsPerQuery]) {
      if (!Number.isSafeInteger(value) || value < 1) throw new RangeError('cell limits must be positive safe integers');
    }
    // Changing cell size after insertion would invalidate the index.
    Object.defineProperties(this, {
      cellSize: { value: cellSize, enumerable: true },
      maxCellsPerItem: { value: maxCellsPerItem, enumerable: true },
      maxCellsPerQuery: { value: maxCellsPerQuery, enumerable: true },
    });
  }

  get size() { return this.#entries.size; }
  get cellCount() { return this.#cells.size; }
  get overflowSize() { return this.#overflow.size; }
  has(id) { return this.#entries.has(id); }

  /** Insert or replace an ID. Bounds are copied; payload is retained by reference. */
  set(id, bounds, payload = id) {
    const range = this.#range(bounds); // Validate before replacing a valid existing entry.
    let entry = this.#entries.get(id);
    if (entry) this.#unlink(entry);
    else {
      entry = { id, keys: [], stamp: 0 };
      this.#entries.set(id, entry);
    }
    entry.payload = payload;
    entry.minX = bounds.min.x; entry.minY = bounds.min.y; entry.minZ = bounds.min.z;
    entry.maxX = bounds.max.x; entry.maxY = bounds.max.y; entry.maxZ = bounds.max.z;
    if (range.count > this.maxCellsPerItem) {
      this.#overflow.add(entry);
    } else {
      for (let x = range.x0; x <= range.x1; x++) {
        for (let y = range.y0; y <= range.y1; y++) {
          for (let z = range.z0; z <= range.z1; z++) {
            const key = `${x},${y},${z}`;
            let cell = this.#cells.get(key);
            if (!cell) this.#cells.set(key, cell = new Set());
            cell.add(entry);
            entry.keys.push(key);
          }
        }
      }
    }
    return this;
  }

  /** Update an existing ID; preserve its payload unless a third argument is given. */
  update(id, bounds, payload) {
    const entry = this.#entries.get(id);
    if (!entry) throw new Error('Cannot update an unknown collider ID');
    return this.set(id, bounds, arguments.length >= 3 ? payload : entry.payload);
  }

  remove(id) {
    const entry = this.#entries.get(id);
    if (!entry) return false;
    this.#unlink(entry);
    return this.#entries.delete(id);
  }

  clear() {
    this.#cells.clear();
    this.#entries.clear();
    this.#overflow.clear();
    this.#stamp = 0;
  }

  /** Return unique entry payloads with inclusive AABB overlap; reuse and reset out. */
  query(bounds, out = []) {
    const range = this.#range(bounds);
    out.length = 0;
    if (++this.#stamp >= Number.MAX_SAFE_INTEGER) {
      this.#stamp = 1;
      for (const entry of this.#entries.values()) entry.stamp = 0;
    }
    const stamp = this.#stamp;
    if (range.count > this.maxCellsPerQuery) {
      // Huge sweeps stay correct without iterating billions of empty grid cells.
      for (const entry of this.#entries.values()) this.#visit(entry, bounds, stamp, out);
    } else {
      for (let x = range.x0; x <= range.x1; x++) {
        for (let y = range.y0; y <= range.y1; y++) {
          for (let z = range.z0; z <= range.z1; z++) {
            const cell = this.#cells.get(`${x},${y},${z}`);
            if (cell) for (const entry of cell) this.#visit(entry, bounds, stamp, out);
          }
        }
      }
      for (const entry of this.#overflow) this.#visit(entry, bounds, stamp, out);
    }
    return out;
  }

  #visit(entry, bounds, stamp, out) {
    if (entry.stamp === stamp) return;
    entry.stamp = stamp;
    if (entry.minX <= bounds.max.x && entry.maxX >= bounds.min.x &&
        entry.minY <= bounds.max.y && entry.maxY >= bounds.min.y &&
        entry.minZ <= bounds.max.z && entry.maxZ >= bounds.min.z) out.push(entry.payload);
  }

  #unlink(entry) {
    this.#overflow.delete(entry);
    for (const key of entry.keys) {
      const cell = this.#cells.get(key);
      cell.delete(entry);
      if (cell.size === 0) this.#cells.delete(key);
    }
    entry.keys.length = 0;
  }

  #range(bounds) {
    const min = bounds?.min, max = bounds?.max;
    if (!min || !max) throw new TypeError('Expected { min: {x,y,z}, max: {x,y,z} }');
    for (const axis of ['x', 'y', 'z']) {
      if (!Number.isFinite(min[axis]) || !Number.isFinite(max[axis]) || min[axis] > max[axis]) {
        throw new RangeError('AABB coordinates must be finite and min <= max');
      }
    }
    const x0 = Math.floor(min.x / this.cellSize), x1 = Math.floor(max.x / this.cellSize);
    const y0 = Math.floor(min.y / this.cellSize), y1 = Math.floor(max.y / this.cellSize);
    const z0 = Math.floor(min.z / this.cellSize), z1 = Math.floor(max.z / this.cellSize);
    if (![x0, x1, y0, y1, z0, z1].every(Number.isSafeInteger)) {
      throw new RangeError('Cell coordinates exceed the safe integer range');
    }
    return { x0, x1, y0, y1, z0, z1, count: (x1 - x0 + 1) * (y1 - y0 + 1) * (z1 - z0 + 1) };
  }
}
