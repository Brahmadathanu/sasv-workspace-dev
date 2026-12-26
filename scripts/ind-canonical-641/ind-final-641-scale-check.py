#!/usr/bin/env python3
"""IND final correction (#641): asserts the production-scale timing thresholds and writes the comparison report.
Usage: ind-final-641-scale-check.py <dir with <population>.{baseline,post}.log> [report.md]
Thresholds (justified; the API roles 'authenticated' and 'anon' run under statement_timeout 8 s and 3 s on the live project, postgres/service paths under 120 s):
  * absolute bound per call, 'post' phase:  S1 (today's production size) 1.5 s;  S2 (350 items = 5x the stock items, 36 months: ~12.9k observed item-months, about 23 years of accumulation at the current ~560 rows a year, legacy tables x2) 3.0 s;  S3 (1,400 items = 20x, 24 months: ~34k item-months, about 60 years, legacy tables x3 = 2.9 M rows) 6.0 s.
    S1 leaves >= 5x headroom below the 8 s API limit (the live baseline of these paths is 0.9-1.2 s, measured read-only), S3 still leaves 2 s.  All times are of the FULL result (every column rendered).  The failed first correction exceeded 60 s at S1.
  * growth tripwire: each population against the previous one, time(S_n) <= max(time(prev), 20 ms) * (rows_n / rows_prev) ** 1.9 (measured exponents 1.1-1.6 from n log n sorts and cache effects; a quadratic plan is 2.0).
  * temp files: none at S1 (the production size writes none today); at most 2,000 blocks (~16 MB) at S2 and 10,000 (~80 MB) at S3: the unchanged legacy by-item view sorts 53k-144k rows under the live 5 MB work_mem (measured 4.4 MB / 23 MB).
  * no statement may hit the statement timeout (%.0f ms); every expected measurement must be present.
"""
import sys,re,glob,os
args=[a for a in sys.argv[1:] if not a.startswith('--')]; flags=[a for a in sys.argv[1:] if a.startswith('--')]
d=args[0]; rep=args[1] if len(args)>1 else os.path.join(d,'scale-report.md')
EXPECT_REJECT='--expect-perf-rejection' in flags      # the regression mode: the failed first correction must be rejected BECAUSE OF measured performance failures
ONLY=[f.split('=',1)[1] for f in flags if f.startswith('--scenarios=')]
M={}
pat=re.compile(r'SCALE\|(\w+)\|(\w+)\|(\w+)\|rows=(\d*)\|ms=([\d.]+)\|hit=(\d*)\|read=(\d*)\|temp_w=(\d*)\|loops=(\d*)\|timeout=(\w+)')
for f in sorted(glob.glob(os.path.join(d,'*.log'))):
    for m in pat.finditer(open(f,encoding='utf-8',errors='replace').read()):
        ph,scn,lb,r,ms,hit,rd,tw,lp,to=m.groups()
        new=dict(rows=int(r or 0),ms=float(ms),hit=int(hit or 0),temp=int(tw or 0),loops=int(lp or 0),to=(to=='true'))
        old=M.get((ph,scn,lb))
        # the post phase measures every call three times: the BEST (fastest) repetition is the one judged (a timeout counts only if every repetition timed out)
        if old is None or (old['to'] and not new['to']) or (not old['to'] and not new['to'] and new['ms']<old['ms']): M[(ph,scn,lb)]=new
SC=ONLY[0].split(',') if ONLY else ['S1_production','S2_growth_5x','S3_growth_20x']
LIM={'S1_production':1500.0,'S2_growth_5x':3000.0,'S3_growth_20x':6000.0}
TEMP={'S1_production':0,'S2_growth_5x':2000,'S3_growth_20x':10000}
CALLS=['evidence_view','ind_history_months_v1','v_item_consumption_ind_monthly','v_item_consumption_monthly_by_item','v_stock_current_by_item','ind_requirement_core_v1',
       'ind_priority_v1','exception_diagnostics_v1','proc_pec_s5_review_plan','ind_fy_close_readiness_v1']
fails=[]
for s in SC:
    for c in CALLS:
        k=('post',s,c)
        if k not in M: fails.append(('missing','missing measurement %s'%(k,))); continue
        v=M[k]
        if v['to']: fails.append(('timeout','%s %s hit the statement timeout (%.0f ms)'%(s,c,v['ms']))); continue
        if v['ms']>LIM[s]: fails.append(('bound','%s %s %.0f ms exceeds the %.0f ms bound'%(s,c,v['ms'],LIM[s])))
        if v['temp']>TEMP[s]: fails.append(('temp','%s %s wrote %d temp blocks (bound %d)'%(s,c,v['temp'],TEMP[s])))
rows={s:M.get(('post',s,'evidence_view'),{}).get('rows') for s in SC}   # evidence item-months of the population
# growth: a coarse tripwire, each population against the PREVIOUS one (S2 with S1, S3 with S2): time(S_n) <= max(time(prev), 20 ms) * (rows_n / rows_prev) ** 1.9.  The measured exponent is 1.1-1.6
# (n log n sorts, cache effects, a few MB of temp at S3; the plan and the buffer hits per row are identical at every size) and a quadratic plan has exponent 2.0 - the exponent is bounded below that of
# a quadratic.  The primary defence is the absolute bound (the failed first correction exceeded it 40-fold at the production size); this check catches a quadratic that is still small at S1.
EXP=1.9
for k in range(1,len(SC)):
    s,r=SC[k],SC[k-1]
    for c in CALLS:
        a=M.get(('post',r,c)); b=M.get(('post',s,c))
        if not a or not b or a['to'] or b['to'] or not rows[r] or not rows[s]: continue
        bound=max(a['ms'],20.0)*(rows[s]/rows[r])**EXP
        if b['ms']>bound: fails.append(('growth','%s %s grows super-linearly against %s: %.0f ms > %.0f ms (rows x%.1f, exponent bound %.1f)'%(s,c,r,b['ms'],bound,rows[s]/rows[r],EXP)))
out=['| call | population | result rows | baseline ms | corrected ms | loops | shared hits | temp blocks written |','|---|---|---:|---:|---:|---:|---:|---:|']
for c in CALLS:
    for s in SC:
        b=M.get(('baseline',s,c)); p=M.get(('post',s,c))
        bs='n/a' if not b else ('>%.0f (timeout)'%b['ms'] if b['to'] else '%.1f'%b['ms'])
        ps='missing' if not p else ('>%.0f (timeout)'%p['ms'] if p['to'] else '%.1f'%p['ms'])
        out.append('| %s | %s | %s | %s | %s | %s | %s | %s |'%(c,s,'' if not p else p['rows'],bs,ps,'' if not p else p['loops'],'' if not p else p['hit'],'' if not p else p['temp']))
open(rep,'w',encoding='utf-8').write('\n'.join(out)+'\n')
print('\n'.join(out))
# the logs: no SQL error is tolerated (a measurement that raised instead of timing out would otherwise look like a missing or a slow call); the one exception is the deliberate abort of the
# deployment probe ('ROLLBACK_NOW'), which the regression mode REQUIRES
logs=''.join(open(f,encoding='utf-8',errors='replace').read() for f in sorted(glob.glob(os.path.join(d,'*.log'))))
errs=[l for l in logs.splitlines() if re.search(r'\bERROR:',l)]
probe_abort=[l for l in errs if 'ROLLBACK_NOW' in l]
other_err=[l for l in errs if 'ROLLBACK_NOW' not in l and 'SCALE_ONLY_DONE' not in l]
probe_lines=re.findall(r'PROBE\|(\w+)\|(\w+)\|ms=([\d.]*)\|rows=(\d*)\|limit=(\d*)\|([^\n]*)',logs)
for e in other_err: fails.append(('error','SQL error in the acceptance log: '+e.strip()[:200]))
legacy=re.findall(r'SCALE_LEGACY\|(\w+)\|rm_snap=(\d+)\|plm_snap=(\d+)\|rms=(\d+)\|issues=(\d+)\|movement=(\d+)\|aliases=(\d+)',logs)
with open(rep,'a',encoding='utf-8') as fh:
    fh.write('\n| population | RM snapshots | PM snapshots | RMS snapshots | RM/PM issues | movement lines | alias rows |\n|---|---:|---:|---:|---:|---:|---:|\n')
    for l in dict((x[0],x) for x in legacy).values(): fh.write('| %s | %s |\n'%(l[0],' | '.join('{:,}'.format(int(x)) for x in l[1:])))
    if probe_lines:
        fh.write('\n| deployment probe | mode | call | ms | rows | limit ms | verdict |\n|---|---|---|---:|---:|---:|---|\n')
        for m,l,ms,r,lim,v in probe_lines: fh.write('| probe | %s | %s | %s | %s | %s | %s |\n'%(m,l,ms,r,lim,v))
if EXPECT_REJECT:
    kinds=sorted(set(k for k,_ in fails)); tos=[t for k,t in fails if k=='timeout']
    must=['ind_history_months_v1','v_item_consumption_ind_monthly','ind_requirement_core_v1','proc_pec_s5_review_plan']
    bad=[]
    if any(k in ('missing','error') for k,_ in fails): bad.append('rejected for a non-performance reason (missing measurement or SQL error): '+'; '.join(t for k,t in fails if k in ('missing','error'))[:400])
    for c in must:
        if not any(c in t for t in tos): bad.append('expected a measured timeout of '+c)
    if not any(m=='post' and 'ROLLBACK_NOW' in v for m,l,ms,r,lim,v in probe_lines) or not probe_abort: bad.append('the deployment probe did not abort the run with ROLLBACK_NOW')
    if bad:
        print('REJECTION_NOT_FOR_PERFORMANCE'); [print('  -',b) for b in bad]; sys.exit(1)
    print('rejection by measured performance: %d timeouts (%s), %d bound violations, probe aborted: %s'%(len(tos),', '.join(sorted(set(re.sub(r'.*? (\S+) hit the.*',r'\1',t) for t in tos))),sum(1 for k,_ in fails if k=='bound'),probe_abort[0].strip()[:160]))
    print('IND_FINAL_641_SCALE_REJECTS_FAILED_HEAD_BY_PERFORMANCE'); sys.exit(0)
if not EXPECT_REJECT and probe_abort: fails.append(('error','the deployment probe aborted'))
if not EXPECT_REJECT and 'S1_production' in SC and not re.search(r'PROBE_ALL_OK post',logs): fails.append(('missing','the deployment probe did not complete in post mode'))
if fails:
    print('SCALE_ACCEPTANCE_FAIL'); [print('  -',t) for k,t in fails]; sys.exit(1)
print('IND_FINAL_641_SCALE_PASS')
