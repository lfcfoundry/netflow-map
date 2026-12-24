"""Roll-call votes, Senate and House -> Netflow Map files for the Alike tab, 2015 to 2018 and 2019 to 2026. Copyright (c) 2026 LFC Foundry. MIT License.
python3 -I make.py <folder of github.com/unitedstates/congress-votes-servo> <output folder>   2015 to 2018 (the chambers' own vote files, public domain)
python3 -I make.py voteview <folder of S116_votes.csv, S116_rollcalls.csv, S116_members.csv and so on, to H119, from voteview.com/data> <output folder>   2019 to 2026
Each number is the share of votes of that type in that year on which the member voted yes. Absences are left out."""
import sys, csv, glob, json, re, collections, xml.etree.ElementTree as E
VV = sys.argv[1] == 'voteview'; base, out = sys.argv[1 + VV:3 + VV]; YEARS = list(range(2019, 2027)) if VV else [2015, 2016, 2017, 2018]; SPAN = '%d-%d' % (YEARS[0], YEARS[-1]); P = {'R': 'Republican', 'D': 'Democrat', 'I': 'Independent'}
YES, NO = {'Yea', 'Aye'}, {'Nay', 'No'}
SENATE, HOUSE = ['Nominees', 'End debate', 'Amendments', 'Passage', 'Other motions'], ['Passage', 'Fast-track bills', 'Amendments', 'Send back', 'Debate rules']
def senate_kind(q, nominee): return 'Nominees' if nominee else 'End debate' if 'Cloture' in q else 'Amendments' if q == 'On the Amendment' else 'Passage' if q.startswith(('On Passage', 'On the Joint Res', 'On the Conference', 'On the Concurrent', 'On the Resolution', 'On Overriding')) else 'Other motions'
def house_kind(q): return 'Fast-track bills' if 'Suspend the Rules' in q else 'Passage' if re.match(r'On (Passage|Agreeing to the Conf|Motion to Concur|Concurring)', q) or 'Objections of the President' in q else 'Amendments' if q == 'On Agreeing to the Amendment' else 'Send back' if 'Recommit' in q or 'Commit' in q else 'Debate rules' if q in ('On Agreeing to the Resolution', 'On Ordering the Previous Question', 'On Consideration of the Resolution') else None
def nominee(text): return text.split(',')[0] + ' for ' + re.split(r', | for ', re.sub(r'.*?to be (an? |the )?', '', text))[0]
SPELL = {x.capitalize(): x for x in ('DeGette', 'DeLauro', 'DelBene', 'DeSaulnier', 'DesJarlais', 'LaHood')}
def tidy(n):
    last, rest = n.split(', ', 1); nick = re.search(r'\(([^)]+)\)', rest); first = nick[1] if nick else next((w for w in rest.split() if not re.fullmatch(r'\w\.?', w)), rest.split()[0])
    last = re.sub(r"[^\W\d_]+", lambda m: m[0].capitalize(), last); last = re.sub(r'\bMc(\w)', lambda m: 'Mc' + m[1].upper(), last); last = SPELL.get(last, last); return first.rstrip(',') + ' ' + last
def voteview(ch):
    who, votes = {}, []; rows = lambda c, k: csv.DictReader(open('%s/%s%d_%s.csv' % (base, ch, c, k), encoding='utf-8'))
    for c in range(116, 120):
        ids, party = {}, {}
        for m in rows(c, 'members'):
            if m['chamber'] == 'President': continue
            i = m['bioguide_id']; ids[m['icpsr']] = i; party[m['icpsr']] = {'100': 'D', '200': 'R'}.get(m['party_code'], 'I'); who[i] = (tidy(m['bioname']), party[m['icpsr']], m['state_abbrev'])
        cast, sides = collections.defaultdict(dict), collections.defaultdict(dict)
        for v in rows(c, 'votes'):
            if v['cast_code'] in '16' and v['icpsr'] in ids: i = ids[v['icpsr']]; cast[v['rollnumber']][i] = int(v['cast_code'] == '1'); sides[v['rollnumber']][i] = party[v['icpsr']]
        for q in rows(c, 'rollcalls'):
            y = int(q['date'][:4]); y = min(max(y, 2 * c + 1787), 2 * c + 1788); t = q['vote_desc']; k = senate_kind(q['vote_question'], q['bill_number'].startswith('PN')) if ch == 'S' else house_kind(q['vote_question'])
            if k: votes.append((y, k, nominee(t) if k == 'Nominees' and 'to be' in t else t, cast[q['rollnumber']], sides[q['rollnumber']]))
    return who, votes
def senate():
    if VV: who, votes = voteview('S'); return 'How senators voted, 2019 to 2026', SENATE, who, votes, 40
    who, votes = {}, []
    for f in glob.glob(base + '/11[45]/*/s*/*.xml'):
        r = E.parse(f).getroot(); q = r.findtext('question'); y = int(re.search(r'(20\d\d)', r.findtext('vote_date'))[1]); doc = r.findtext('document/document_type') or ''; t = r.findtext('vote_title') or ''
        if not doc and re.search(r'\bPN\d|to be |Nomination', (r.findtext('vote_question_text') or '') + ' ' + t): doc = 'PN'
        k = senate_kind(q, doc == 'PN')
        cast = {}
        for m in r.iter('member'):
            i = m.findtext('lis_member_id'); who[i] = (' '.join((m.findtext('first_name') + ' ' + m.findtext('last_name')).split()), m.findtext('party'), m.findtext('state')); v = m.findtext('vote_cast')
            if v in YES or v in NO: cast[i] = int(v in YES)
        text = r.findtext('vote_document_text') or ''; short = r.findtext('document/document_short_title') or ''
        if k == 'Nominees' and 'to be' in text: short = nominee(text)
        votes.append((y, k, short, cast, None))
    return 'How senators voted, 2015 to 2018', SENATE, who, votes, 40
def house():
    if VV: who, votes = voteview('H'); return 'How House members voted, 2019 to 2026', HOUSE, who, votes, 100
    who, votes = {}, []
    for f in glob.glob(base + '/11[45]/*/h*/*.xml'):
        r = E.parse(f).getroot(); q = r.findtext('.//vote-question') or ''; y = int(r.findtext('.//action-date')[-4:]); cast = {}
        k = house_kind(q)
        if not k: continue
        for x in r.iter('recorded-vote'):
            l = x.find('legislator'); i = l.get('name-id'); v = x.findtext('vote'); n = re.sub(r' \([A-Z]{2}\)$', '', l.text.strip()); who[i] = (n, l.get('party'), l.get('state'))
            if v in YES or v in NO: cast[i] = int(v in YES)
        d = r.findtext('.//vote-desc') or ''; votes.append((y, k, d, cast, None))
    return 'How House members voted, 2015 to 2018', HOUSE, who, votes, 150
res = {}
for tag, (title, KIND, who, votes, least) in (('senate', senate()), ('house', house())):
    n = collections.defaultdict(lambda: [0, 0]); count = collections.Counter()
    for y, k, _, cast, _ in votes:
        count[k, y] += 1
        for i, v in cast.items(): n[i, k, y][0] += v; n[i, k, y][1] += 1
    keep = sorted((i for i in who if all(sum(n[i, k, y][1] for k in KIND) > least for y in YEARS)), key=lambda i: who[i][0].split()[-1])
    print(tag, len(votes), 'votes,', len(keep), 'members in all the years'); [print('  ', k.ljust(18), [count[k, y] for y in YEARS]) for k in KIND]
    side = lambda i: 'R' if who[i][1] == 'R' else 'D'; crossed = collections.defaultdict(list); K = set(keep)
    for y, k, short, cast, then in votes:
        if k not in ('Nominees', 'Passage') or not short or re.match(r'(A|An) .*(bill|resolution)|(Making|Providing|Relating|Disapproving|Expressing|To) ', short): continue
        lab = short if len(short) <= 62 else short[:62].rsplit(' ', 1)[0]; lab = re.sub(r'(,| of the| of| and| for| the| to)+$', '', lab).replace(';', ','); lab += '' if str(y) in lab else ' (%d)' % y
        for s in 'RD':
            l = [i for i in cast if (('R' if then[i] == 'R' else 'D') if then else side(i)) == s]; maj = int(sum(cast[i] for i in l) * 2 > len(l)); o = [i for i in l if cast[i] != maj]
            if len(o) >= 2 and len(o) <= .25 * len(l):
                for i in o:
                    if i in K and lab not in crossed[i]: crossed[i].append(lab)
    name = lambda i: '%s (%s-%s)' % who[i]
    assert len({name(i) for i in keep}) == len(keep), [k for k, v in collections.Counter(map(name, keep)).items() if v > 1]
    casts = {i: {} for i in keep}
    for q, (y, k, _, cast, _) in enumerate(votes):
        for i in K & cast.keys(): casts[i][q] = cast[i]
    def agree(a, b, ys=YEARS):
        A, B = casts[a], casts[b]; c = [A[q] == B[q] for q in A if q in B and votes[q][0] in ys]; return sum(c) / len(c)
    ag = {(a, b): agree(a, b) for x, a in enumerate(keep) for b in keep[x + 1:]}; near = collections.defaultdict(list)
    for (a, b), v in ag.items(): near[a].append((v, b)); near[b].append((v, a))
    nodes = [{'id': name(i), 'label': name(i), 'group': P[who[i][1]], 'attrs': dict([('State', who[i][2]), ('Left own party on', '; '.join(crossed[i]))] + [('%s %d (%%)' % (k, y), round(100 * n[i, k, y][0] / n[i, k, y][1], 1)) for k in KIND for y in YEARS if n[i, k, y][1]])} for i in keep]
    edges = {}
    for a in keep:
        for v, b in sorted(near[a], reverse=True)[:3]: edges[tuple(sorted((a, b)))] = {'from': name(a), 'to': name(b), 'label': '', 'weight': round(100 * v, 1)}
    json.dump({'name': title, 'start': nodes[0]['id'], 'nodes': nodes, 'edges': list(edges.values())}, open(out + '/' + tag + '-votes-' + SPAN + '.json', 'w'), ensure_ascii=True)
    json.dump([[name(a), name(b), v] for (a, b), v in ag.items()], open('/tmp/agree-' + SPAN + tag + '.json', 'w'))
    mv = []
    for i in keep:
        o = [j for j in keep if side(j) != side(i)]; f = [sum(agree(i, j, ys) for j in o) / len(o) for ys in (YEARS[:2], YEARS[-2:])]; mv.append((f[1] - f[0], name(i), f))
    for lab in 'DR':
        l = sorted((m for m in mv if ('(R' in m[1]) == (lab == 'R')), reverse=True); print('   agreement with the other party,', lab, 'average %.0f%% -> %.0f%%' % (100 * sum(m[2][0] for m in l) / len(l), 100 * sum(m[2][1] for m in l) / len(l)), '; most up:', [(m[1], *[round(100 * x) for x in m[2]]) for m in l[:4]], '; most down:', [(m[1], *[round(100 * x) for x in m[2]]) for m in l[-3:]])
