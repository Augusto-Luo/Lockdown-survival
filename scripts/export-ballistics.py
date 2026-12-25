"""Bake map-wide, double-sided bullet geometry from the exported model; no Blender writes.

Reads campus.full.glb, the model tools/map/export_runtime.py wrote, not the slimmed campus.glb the
game loads: that one is compressed and its materials are merged, and bullets tell surfaces apart by
material name.

Writes ballistic.bin, which src/world/ballistic-data.js reads back into the same triangles, in the
same order. Little-endian:

    "LKBT", u32 version (1), u32 header length, header (JSON, UTF-8), body (zlib)

Triangle corners share positions (2.3 M corners, 0.4 M distinct here), so the body holds each
position once, in order of first use, and then says per corner which one it is:

    x of every position, then y, then z: the step from the previous position's value, in 1/scale m,
        zigzag (0, -1, 1, -2 ... as 0, 1, 2, 3 ...) as a varint (7 bits a byte, low bits first)
    one byte per corner: 0 a position not used before (the next one), 1-254 the position of the
        corner that many corners back, 255 an older one
    for each 255, in order: how many positions back from the next unused one, as a varint

The header lists the surface kinds and, as [kind, triangles, kind, triangles ...], the runs they
come in.
"""
from pathlib import Path
import hashlib
import json
import math
import os
import struct
import zlib

ROOT = Path(__file__).resolve().parents[1]
# LOCKDOWN_RUNTIME_DIR (absolute, or relative to the repo) selects a map exported elsewhere
FOLDER = (ROOT / os.environ.get('LOCKDOWN_RUNTIME_DIR', 'public/campus')).resolve()
# beside a scratch export, otherwise beside the blends (tools/map/common.py MODEL_SOURCE)
source = (FOLDER if os.environ.get('LOCKDOWN_RUNTIME_DIR') else ROOT.parent / 'lockdown-source') / 'campus.full.glb'
raw = source.read_bytes()
source_digest = hashlib.sha256(raw).hexdigest()
revision_path = FOLDER / 'revision.json'
revision = json.loads(revision_path.read_text(encoding='utf-8'))
assert revision['modelSourceSHA256'] == source_digest, 'campus.full.glb must be the model of the accepted map revision'
length = struct.unpack_from('<I', raw, 12)[0]
gltf = json.loads(raw[20:20 + length])
binary = memoryview(raw)[28 + length:]
bounds = json.loads((FOLDER / 'map.json').read_text(encoding='utf-8'))['bounds']
padding = 4

def accessor(index):
    a = gltf['accessors'][index]
    view = gltf['bufferViews'][a['bufferView']]
    count = {'SCALAR': 1, 'VEC3': 3}[a['type']]
    fmt = {5126: 'f', 5123: 'H', 5125: 'I'}[a['componentType']]
    stride = struct.calcsize('<' + fmt * count)
    assert view.get('byteStride', stride) == stride
    start = view.get('byteOffset', 0) + a.get('byteOffset', 0)
    return list(struct.iter_unpack('<' + fmt * count, binary[start:start + a['count'] * stride]))

SCALE = 10_000  # corners are rounded to 0.1 mm
WINDOW = 254

def varint(out, value):
    while value > 127:
        out.append(value & 127 | 128)
        value >>= 7
    out.append(value)

positions_seen = {}  # lattice position -> index; dicts keep the order of first use
last_use = []        # per position, the corner that used it last
corners = bytearray()
older = bytearray()
surfaces = []
seen = set()
for node in gltf['nodes']:
    if 'mesh' not in node or 'EXT_mesh_gpu_instancing' in node.get('extensions', {}):
        continue  # Instanced foliage has separate movement proxies; leaves do not stop bullets.
    assert not any(k in node for k in ('matrix', 'translation', 'rotation', 'scale'))
    for primitive in gltf['meshes'][node['mesh']]['primitives']:
        material = gltf['materials'][primitive['material']]['name']
        if material.startswith('LEAF_') or 'RCP_贴花' in material:
            continue  # leaves and recipe decal quads (paint 2.5 cm off a wall) do not stop bullets
        positions = accessor(primitive['attributes']['POSITION'])
        ids = [v[0] for v in accessor(primitive['indices'])]
        surface = 'glass' if material.startswith('GLASS_') else 'metal' if any(k in material.lower() for k in ('metal', 'steel', '金属', '钢', '设备')) else 'concrete'
        for i in range(0, len(ids), 3):
            points = [positions[ids[i+j]] for j in range(3)]
            lo = [min(p[k] for p in points) for k in range(3)]
            hi = [max(p[k] for p in points) for k in range(3)]
            if hi[0] < bounds['minX'] - padding or lo[0] > bounds['maxX'] + padding or hi[2] < bounds['minZ'] - padding or lo[2] > bounds['maxZ'] + padding or hi[1] < -16 or lo[1] > 35:
                continue
            ab = [points[1][k]-points[0][k] for k in range(3)]
            ac = [points[2][k]-points[0][k] for k in range(3)]
            cross = [ab[1]*ac[2]-ab[2]*ac[1], ab[2]*ac[0]-ab[0]*ac[2], ab[0]*ac[1]-ab[1]*ac[0]]
            if math.hypot(*cross) < 1e-7:
                continue
            # round half to even on the decimal value, as the JSON this file replaces did
            lattice = tuple(tuple(round(round(v, 4) * SCALE) for v in point) for point in points)
            if lattice in seen:
                continue
            seen.add(lattice)
            surfaces.append(surface)
            for point in lattice:
                corner = len(corners)
                index = positions_seen.get(point)
                if index is None:
                    index = positions_seen[point] = len(last_use)
                    last_use.append(corner)
                    corners.append(0)
                    continue
                back = corner - last_use[index]
                last_use[index] = corner
                if back <= WINDOW:
                    corners.append(back)
                else:
                    corners.append(255)
                    varint(older, len(last_use) - index)

body = bytearray()
for axis in range(3):
    previous = 0
    for point in positions_seen:
        assert abs(point[axis]) < 2 ** 30, 'a corner lies outside what the format holds'
        step = point[axis] - previous
        previous = point[axis]
        varint(body, step * 2 if step >= 0 else -step * 2 - 1)
body += corners
body += older

kinds = list(dict.fromkeys(surfaces))
runs = []
for surface in surfaces:
    kind = kinds.index(surface)
    if runs and runs[-2] == kind:
        runs[-1] += 1
    else:
        runs += [kind, 1]
header = json.dumps({
    'sourceSHA256': source_digest,
    'scale': SCALE,
    'positions': len(positions_seen),
    'triangles': len(surfaces),
    'bodyBytes': len(body),
    'surfaces': kinds,
    'runs': runs,
}, separators=(',', ':')).encode('utf-8')
encoded = b'LKBT' + struct.pack('<II', 1, len(header)) + header + zlib.compress(bytes(body), 9)
out = FOLDER / 'ballistic.bin'
out.write_bytes(encoded)
revision['files']['ballistic.bin'] = hashlib.sha256(encoded).hexdigest()
revision_path.write_text(json.dumps(revision, ensure_ascii=False, indent=2) + '\n', encoding='utf-8', newline='\n')
print(f'{len(surfaces):,} bullet triangles on {len(positions_seen):,} positions; {len(encoded):,} bytes')
