"""Public diagram contract and semantic validation for structurally valid tiles."""
from .contract import KINDS, DiagramError, variants, capabilities


def validate(tile):
    kind = tile['type']
    if kind not in KINDS:
        return

    def fail(reason):
        raise DiagramError(f"{tile['id']}: {reason}")

    if kind == 'segmented-range':
        _validate_segmented_range(tile, fail)
        return

    if kind == 'packet-header':
        _validate_packet(tile, fail)
        return

    if kind == 'sequence':
        _validate_sequence(tile, fail)
        return

    nodes = {n['id']: n for n in tile['nodes']}
    if len(nodes) != len(tile['nodes']):
        fail('duplicate graph node')
    if kind == 'loop' and not 2 <= len(nodes) - tile['split'] <= 5:
        fail('loop requires 2–5 nodes in each lobe')
    seen = set()
    for e in tile.get('edges', []):
        pair = (e['from'], e['to'])
        if pair[0] not in nodes or pair[1] not in nodes or pair[0] == pair[1] or pair in seen:
            fail('invalid or duplicate edge')
        seen.add(pair)
    if kind == 'graph':
        for i, n in enumerate(tile['nodes']):
            if n['x']+n['w']>600 or n['y']+n['h']>220:
                fail('node outside graph bounds')
            if len(n['lines'])*13+8>n['h'] or any(len(line)*6.8+(32 if 'icon' in n else 10)>n['w'] for line in n['lines']):
                fail('node label may not fit')
            for other in tile['nodes'][:i]:
                if n['x']<other['x']+other['w'] and other['x']<n['x']+n['w'] and n['y']<other['y']+other['h'] and other['y']<n['y']+n['h']:
                    fail('overlapping nodes')
    elif kind == 'hierarchy':
        children = {n: [] for n in nodes}
        parents = set()
        for parent, child in seen:
            if child in parents:
                fail('hierarchy node has multiple parents')
            parents.add(child)
            children[parent].append(child)
        roots = nodes.keys() - parents
        if len(roots) != 1:
            fail('hierarchy requires one root')
        visited = set()

        def walk(node, depth):
            if node in visited or depth > 5:
                fail('hierarchy cycle or more than five levels')
            visited.add(node)
            for child in children[node]:
                walk(child, depth + 1)

        walk(next(iter(roots)), 1)
        if visited != nodes.keys():
            fail('hierarchy must be connected')
    elif kind == 'architecture':
        layers = [n['layer'] for n in nodes.values()]
        if set(layers) != set(range(max(layers)+1)) or any(layers.count(i)>4 for i in set(layers)):
            fail('architecture layers must be contiguous with at most four nodes each')
        for n in nodes.values():
            if 'object' not in n:
                continue
            shape = n['object']
            if 'icon' in n:
                fail('architecture node uses either object or icon')
            if ('count' in shape) != (shape['kind'] in ('cluster', 'replicas', 'queue')) or ('state' in shape) != (shape['kind'] == 'circuit-breaker'):
                fail('invalid architecture object parameters')


def _validate_sequence(tile, fail):
    participants = {p['id'] for p in tile['participants']}
    if len(participants) != len(tile['participants']):
        fail('duplicate sequence participant id')
    events = set()
    for event in tile['messages']:
        if event['id'] in events:
            fail('duplicate sequence event id')
        events.add(event['id'])
        if event['from'] not in participants:
            fail('unknown sequence sender or actor')
        if event['kind'] == 'message':
            if event.get('to') not in participants or event['to'] == event['from']:
                fail('message requires a distinct known recipient')
        elif any(field in event for field in ('to', 'channel', 'outcome')):
            fail('local action must omit to, channel and outcome')
    for item in (*tile['participants'], *tile['messages'], *([tile['status']] if 'status' in tile else [])):
        if not item['label'].strip():
            fail('sequence labels must not be blank')
        if 'detail' in item and not item['detail'].strip():
            fail('sequence details must not be blank when supplied')


def _validate_packet(tile, fail):
    row_bits = tile['row_bits']
    if row_bits % 8:
        fail('packet row_bits must be a multiple of 8')
    fields = []
    for index, row in enumerate(tile['rows'], 1):
        if sum(field['bits'] for field in row) != row_bits:
            fail(f'packet row {index} bit lengths must sum to row_bits')
        fields.extend(row)
    tail = tile.get('tail')
    if tail is not None:
        minimum, maximum, step = tail['min_bytes'], tail['max_bytes'], tail['step_bytes']
        if minimum >= maximum or (maximum - minimum) % step:
            fail('invalid packet tail byte range or step')
        fields.append(tail)
    if len(fields) > 99:
        fail('packet header permits at most 99 fields including tail')
    if len({field['id'] for field in fields}) != len(fields):
        fail('duplicate packet field id')
    for field in fields:
        for key in ('label', 'short_label', 'detail'):
            if key in field and not field[key].strip():
                fail(f'packet {key} must not be blank')


def _validate_segmented_range(tile, fail):
    # Normalize both interval conventions to exclusive upper bounds.
    extra = int(tile['interval'] == 'inclusive')
    start, stop = tile['domain']['start'], tile['domain']['end'] + extra
    if start >= stop:
        fail('range domain must have positive length')
    previous = start
    seen = set()
    for segment in tile['segments']:
        left, right = segment['start'], segment['end'] + extra
        if segment['id'] in seen:
            fail('duplicate range segment id')
        seen.add(segment['id'])
        if left >= right:
            fail('range segment must have positive length')
        if left < start or right > stop:
            fail('range segment outside domain')
        if left < previous:
            fail('range segments must be ordered and non-overlapping')
        previous = right
        for key in ('label', 'detail'):
            if key in segment and not segment[key].strip():
                fail(f'range {key} must not be blank')
