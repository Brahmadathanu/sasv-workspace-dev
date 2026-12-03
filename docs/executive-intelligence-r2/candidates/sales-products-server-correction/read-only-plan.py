#!/usr/bin/env python3
"""Print a bounded EXPLAIN of the corrected SELECT with fixed, validated inputs.

Uses the candidate's query body and production month-state source. This probe
measures the SQL plan and JSON construction on the target hardware. The private
function, authorization, argument validation and public RPC stay out of the probe.
"""
import argparse
import calendar
from datetime import date, timedelta
import json
from pathlib import Path
import re

HERE = Path(__file__).resolve().parent


def year_ago(day):
    year = day.year - 1
    return day.replace(year=year, day=min(day.day, calendar.monthrange(year, day.month)[1]))


def period_bounds(anchor, period):
    month_start = anchor.replace(day=1)
    if period == 'mtd':
        prior_end = month_start - timedelta(days=1)
        prior_start = prior_end.replace(day=1)
        return month_start, prior_start, min(prior_start + (anchor - month_start), prior_end)
    if period == 'ytd':
        start = date(anchor.year - (anchor.month < 4), 4, 1)
    else:
        offset = anchor.year * 12 + anchor.month - 1 - 11
        start = date(offset // 12, offset % 12 + 1, 1)
    return start, start - timedelta(days=(anchor - start).days + 1), start - timedelta(days=1)


def read_query():
    baseline = (HERE.parent / 'sales-month-state/01_stage.sql').read_text()
    start = baseline.index(' WITH requested_periods AS MATERIALIZED')
    end = baseline.index(' INTO result FROM totals;', start)
    query = baseline[start:end].strip() + ' FROM totals'
    status_labels = re.search(r'status_labels constant text\[\] := (ARRAY\[.*?\]);', baseline, re.S)[1]
    migration = (HERE / 'migration.sql').read_text()
    for old, new in re.findall(r'\$before\$(.*?)\$before\$,\$after\$(.*?)\$after\$', migration, re.S):
        query = query.replace(old, new)
    if 'LEFT JOIN blocked ex' not in query or 'FROM exact_entries WHERE territory_filter AND selected' not in query:
        raise ValueError('Candidate query patches did not apply')
    return query, status_labels


def bind(args):
    query, status_labels = read_query()
    start, prior_start, prior_end = period_bounds(args.anchor, args.period)
    date_sql = lambda day: "DATE '" + day.isoformat() + "'"
    query = query.replace(',a AS ends', ',' + date_sql(args.anchor) + ' AS ends')
    query = query.replace("'anchor',a,", "'anchor'," + date_sql(args.anchor) + ',')
    filters = {key: value for key, value in vars(args).items()
               if key in ('selling_godown', 'region', 'product') and value is not None}
    query = re.sub(r'f\."group"|f\.\w+', lambda match: (
        str(filters.get(match[0][2:], 'false' if match[0] == 'f.active_only' else 'NULL::bigint'))
    ), query)
    values = {
        'start_date': date_sql(start), 'preceding_start': date_sql(prior_start),
        'preceding_end': date_sql(prior_end), 'year_start': date_sql(year_ago(start)),
        'year_end': date_sql(year_ago(args.anchor)), 'p_period': repr(args.period),
        'scoped': str(any(key in filters for key in ('selling_godown', 'product'))).lower(),
        'territory_filter': str('region' in filters).lower(), 'p_group': repr(args.group),
        'p_filters': "'" + json.dumps(filters) + "'::jsonb",
        'p_sort': "'value_desc'", 'p_search': 'NULL::text', 'p_include_dimensions': 'false',
        'p_export': 'true', 'p_offset': '0', 'p_limit': '200',
        'status_labels': '(' + status_labels + '::text[])',
    }
    tokens = r"'(?:[^']|'')*'|(?<![.\w])(?:" + '|'.join(values) + r')\b'
    return re.sub(tokens, lambda match: values.get(match[0], match[0]), query)


def positive_id(value):
    parsed = int(value)
    if not 1 <= parsed <= 999_999_999_999_999_999:
        raise argparse.ArgumentTypeError('expected a positive ID of at most 18 digits')
    return parsed


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('period', choices=('mtd', 'ytd', 'rolling_12'))
    parser.add_argument('--anchor', type=date.fromisoformat, default=date(2026, 12, 2))
    parser.add_argument('--group', choices=('product', 'sku', 'all', 'region'), default='product')
    parser.add_argument('--selling-godown', type=positive_id)
    parser.add_argument('--product', type=positive_id)
    parser.add_argument('--region', type=positive_id, help='assigned region')
    args = parser.parse_args()
    if args.anchor < date(1903, 1, 1) or args.anchor >= date(9999, 1, 1):
        parser.error('anchor outside the supported probe range')
    if args.group == 'region' and not args.region:
        parser.error('region grouping requires an assigned-region filter for this reader')
    ceiling = '2s' if args.period == 'mtd' else '5s'
    print(f"BEGIN READ ONLY;\nSET LOCAL statement_timeout='{ceiling}';")
    print("SET LOCAL lock_timeout='1s';\nSET LOCAL work_mem='16MB';\nSET LOCAL jit=off;")
    print('EXPLAIN (ANALYZE, BUFFERS, TIMING OFF)')
    print(bind(args) + ';\nROLLBACK;')


if __name__ == '__main__':
    main()
