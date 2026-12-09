"""Diagram tile contracts. Geometry is a renderer concern except for legacy graph."""
KINDS = ('graph', 'cycle', 'loop', 'hierarchy', 'architecture', 'sequence', 'packet-header', 'segmented-range')
OBJECTS = ('service', 'database', 'load-balancer', 'cluster', 'replicas', 'queue', 'circuit-breaker')


class DiagramError(ValueError):
    pass


def variants(base, slug, tone, asset_id):
    """Return closed JSON Schema alternatives using the host's shared field types."""
    def obj(fields, optional=()):
        return {'type': 'object', 'properties': fields,
                'required': [k for k in fields if k not in optional], 'additionalProperties': False}

    def text(maximum, minimum=1):
        return {'type': 'string', 'minLength': minimum, 'maxLength': maximum}

    def integer(lo, hi):
        return {'type': 'integer', 'minimum': lo, 'maximum': hi}

    def array(item, lo, hi):
        return {'type': 'array', 'items': item, 'minItems': lo, 'maxItems': hi}

    def tile(kind, **fields):
        return obj({**base, 'type': {'const': kind}, **fields}, ('icon',))

    node = {'id': slug, 'lines': array(text(24), 1, 3), 'tone': tone, 'icon': asset_id}
    plain = obj(node, ('icon',))
    legacy = obj({**node, 'lines': array(text(30), 1, 3), 'x': integer(0, 590), 'y': integer(0, 210),
                  'w': integer(55, 300), 'h': integer(28, 110)}, ('icon',))
    edge = obj({'from': slug, 'to': slug})
    shape = obj({'kind': {'type': 'string', 'enum': list(OBJECTS)}, 'count': integer(1, 6),
                 'state': {'type': 'string', 'enum': ['open', 'closed']}}, ('count', 'state'))
    arch = obj({**node, 'layer': integer(0, 4), 'object': shape}, ('icon', 'object'))
    caption = text(300, 0)
    def enum(*values):
        return {'type': 'string', 'enum': list(values)}

    participant = obj({'id': slug, 'label': text(48), 'tone': tone,
                       'icon': asset_id, 'detail': text(120)}, ('icon', 'detail'))
    message = obj({'id': slug, 'kind': enum('message', 'action'), 'from': slug,
                   'to': slug, 'label': text(100), 'tone': tone,
                   'detail': text(360), 'channel': enum('front-channel', 'direct'),
                   'outcome': enum('delivered', 'lost')},
                  ('to', 'detail', 'channel', 'outcome'))
    status = obj({'label': text(100), 'tone': tone, 'detail': text(360)}, ('detail',))
    sequence = obj({**base, 'type': {'const': 'sequence'},
                    'participants': array(participant, 2, 6),
                    'messages': array(message, 1, 24), 'caption': caption,
                    'numbering': enum('steps', 'none'), 'status': status},
                   ('icon', 'numbering', 'status'))
    field = obj({'id': slug, 'bits': integer(1, 64), 'label': text(80), 'tone': tone,
                 'short_label': text(16), 'detail': text(240)}, ('short_label', 'detail'))
    tail = obj({'id': slug, 'label': text(80), 'tone': tone, 'min_bytes': integer(0, 4096),
                'max_bytes': integer(1, 4096), 'step_bytes': integer(1, 4096),
                'detail': text(240)}, ('detail',))
    packet = obj({**base, 'type': {'const': 'packet-header'}, 'row_bits': integer(8, 64),
                  'rows': array(array(field, 1, 16), 1, 16), 'caption': caption,
                  'tail': tail}, ('icon', 'tail'))
    endpoint = integer(-10**12, 10**12)
    domain = obj({'start': endpoint, 'end': endpoint})
    segment = obj({'id': slug, 'start': endpoint, 'end': endpoint,
                   'label': text(80), 'tone': tone, 'detail': text(240)}, ('detail',))
    segmented = obj({**base, 'type': {'const': 'segmented-range'},
                     'interval': enum('inclusive', 'half-open'), 'domain': domain,
                     'unit': text(32, 0), 'segments': array(segment, 1, 24),
                     'continuation': enum('none', 'before', 'after', 'both'),
                     'caption': caption}, ('icon', 'continuation'))
    return [
        tile('graph', nodes=array(legacy, 2, 14), edges=array(edge, 1, 24), caption=caption),
        tile('cycle', nodes=array(plain, 3, 8), center=text(24), caption=caption),
        tile('loop', nodes=array(plain, 4, 10), split=integer(2, 5), labels=array(text(24), 2, 2), caption=caption),
        tile('hierarchy', nodes=array(plain, 2, 14), edges=array(edge, 1, 13), caption=caption),
        tile('architecture', nodes=array(arch, 2, 14), edges=array(edge, 1, 24), caption=caption),
        sequence,
        packet,
        segmented,
    ]


def capabilities():
    return {'contract': 1, 'types': list(KINDS), 'automatic_layout': list(KINDS[1:]),
            'architecture_objects': list(OBJECTS),
            'rules': [
                'cycle: 3–8 ordered nodes; the last points to the first; center is a label.',
                'loop: 4–10 ordered nodes; split divides them into two groups of 2–5; labels name the lobes.',
                'hierarchy: parent-to-child edges form one rooted tree, at most five levels.',
                'architecture: contiguous layers starting at zero, at most four nodes per layer; edges are directed.',
                'Architecture objects: cluster, replicas and queue require count (1–6); circuit-breaker requires state (open/closed). Other objects take neither. Use object or icon, not both.',
                'Node-based automatic diagrams use 1–3 lines of at most 24 characters per node. Preserve IDs, order, links and object parameters in translations.',
                'sequence: 2–6 ordered participants, 1–24 ordered messages/actions, unique participant and event IDs; repeated endpoint pairs are allowed.',
                'Sequence messages require distinct known from/to participants; actions have only from, no to, channel or outcome. Optional outcome is delivered (default) or lost; lost stops before destination. Optional channel is front-channel (dashed) or direct (solid).',
                'Sequence numbering defaults to steps; none hides numbers. Optional terminal status is a label/tone/detail band. Translate labels/details/caption only; retain participant/message IDs, order, endpoints, icons, tones, kinds, channel, outcome and numbering.',
                'packet-header: row_bits is 8–64 and divisible by 8; 1–16 ordered rows, each containing 1–16 fields whose positive bit lengths sum exactly to row_bits. At most 99 field IDs including the optional tail; IDs are unique within the tile.',
                'Packet field labels (1–80), optional short labels (1–16) and details (1–240) must not be blank. Optional tail has min_bytes < max_bytes (0–4096), positive step_bytes and (max_bytes - min_bytes) divisible by step_bytes. Tail width is schematic, not a fixed bit length.',
                'Packet header localizations preserve row_bits, row and field order, IDs, bit lengths, tail byte bounds and step, tones and icon; translate title, labels, short labels, details and caption. Renderer derives fixed and total byte sizes and a zero-based bit ruler; narrow fields use numbered legend references.',
                'segmented-range: 1–24 ordered disjoint integer intervals within an explicit domain; endpoints are integers in [-1e12, 1e12]. Inclusive [start,end] permits equal endpoints; half-open [start,end) requires start < end. Gaps retain their proportional width and have no assigned status.',
                'Range segments have unique IDs, nonblank labels, tones and optional nonblank details. Unit may be empty. Optional continuation (none, before, after, both) marks omitted material outside the domain without consuming numeric width.',
                'Segmented range localizations preserve interval, domain, unit, segment IDs, order, endpoints, tones, icon and continuation; translate title, labels, details and caption. Width encodes interval length; a visible legend retains all endpoints and labels, including subpixel intervals.',
            ]}
