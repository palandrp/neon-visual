# NEON // Visual

Declarative visual tile contracts, validation, local asset registry and browser rendering.

[API reference](docs/api.md) · [Authoring](docs/authoring.md) · [Architecture](docs/architecture.md)

## Development

Python 3.13 and Node.js 22+. Browser tests require Playwright and Chromium.

```sh
make contracts
make test
make browser-test
make preview
```

Open `http://127.0.0.1:8097/playground.html` to inspect bundled fixtures.
