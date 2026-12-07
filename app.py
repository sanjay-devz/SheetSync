from __future__ import annotations

from datetime import date, datetime
from pathlib import Path

import xlrd
from flask import Flask, jsonify, render_template, send_from_directory

ROOT = Path(__file__).resolve().parent
WORKBOOK = Path(__import__('os').environ.get('SHEETSYNC_WORKBOOK', ROOT / 'data' / 'enrollment.xls'))
app = Flask(__name__)


def read_rows():
    if not WORKBOOK.is_file():
        raise FileNotFoundError(f"Workbook not found: {WORKBOOK}. Set SHEETSYNC_WORKBOOK to its path.")
    book = xlrd.open_workbook(str(WORKBOOK), on_demand=True)
    sheet = book.sheet_by_index(0)
    headers = [str(sheet.cell_value(0, col)).strip() for col in range(sheet.ncols)]
    # Optional location details may be added as columns in the source workbook.
    for optional in ('Room Number', 'Floor'):
        if optional not in headers:
            headers.append(optional)
    records = []
    for row in range(1, sheet.nrows):
        item = {}
        for col, header in enumerate(headers):
            value = sheet.cell_value(row, col) if col < sheet.ncols else ''
            if isinstance(value, float) and value.is_integer():
                value = int(value)
            item[header] = str(value).strip() if value != '' else ''
        if any(item.values()):
            records.append(item)
    return records


@app.get('/')
@app.get('/overview')
@app.get('/roster')
@app.get('/camp')
def index():
    return render_template('index.html')


@app.get('/manifest.webmanifest')
def manifest():
    return send_from_directory(ROOT, 'manifest.webmanifest')


@app.get('/sw.js')
def service_worker():
    response = send_from_directory(ROOT, 'sw.js')
    response.headers['Cache-Control'] = 'no-cache, no-store, must-revalidate'
    return response


@app.get('/api/enrollment')
def enrollment():
    try:
        rows = read_rows()
    except (OSError, xlrd.XLRDError) as exc:
        return jsonify({'error': str(exc)}), 500
    return jsonify({'records': rows, 'source': WORKBOOK.name, 'updated': date.fromtimestamp(WORKBOOK.stat().st_mtime).isoformat()})


if __name__ == '__main__':
    app.run(host='127.0.0.1', port=int(__import__('os').environ.get('PORT', 5000)), debug=False)
