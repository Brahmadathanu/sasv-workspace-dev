#!/usr/bin/env python3
"""IND final correction (#641): asserts the production-scale timing thresholds and writes the comparison report.
Usage: ind-final-641-scale-check.py <dir with <population>.{baseline,post}.log> [report.md]
Thresholds (justified; the API roles 'authenticated' and 'anon' run under statement_timeout 8 s and 3 s on the live project, postgres/service paths under 120 s):
  * absolute bound per call, 'post' phase:  S1 (today's production size) 1.5 s;  S2 (5x: ~12.9k observed rows, 350 items, 36 months) 3.0 s;  S3 (20x: ~84k rows, 1,400 items, 60 months) 6.0 s.
    S1 leaves >= 5x headroom below the 8 s API limit (the live baseline of these paths is 0.9-1.2 s, measured read-only), S3 still leaves 2 s.  The failed first correction exceeded 60 s at S1.
  * growth bound: time(S_n) <= 1.5 * (rows_n / rows_S1) * max(time(S1), 20 ms) - linear growth with 50 % slack; a quadratic plan fails it by orders of magnitude.
  * temp files: none at S1 and S2; at most 10,000 blocks (~80 MB) written at S3 (5 MB work_mem sorts of the 84k-row evidence; ~20-25 MB measured).
  * no statement may hit the statement timeout (%.0f ms); every expected measurement must be present.
"""
import sys,re,glob,os
d=sys.argv[1]; rep=sys.argv[2] if len(sys.argv)>2 else os.path.join(d,'scale-report.md')
M={}
pat=re.compile(r'SCALE\|(\w+)\|(\w+)\|(\w+)\|rows=(\d*)\|ms=([\d.]+)\|hit=(\d*)\|read=(\d*)\|temp_w=(\d*)\|loops=(\d*)\|timeout=(\w+)')
for f in sorted(glob.glob(os.path.join(d,'*.log'))):
    for m in pat.finditer(open(f,encoding='utf-8',errors='replace').read()):
        ph,scn,lb,r,ms,hit,rd,tw,lp,to=m.groups()
        M[(ph,scn,lb)]=dict(rows=int(r or 0),ms=float(ms),hit=int(hit or 0),temp=int(tw or 0),loops=int(lp or 0),to=(to=='true'))
SC=['S1_production','S2_growth_5x','S3_growth_20x']
LIM={'S1_production':1500.0,'S2_growth_5x':3000.0,'S3_growth_20x':6000.0}
TEMP={'S1_production':0,'S2_growth_5x':0,'S3_growth_20x':10000}
CALLS=['evidence_view','ind_history_months_v1','v_item_consumption_ind_monthly','v_item_consumption_monthly_by_item','v_stock_current_by_item','ind_requirement_core_v1',
       'ind_priority_v1','exception_diagnostics_v1','proc_pec_s5_review_plan','ind_fy_close_readiness_v1']
fails=[]
for s in SC:
    for c in CALLS:
        k=('post',s,c)
        if k not in M: fails.append('missing measurement %s'%(k,)); continue
        v=M[k]
        if v['to']: fails.append('%s %s hit the statement timeout (%.0f ms)'%(s,c,v['ms'])); continue
        if v['ms']>LIM[s]: fails.append('%s %s %.0f ms exceeds the %.0f ms bound'%(s,c,v['ms'],LIM[s]))
        if v['temp']>TEMP[s]: fails.append('%s %s wrote %d temp blocks (bound %d)'%(s,c,v['temp'],TEMP[s]))
rows={s:M.get(('post',s,'evidence_view'),{}).get('rows') for s in SC}   # evidence item-months of the population
for s in SC[1:]:
    for c in CALLS:
        a=M.get(('post',SC[0],c)); b=M.get(('post',s,c))
        if not a or not b or a['to'] or b['to'] or not rows[SC[0]] or not rows[s]: continue
        bound=1.5*(rows[s]/rows[SC[0]])*max(a['ms'],20.0)
        if b['ms']>bound: fails.append('%s %s grows super-linearly: %.0f ms > %.0f ms (rows x%.1f)'%(s,c,b['ms'],bound,rows[s]/rows[SC[0]]))
out=['| call | population | result rows | baseline ms | corrected ms | loops | shared hits | temp blocks written |','|---|---|---:|---:|---:|---:|---:|---:|']
for c in CALLS:
    for s in SC:
        b=M.get(('baseline',s,c)); p=M.get(('post',s,c))
        bs='n/a' if not b else ('>60000 (timeout)' if b['to'] else '%.1f'%b['ms'])
        ps='missing' if not p else ('>60000 (timeout)' if p['to'] else '%.1f'%p['ms'])
        out.append('| %s | %s | %s | %s | %s | %s | %s | %s |'%(c,s,'' if not p else p['rows'],bs,ps,'' if not p else p['loops'],'' if not p else p['hit'],'' if not p else p['temp']))
open(rep,'w',encoding='utf-8').write('\n'.join(out)+'\n')
print('\n'.join(out))
if fails:
    print('SCALE_ACCEPTANCE_FAIL'); [print('  -',f) for f in fails]; sys.exit(1)
print('IND_FINAL_641_SCALE_PASS')
