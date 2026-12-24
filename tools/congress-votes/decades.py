"""Sixty years of Senate votes, one Congress in every three from 1965 -> a Netflow Map file for the Alike tab, and the numbers the guided tour quotes. Copyright (c) 2026 LFC Foundry. MIT License.
python3 -I decades.py <folder of S089_votes.csv, S089_rollcalls.csv, S089_members.csv, S092_..., to S119, from voteview.com/data> <output folder>
Each number covers one Congress (two years, named by the first): of the votes where most Democrats and most Republicans took opposite sides, the share on which the senator took the Democrats' side."""
import sys, csv, json, re, collections, itertools
base, out = sys.argv[1:3]; STOPS = list(range(89, 120, 3)); P = {'100': 'Democrat', '200': 'Republican'}; KIND = ['bills', 'amendments', 'other votes']
SPELL = {x.capitalize(): x for x in ('DeConcini', 'DeWine', 'DeMint', 'LeMieux', 'LaFollette')}
def tidy(n):
    last, rest = n.split(', ', 1); nick = re.search(r'\(([^)]+)\)', rest); rest = re.sub(r'\([^)]*\)|,.*', '', rest); first = nick[1] if nick else next((w for w in rest.split() if not re.fullmatch(r'\w\.?', w)), rest.split()[0])
    last = re.sub(r"[^\W\d_]+", lambda m: m[0].capitalize(), last); last = re.sub(r'\bMc(\w)', lambda m: 'Mc' + m[1].upper(), last); return first.rstrip(',') + ' ' + SPELL.get(last, last)
def kind(r):
    q, t = r['vote_question'], (r['vote_desc'] or r['dtl_desc'] or '').upper()
    if q: return 'other votes' if 'Nomination' in q or r['bill_number'].startswith('PN') or re.search('Cloture|Table|Proceed|Recommit|Discharge|Point of Order', q) else 'amendments' if 'Amendment' in q else 'bills' if re.search(r'Passage|Joint Resolution|Conference|Concurrent|Resolution|Overriding|Veto', q) else 'other votes'
    if 'NOMINATION' in t: return 'other votes'
    if re.match(r'(TO )?(TABLE|INVOKE|POSTPONE|DIRECT|RECOMMIT|PROCEED|SUSTAIN|RECONSIDER|ADJOURN|RECESS|SUSPEND)', t): return 'other votes'
    if re.match(r'(TO )?(PASS|ADOPT THE CONF|AGREE TO THE CONF|OVERRIDE|AGREE TO (S|H)\.? ?(J|CON|RES))', t) or re.match(r'(TO )?(ADOPT|AGREE TO) (S|H)\.', t): return 'bills'
    return 'amendments' if re.match(r'(TO )?(AMEND|MODIFY)', t) else 'other votes'
num = lambda s: str(int(float(s)))
who, val, story = {}, collections.defaultdict(dict), []
for c in STOPS:
    y = 2 * c + 1787; rows = lambda k: csv.DictReader(open('%s/S%03d_%s.csv' % (base, c, k), encoding='utf-8')); side, cast, tot, names = {}, collections.defaultdict(dict), collections.Counter(), collections.Counter()
    for m in rows('members'):
        if m['chamber'] != 'Senate': continue
        i = m['bioguide_id']; side[num(m['icpsr'])] = i; who.setdefault(i, {'name': tidy(m['bioname']), 'state': m['state_abbrev'], 'party': {}})['party'][c] = P.get(num(m['party_code']), 'Independent')
    for v in rows('votes'):
        if v['cast_code'] in '16' and num(v['icpsr']) in side: cast[v['rollnumber']][side[num(v['icpsr'])]] = int(v['cast_code'] == '1')
    n = collections.defaultdict(lambda: [0, 0]); same = collections.defaultdict(lambda: [0, 0]); split = 0; all_ = 0
    for r in rows('rollcalls'):
        k, C = kind(r), cast[r['rollnumber']]; maj = {}
        for p in ('Democrat', 'Republican'): l = [C[i] for i in C if who[i]['party'][c] == p]; maj[p] = None if not l or sum(l) * 2 == len(l) else int(sum(l) * 2 > len(l))
        if None in maj.values(): continue
        all_ += 1
        D, Rr = [C[i] for i in C if who[i]['party'][c] == 'Democrat'], [C[i] for i in C if who[i]['party'][c] == 'Republican']; a, b = sum(D), sum(Rr); same['x'][0] += a * b + (len(D) - a) * (len(Rr) - b); same['x'][1] += len(D) * len(Rr)
        if maj['Democrat'] == maj['Republican']: continue
        split += 1; tot[k] += 1
        for i, v in C.items(): n[i, k][0] += v == maj['Democrat']; n[i, k][1] += 1; n[i, 'all'][0] += v == maj['Democrat']; n[i, 'all'][1] += 1
    for (i, k), (a, b) in n.items():
        if k != 'all' and b >= 5 and n[i, 'all'][1] >= 30: val[i]['With Democrats on %s %d (%%)' % (k, y)] = round(100 * a / b, 1)
    S = {i: 100 * n[i, 'all'][0] / n[i, 'all'][1] for i in val if n[i, 'all'][1] >= 30}; cross = [i for i in S if who[i]['party'][c] == 'Democrat' and S[i] < 70 or who[i]['party'][c] == 'Republican' and S[i] > 30]; most = {i for i in S if n[i, 'all'][1] >= split / 3}; low = min((S[i], i) for i in most if who[i]['party'][c] == 'Democrat'); high = max((S[i], i) for i in most if who[i]['party'][c] == 'Republican')
    story.append({'year': y, 'senators': len(S), 'votes': all_, 'split': round(100 * split / all_), 'agree': round(100 * same['x'][0] / same['x'][1]), 'crossers': len(cross), 'overlap': sum(1 for i in S if who[i]['party'][c] == 'Democrat' and S[i] < high[0]) + sum(1 for i in S if who[i]['party'][c] == 'Republican' and S[i] > low[0]), 'mostD': [who[low[1]]['name'], round(low[0])], 'mostR': [who[high[1]]['name'], round(high[0])], 'kinds': [tot[k] for k in KIND]}); print(json.dumps(story[-1]))
twins = collections.defaultdict(list)
for i in sorted(val, key=lambda i: min(who[i]['party'])): twins[who[i]['name'], who[i]['state']].append(i)
for l in twins.values():
    if len(l) == 2: who[l[0]]['name'] += ' Sr.'; who[l[1]]['name'] += ' Jr.'
ids = sorted(val, key=lambda i: who[i]['name'].split()[-1]); nodes = []
for i in ids:
    w = who[i]; ps = list(dict.fromkeys(w['party'].values())); party = max(ps, key=lambda p: list(w['party'].values()).count(p)); name = '%s (%s-%s)' % (w['name'], party[0], w['state']); yrs = [2 * c + 1787 for c in w['party']]
    nodes.append({'id': name, 'label': name, 'group': party, 'attrs': dict([('State', w['state'])] + sorted(val[i].items(), key=lambda q: (KIND.index(re.search(r'on (.*) \d{4}', q[0])[1]), q[0])))})
print(len(nodes), 'senators; same name twice:', [k for k, v in collections.Counter(x['id'] for x in nodes).items() if v > 1]); print('changed party:', [(who[i]['name'], list(dict.fromkeys(who[i]['party'].values()))) for i in ids if len(set(who[i]['party'].values())) > 1])
edges = {}   # each senator and the two who voted most like them in the same years, at least two numbers in common
for a in nodes:
    near = []
    for b in nodes:
        c = [abs(v - b['attrs'][k]) for k, v in a['attrs'].items() if k != 'State' and k in b['attrs']]
        if a is not b and len(c) > 1: near.append((sum(c) / len(c), b['id']))
    for d, b in sorted(near)[:2]: edges[tuple(sorted((a['id'], b)))] = {'from': a['id'], 'to': b, 'label': '', 'weight': round(100 - d, 1)}
json.dump({'name': 'How senators voted, 1965 to 2026', 'start': nodes[0]['id'], 'nodes': nodes, 'edges': list(edges.values())}, open(out + '/senate-votes-1965-2026.json', 'w'))
json.dump(story, open(out + '/story.json', 'w'))
