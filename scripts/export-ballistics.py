"""Bake map-wide, double-sided bullet geometry from the accepted GLB; no Blender writes."""
from pathlib import Path
import hashlib
import json
import math
import os
import struct

ROOT = Path(__file__).resolve().parents[1]
# LOCKDOWN_RUNTIME_DIR (absolute, or relative to the repo) selects a map exported elsewhere
FOLDER = (ROOT / os.environ.get('LOCKDOWN_RUNTIME_DIR', 'public/campus')).resolve()
source = FOLDER / 'campus.glb'
raw = source.read_bytes()
source_digest = hashlib.sha256(raw).hexdigest()
revision_path = FOLDER / 'revision.json'
revision = json.loads(revision_path.read_text(encoding='utf-8'))
assert revision['files']['campus.glb'] == source_digest, 'campus.glb must match the accepted map revision'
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

triangles = []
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
            values = tuple(round(v, 4) for point in points for v in point)
            if values in seen:
                continue
            seen.add(values)
            triangles.extend(values)
            surfaces.append(surface)

out = FOLDER / 'ballistic.json'
encoded = json.dumps({'sourceSHA256': source_digest, 'triangles': triangles, 'surfaces': surfaces}, separators=(',', ':')).encode('utf-8')
out.write_bytes(encoded)
revision['files']['ballistic.json'] = hashlib.sha256(encoded).hexdigest()
revision_path.write_text(json.dumps(revision, ensure_ascii=False, indent=2) + '\n', encoding='utf-8', newline='\n')
print(f'{len(surfaces):,} bullet triangles; {out.stat().st_size:,} bytes')
