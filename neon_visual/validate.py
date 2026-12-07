"""Validate a JSON tile array or the visual portion of a consumer document."""
import argparse
import json
from pathlib import Path
from .schema import validate_tiles


def unique(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError('Duplicate JSON key')
        result[key] = value
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('files', nargs='+', type=Path)
    args = parser.parse_args()
    for path in args.files:
        if path.stat().st_size > 1024 * 1024:
            raise SystemExit(f'{path}: input exceeds 1 MiB')
        try:
            value = json.loads(path.read_text(encoding='utf-8'), object_pairs_hook=unique,
                               parse_constant=lambda value: (_ for _ in ()).throw(ValueError('Non-finite number')))
            validate_tiles(value['tiles'] if isinstance(value, dict) else value)
        except (ValueError, KeyError, TypeError, RecursionError) as exc:
            raise SystemExit(f'{path}: {exc}') from exc
        print(f'{path}: visual validation PASS (not consumer envelope validation)')


if __name__ == '__main__':
    main()
