"""Bake bounded, double-sided bullet geometry from the accepted GLB; no Blender writes."""
from pathlib import Path
import hashlib
import json
import math
import struct

ROOT = Path(__file__).resolve().parents[1]
source = ROOT / 'public/campus/campus.glb'
raw = source.read_bytes()
length = struct.unpack_from('<I', raw, 12)[0]
gltf = json.loads(raw[20:20 + length])
binary = memoryview(raw)[28 + length:]

def accessor(index):
    a = gltf['accessors'][index]
    view = gltf['bufferViews'][a['bufferView']]
    count = {'SCALAR': 1, 'VEC3': 3}[a['type']]
    fmt = {5126: 'f', 5123: 'H', 5125: 'I'}[a['componentType']]
    stride = struct.calcsize('<' + fmt * count)
    assert view.get('byteStride', stride) == stride
    start = view.get('byteOffset', 0) + a.get('byteOffset', 0)
    return list(struct.iter_unpack('<' + fmt * count, binary[start:start + a['count'] * stride]))

triangles = []
surfaces = []
seen = set()
for node in gltf['nodes']:
    if 'mesh' not in node or 'EXT_mesh_gpu_instancing' in node.get('extensions', {}):
        continue  # Instanced foliage has separate movement proxies; leaves do not stop bullets.
    assert not any(k in node for k in ('matrix', 'translation', 'rotation', 'scale'))
    for primitive in gltf['meshes'][node['mesh']]['primitives']:
        material = gltf['materials'][primitive['material']]['name']
        if material.startswith('LEAF_'):
            continue
        positions = accessor(primitive['attributes']['POSITION'])
        ids = [v[0] for v in accessor(primitive['indices'])]
        surface = 'glass' if material.startswith('GLASS_') else 'metal' if any(k in material.lower() for k in ('metal', 'steel', '金属', '钢', '设备')) else 'concrete'
        for i in range(0, len(ids), 3):
            points = [positions[ids[i+j]] for j in range(3)]
            lo = [min(p[k] for p in points) for k in range(3)]
            hi = [max(p[k] for p in points) for k in range(3)]
            if hi[0] < -107 or lo[0] > -24 or hi[2] < -58 or lo[2] > 28 or hi[1] < -8 or lo[1] > 35:
                continue
            ab = [points[1][k]-points[0][k] for k in range(3)]
            ac = [points[2][k]-points[0][k] for k in range(3)]
            cross = [ab[1]*ac[2]-ab[2]*ac[1], ab[2]*ac[0]-ab[0]*ac[2], ab[0]*ac[1]-ab[1]*ac[0]]
            if math.hypot(*cross) < 1e-7:
                continue
            values = tuple(round(v, 4) for point in points for v in point)
            if values in seen:
                continue
            seen.add(values)
            triangles.extend(values)
            surfaces.append(surface)

out = ROOT / 'public/campus/ballistic.json'
out.write_text(json.dumps({'sourceSHA256': hashlib.sha256(raw).hexdigest(), 'triangles': triangles, 'surfaces': surfaces}, separators=(',', ':')))
print(f'{len(surfaces):,} bullet triangles; {out.stat().st_size:,} bytes')
