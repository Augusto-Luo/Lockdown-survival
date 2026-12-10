"""Move the FPS copy's east R05 ladder clear of the retained V41 stair support.

Always rebuilds from the immutable preview export, never from an adapted output.
Run before export-ballistics.py so movement and bullet geometry share this model.
"""
from collections import defaultdict
from functools import lru_cache
from pathlib import Path
import argparse
import copy
import hashlib
import json
import math
import struct


ROOT = Path(__file__).resolve().parents[1]
UPSTREAM = ROOT.parent / 'campus-rain-preview/assets'
OUT = ROOT / 'public/campus'
SHIFT = -.75
LADDER = 'UpperDeck_R05_东直梯'
LANDING = LADDER + '顶部落脚_平台'
# Each tuple is (fixed far endpoint, original opening endpoint, new endpoint).
GUARDS = {
    'UpperDeck_R05_环廊边界9': (-20.5, -37.9, -38.65),
    'UpperDeck_R05_环廊边界10': (-46.4, -39.1, -39.85),
}
OLD_LANDING = ((-55.02, -54.6), (9.4, 9.6), (-39.1, -37.9))
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--check', action='store_true', help='verify deterministic outputs without writing')
args = parser.parse_args()


def sha(path):
    digest = hashlib.sha256()
    with path.open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(block)
    return digest.hexdigest()


def selected(name):
    return name.startswith(LADDER) or any(name.startswith(g + '_') for g in GUARDS)


def affine_z(z, guard):
    far, old, new = GUARDS[guard]
    return far + (z - far) * (new - far) / (old - far)


raw = (UPSTREAM / 'campus.glb').read_bytes()
assert struct.unpack_from('<4sII', raw) == (b'glTF', 2, len(raw))
json_size, json_kind = struct.unpack_from('<II', raw, 12)
assert json_kind == 0x4e4f534a
gltf = json.loads(raw[20:20 + json_size])
bin_size, bin_kind = struct.unpack_from('<II', raw, 20 + json_size)
assert bin_kind == 0x004e4942 and 28 + json_size + bin_size == len(raw)
binary = bytearray(raw[28 + json_size:])
assert len(gltf['buffers']) == 1
config = json.loads((UPSTREAM / 'map.json').read_text())
floor_sources = json.loads((UPSTREAM / 'floor-sources.json').read_text())
blend = ROOT.parent / config['source']
immutable = {p: sha(p) for p in (
    UPSTREAM / 'campus.glb', UPSTREAM / 'map.json',
    UPSTREAM / 'floor-sources.json', blend,
)}
assert immutable[blend] == config['build']['sourceSHA256'], 'preview map and Blend disagree'
assert config['source'].endswith('/campus-lowrise-upperdeck.blend')
before_config = copy.deepcopy(config)


def layout(index):
    a = gltf['accessors'][index]
    view = gltf['bufferViews'][a['bufferView']]
    assert view['buffer'] == 0 and 'sparse' not in a
    width = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3}[a['type']]
    fmt = '<' + {5126: 'f', 5123: 'H', 5125: 'I'}[a['componentType']] * width
    stride = struct.calcsize(fmt)
    assert view.get('byteStride', stride) == stride
    start = view.get('byteOffset', 0) + a.get('byteOffset', 0)
    return a, fmt, stride, start


@lru_cache(None)
def accessor(index):
    a, fmt, stride, start = layout(index)
    return list(struct.iter_unpack(fmt, binary[start:start + a['count'] * stride]))


primitives = [p for mesh in gltf['meshes'] for p in mesh['primitives']]
references = defaultdict(list)
view_references = defaultdict(list)
for index, a in enumerate(gltf['accessors']):
    view_references[a['bufferView']].append(index)
for primitive in primitives:
    for attribute in primitive['attributes'].values():
        references[attribute].append(primitive)

targets = []
object_z = defaultdict(lambda: [math.inf, -math.inf])
for primitive in primitives:
    ranges = primitive.get('extras', {}).get('sourceRanges', [])
    if not any(selected(r['object']) for r in ranges):
        continue
    assert set(primitive['attributes']) <= {'POSITION', 'NORMAL', 'TEXCOORD_0'}
    positions = accessor(primitive['attributes']['POSITION'])
    indices = [row[0] for row in accessor(primitive['indices'])]
    names = [None] * (len(indices) // 3)
    owners = defaultdict(set)
    for r in ranges:
        name = r['object']
        for triangle in range(r['firstTriangle'], r['firstTriangle'] + r['triangleCount']):
            assert names[triangle] is None, 'overlapping sourceRanges'
            names[triangle] = name
            for vertex in indices[triangle * 3:triangle * 3 + 3]:
                owners[vertex].add(name)
                if selected(name):
                    object_z[name][0] = min(object_z[name][0], positions[vertex][2])
                    object_z[name][1] = max(object_z[name][1], positions[vertex][2])
    assert all(names), 'sourceRanges must cover every triangle in an adapted primitive'
    assert all(len(references[primitive['attributes'][key]]) == 1 for key in ('POSITION', 'NORMAL')), 'attribute accessor shared across primitives'
    assert all(len(view_references[gltf['accessors'][primitive['attributes'][key]]['bufferView']]) == 1 for key in ('POSITION', 'NORMAL')), 'adapted buffer view shared with another accessor'
    targets.append((primitive, indices, names, owners))

assert LANDING in object_z and len(object_z) > 50
assert abs(object_z[LANDING][0] + 39.1) < 1e-4
assert abs(object_z[LANDING][1] + 37.9) < 1e-4


def transform(name, position, normal):
    if name.startswith(LADDER):
        return (*position[:2], position[2] + SHIFT), normal
    guard = next((g for g in GUARDS if name.startswith(g + '_')), None)
    if guard is None:
        return position, normal
    if '立柱' in name:
        # Re-space rigid posts by their centres; preserve their section and bevels.
        center = sum(object_z[name]) / 2
        far, old, new = GUARDS[guard]
        if abs(center - far) < 1e-4:
            return position, normal  # Fixed end posts share vertices with adjacent guards.
        delta = new - old if abs(center - old) < 1e-4 else affine_z(center, guard) - center
        return (*position[:2], position[2] + delta), normal
    far, old, new = GUARDS[guard]
    scale = (new - far) / (old - far)
    n = (normal[0], normal[1], normal[2] / scale)
    length = math.hypot(*n)
    assert length > .9
    return (*position[:2], affine_z(position[2], guard)), tuple(v / length for v in n)


changed_vertices = shared_vertices = unchanged_corners = 0
changed_triangles = 0
for primitive, indices, names, owners in targets:
    pa, na = (primitive['attributes'][key] for key in ('POSITION', 'NORMAL'))
    positions, normals = accessor(pa), accessor(na)
    next_positions, next_normals = list(positions), list(normals)
    for vertex, names_at_vertex in owners.items():
        wanted = [n for n in names_at_vertex if selected(n)]
        if not wanted:
            continue
        p, n = transform(wanted[0], positions[vertex], normals[vertex])
        # The export deduplicates coincident corners, including adjacent guard
        # end posts. Assert compatibility before touching any shared vertex.
        for owner in names_at_vertex:
            other_p, other_n = transform(owner, positions[vertex], normals[vertex])
            assert max(abs(a - b) for a, b in zip(p + n, other_p + other_n)) < 1e-7, f'incompatible shared vertex: {names_at_vertex}'
        shared_vertices += len(names_at_vertex) > 1
        next_positions[vertex], next_normals[vertex] = p, n
        changed_vertices += p != positions[vertex] or n != normals[vertex]
    for index, rows in ((pa, next_positions), (na, next_normals)):
        a, fmt, stride, start = layout(index)
        for vertex, row in enumerate(rows):
            struct.pack_into(fmt, binary, start + vertex * stride, *row)
        a['min'] = [min(row[axis] for row in rows) for axis in range(3)]
        a['max'] = [max(row[axis] for row in rows) for axis in range(3)]
    # Verify the exact packed float attributes of every non-target triangle.
    for triangle, name in enumerate(names):
        if selected(name):
            changed_triangles += 1
            continue
        for vertex in indices[triangle * 3:triangle * 3 + 3]:
            for index, original in ((pa, positions), (na, normals)):
                _, fmt, stride, start = layout(index)
                assert binary[start + vertex * stride:start + (vertex + 1) * stride] == struct.pack(fmt, *original[vertex]), f'changed unrelated source object {name}'
            unchanged_corners += 1

# Movement proxies follow the same opening endpoints as the visible guard rails.
changed_colliders = 0
for box in config['colliders']:
    name = box['id']
    if name.startswith(LADDER):
        box['minZ'] += SHIFT
        box['maxZ'] += SHIFT
    elif name in GUARDS:
        box['minZ'] = affine_z(box['minZ'], name)
        box['maxZ'] = affine_z(box['maxZ'], name)
    else:
        continue
    changed_colliders += 1
assert changed_colliders == 58


def inside_landing(triangle):
    return all(lo - 1e-4 <= triangle[vertex + axis] <= hi + 1e-4
               for vertex in range(0, 9, 3)
               for axis, (lo, hi) in enumerate(OLD_LANDING))


landing_sources = [row for row in floor_sources if row[0] == LANDING]
assert len(landing_sources) == 1
_, floor_start, floor_count, kind = landing_sources[0]
assert kind == 'landing' and floor_count == 46
floor_ids = set(range(floor_start, floor_start + floor_count))
for triangle in floor_ids:
    i = triangle * 9
    assert inside_landing(config['floorTriangles'][i:i + 9])
    for vertex in range(i + 2, i + 9, 3):
        config['floorTriangles'][vertex] += SHIFT
ceiling_ids = set()
for i in range(0, len(config['ceilingTriangles']), 9):
    if inside_landing(config['ceilingTriangles'][i:i + 9]):
        ceiling_ids.add(i // 9)
        for vertex in range(i + 2, i + 9, 3):
            config['ceilingTriangles'][vertex] += SHIFT
assert len(ceiling_ids) == 46

shelters = [s for s in config['shelters'] if s['id'] == LANDING]
assert len(shelters) == 1
for bound in ('min', 'max'):
    shelters[0][bound][2] += SHIFT
ladders = [ladder for ladder in config['ladders'] if ladder['id'] == '东直梯']
assert len(ladders) == 1 and ladders[0]['z'] == -38.5
ladders[0]['z'] += SHIFT
ladders[0]['exitZ'] += SHIFT

# All other map fields, source objects and support triangles stay unchanged.
for key in set(config) - {'build', 'colliders', 'floorTriangles', 'ceilingTriangles', 'shelters', 'ladders'}:
    assert config[key] == before_config[key]
for key, changed in (('floorTriangles', floor_ids), ('ceilingTriangles', ceiling_ids)):
    for i in range(0, len(config[key]), 9):
        if i // 9 not in changed:
            assert config[key][i:i + 9] == before_config[key][i:i + 9]
for key in ('colliders', 'shelters', 'ladders'):
    for old, new in zip(before_config[key], config[key]):
        name = old['id']
        if not (name.startswith(LADDER) or name in GUARDS or name == '东直梯'):
            assert new == old

encoded = json.dumps(gltf, ensure_ascii=False, separators=(',', ':')).encode()
encoded += b' ' * (-len(encoded) % 4)
data = (struct.pack('<4sII', b'glTF', 2, 28 + len(encoded) + len(binary))
        + struct.pack('<II', len(encoded), 0x4e4f534a) + encoded
        + struct.pack('<II', len(binary), 0x004e4942) + binary)
config['build']['bytes'] = len(data)
config['build']['runtimeAdaptation'] = {
    'id': 'r05-east-ladder-clearance-v1',
    'script': 'scripts/adapt-upperdeck.py',
    'reason': 'Keep the original V41 stair support and move the FPS east ladder shaft clear of it.',
    'upstreamGLBSHA256': immutable[UPSTREAM / 'campus.glb'],
    'upstreamMapSHA256': immutable[UPSTREAM / 'map.json'],
    'upstreamBlendSHA256': immutable[blend],
    'eastLadderDelta': [0, 0, SHIFT],
    'guardOpeningBefore': [-39.1, -37.9],
    'guardOpeningAfter': [-39.85, -38.65],
    'guardFarAnchors': {name: far for name, (far, _, _) in GUARDS.items()},
    'rigidGuardPosts': True,
    'inverseTransposeRailNormals': True,
    'sourceObjects': len(object_z),
    'sourceTriangles': changed_triangles,
    'changedVertices': changed_vertices,
    'compatibleSharedVertices': shared_vertices,
    'verifiedUnchangedTriangleCorners': unchanged_corners,
    'movementColliders': changed_colliders,
    'floorTriangles': floor_count,
    'ceilingTriangles': len(ceiling_ids),
    'modelSHA256': hashlib.sha256(data).hexdigest(),
}
assert all(sha(path) == digest for path, digest in immutable.items()), 'upstream assets changed during adaptation'
outputs = {
    'campus.glb': data,
    'map.json': json.dumps(config, ensure_ascii=False, separators=(',', ':')).encode(),
    'build-report.json': (json.dumps(config['build'], ensure_ascii=False, indent=2) + '\n').encode(),
}
if args.check:
    for name, expected in outputs.items():
        assert (OUT / name).read_bytes() == expected, f'non-deterministic or stale output: {name}'
else:
    OUT.mkdir(exist_ok=True)
    for name, output in outputs.items():
        (OUT / name).write_bytes(output)
print(json.dumps(config['build']['runtimeAdaptation'], ensure_ascii=False, indent=2))
