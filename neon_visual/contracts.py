"""Publish the machine-readable authoring surface from runtime providers."""
import argparse
import json
from pathlib import Path
from . import version_info
from .schema import SCHEMA
from .visual_composition import capabilities
from .visual_assets.local import load_records

ROOT = Path(__file__).resolve().parents[1]


def exports():
    info = version_info()
    caps = capabilities()
    # Transport discovery belongs to the consumer, not the visual engine.
    caps.pop('discovery', None)
    return {
        'visual.schema.json': SCHEMA,
        'compatibility.json': {
            **info,
            'extraction': json.loads((ROOT / 'EXTRACTION.json').read_text())['source_version'],
            'consumer_integration': 'pending',
            'note': 'Standalone release; consumer integration must be verified separately.'
        },
        'capabilities.json': {**caps, 'visual_version': info['visual_version'],
                              'visual_api': info['visual_api'],
                              'schema_version': info['visual_schema_version']},
        'asset-index.json': [
            {k: v for k, v in item.items() if k != 'body'}
            for item in sorted(load_records(), key=lambda v: v['id'])
        ],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    output = ROOT / 'contracts'
    if not args.check:
        output.mkdir(exist_ok=True)
    for name, value in exports().items():
        path = output / name
        data = json.dumps(value, ensure_ascii=False, sort_keys=True, indent=2, allow_nan=False) + '\n'
        if args.check:
            if not path.is_file() or path.read_text(encoding='utf-8') != data:
                raise SystemExit(f'Out of date: {path.relative_to(ROOT)}')
        else:
            path.write_text(data, encoding='utf-8')


if __name__ == '__main__':
    main()
