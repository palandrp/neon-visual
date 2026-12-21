PYTHON ?= python3
export PYTHON
.PHONY: test contracts preview browser-test
contracts:
	$(PYTHON) -m neon_visual.visual_assets.build
	$(PYTHON) -m neon_visual.contracts

test:
	$(PYTHON) -m neon_visual.visual_assets.build --check
	$(PYTHON) -m neon_visual.contracts --check
	$(PYTHON) -m unittest discover -s tests -v
	node tests/test_diagrams.js
	node tests/test_sequence.js
	node tests/test_packet.js
	node tests/test_range.js
	node tests/test_charts.js
	node tests/test_chart_annotations.js
	node tests/test_tile_dispatch.js
	node tests/test_tile_layout.js
	node tests/test_sheet_layout.js
	node tests/test_semantic_layout.js
	node tests/test_joint_layout.js
	node tests/test_formation_layout.js
	node tests/test_adaptive_formation.js
	node tests/test_camera.js
	node tests/test_spatial_candidates.js

browser-test:
	$(PYTHON) tests/browser_smoke.py
	$(PYTHON) tests/browser_sequence.py
	$(PYTHON) tests/browser_packet.py
	$(PYTHON) tests/browser_range.py
	$(PYTHON) tests/browser_chart_annotations.py
	$(PYTHON) tests/browser_preview.py
	$(PYTHON) tests/browser_tile_layout.py
	$(PYTHON) tests/browser_sheet_layout.py
	$(PYTHON) tests/browser_semantic_layout.py
	$(PYTHON) tests/browser_joint_layout.py
	$(PYTHON) tests/browser_spatial_canvas.py

preview:
	$(PYTHON) scripts/preview.py
