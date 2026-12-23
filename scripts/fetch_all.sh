#!/usr/bin/env bash
# Pull every season into data/raw/
cd "$(dirname "$0")/.."
for y in $(seq 2019 2025); do echo "== $y"; .venv/bin/python scripts/fetch_season.py "$y" || echo "FAILED $y"; done
