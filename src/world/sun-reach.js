// How the exported map's batches are grouped: by whether their bounding box reaches into `cast` and
// into `receive`, the yard around the arena plus the underground hall. That was once as far as the
// sun's shadows went. The game no longer reads it (the whole map casts, src/render/map-light.js); only
// scripts/diet-map.mjs and scripts/verify-map.mjs do.
//
// scripts/diet-map.mjs applies the same test to the batches of the exported model before it merges
// them, and writes the answer on each merged batch (node extras `sunReach`). A merged batch is larger
// than the batches it came from, so testing its own box here would light the edge of the yard
// differently from the model as exported.
export function sunReach(stadium) {
  const low = stadium ? -16 : -5;
  const cast = { min: [-132, low, -88], max: [-18, 32, 37] },
    receive = { min: [-106, low, -57], max: [-25, 32, 27] };
  if (stadium)
    for (const box of [cast, receive])
      for (let i = 0; i < 3; i++) {
        box.min[i] = Math.min(box.min[i], stadium.min[i]);
        box.max[i] = Math.max(box.max[i], stadium.max[i]);
      }
  return { cast, receive };
}

// Box3.intersectsBox for plain { min, max } boxes: touching counts
export const reaches = (box, into) =>
  [0, 1, 2].every(
    (i) => box.max[i] >= into.min[i] && box.min[i] <= into.max[i],
  );
