"""Closed data contracts for quantitative tiles. No presentation coordinates."""
KINDS = ('chart', 'metric', 'gauge', 'formula')
CHART_TYPES = ('bar', 'line', 'donut', 'histogram', 'heatmap')
LIMIT = 10**12
MIN_MAGNITUDE = 1e-9


class ChartError(ValueError):
    pass


def variants(base, tone):
    def obj(fields, optional=()):
        return {'type':'object', 'properties':fields,
                'required':[k for k in fields if k not in optional], 'additionalProperties':False}

    def text(maximum, minimum=1):
        return {'type':'string','minLength':minimum,'maxLength':maximum}

    def arr(item, lo, hi):
        return {'type':'array','items':item,'minItems':lo,'maxItems':hi}

    def enum(*values):
        return {'type':'string','enum':list(values)}

    number = {'type':'number','minimum':-LIMIT,'maximum':LIMIT}
    provenance = {'data_kind':enum('illustrative','observed','derived'), 'source':text(300,0)}
    common = {'unit':text(32,0), 'caption':text(300,0), **provenance}
    series = obj({'label':text(64), 'tone':tone, 'values':arr(number,1,24)})
    threshold = obj({'label':text(64),'value':number,'tone':tone})

    category_index = {'type':'integer','minimum':0,'maximum':23}
    annotation = {'id':base['id'], 'label':text(64), 'tone':tone, 'detail':text(240)}
    region = obj({**annotation, 'start_index':category_index, 'end_index':category_index}, ('detail',))
    event = obj({**annotation, 'index':category_index,
                 'series_index':{'type':'integer','minimum':0,'maximum':3}}, ('detail','series_index'))

    def tile(kind, fields, optional=()):
        return obj({**base,'type':{'const':kind},**fields}, ('icon',*optional))

    return [
        tile('chart', {**common, 'chart_type':enum(*CHART_TYPES), 'labels':arr(text(64),1,24),
                       'series':arr(series,1,6), 'bin_edges':arr(number,2,17),
                       'thresholds':arr(threshold,0,3), 'x_axis':text(64), 'y_axis':text(64),
                       'regions':arr(region,1,6), 'events':arr(event,1,6)},
             ('labels','bin_edges','thresholds','x_axis','y_axis','regions','events')),
        tile('metric', {**common,'value':number,'label':text(80)}),
        tile('gauge', {**common,'value':number,'min':number,'max':number,'label':text(80)}),
        tile('formula', {'expression':text(240),'variables':arr(obj({'symbol':text(24),'meaning':text(160)}),0,8),
                         'caption':text(300,0)}),
    ]


def capabilities():
    return {'contract':1,'types':list(KINDS),'chart_types':list(CHART_TYPES),
            'rules':[
                'All quantitative tiles declare unit, data_kind (illustrative, observed, derived), source and caption. Observed and derived data require a nonempty source or derivation. Never represent invented values as observations.',
                'bar: 1–12 unique labels, 1–4 series; grouped bars use zero baseline.',
                'line: 2–24 unique ordered labels, 1–4 series; equally spaced categories, not a continuous time axis.',
                'donut: 2–7 unique labels, one series of nonnegative values with positive total.',
                'histogram: one series of nonnegative integer counts (at most 16); bin_edges strictly increase and contain one more number than counts; no labels; bar area encodes counts using count/bin width.',
                'heatmap: 1–12 unique labels, 1–6 series as rows; a shared linear color scale and numeric cell labels.',
                'Every series has a unique label and exactly one value per category/bin. Optional thresholds apply only to bar and line; at most three.',
                'Line charts may declare nonblank x_axis and y_axis captions (1–64 characters), 1–6 regions and 1–6 events. These fields are not supported by other chart types.',
                'Regions use zero-based start_index and end_index at category positions, with start_index < end_index; ordered, non-overlapping spans may share endpoints. Events use a category index and optional series_index to anchor to an existing sample. All indices must exist. Annotations do not change the data domain.',
                'Region and event IDs are unique across both arrays; labels and supplied details are nonblank. The renderer shades regions behind the plot and shows event markers and a visible annotation legend. Translate labels, details and axis captions; preserve annotation IDs, order, indices and tones.',
                'gauge: min < max and min <= value <= max. metric: single value and label. formula: plain-text expression and variable definitions; no evaluation or markup.',
                'Finite values between -1e12 and 1e12; nonzero absolute values at least 1e-9. Preserve numeric values, units, provenance and chart type during translation; translate labels and captions.'
            ]}
