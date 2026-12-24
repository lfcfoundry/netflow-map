"""How family size and length of life changed in each country, every ten years from 1963 to 2023 -> a Netflow Map file for the Alike tab, and the numbers the guided tour quotes. Copyright (c) 2026 LFC Foundry. MIT License.
python3 -I make.py <folder> <output folder>, where the folder holds the World Bank's answers (CC BY 4.0) saved as c.json (api.worldbank.org/v2/country?format=json&per_page=400)
and SP.DYN.TFRT.IN.json, SP.DYN.LE00.IN.json, SP.POP.TOTL.json (api.worldbank.org/v2/country/all/indicator/<name>?format=json&per_page=20000&date=1960:2024). Countries with a million people or more in 2023."""
import sys, json, statistics as st
base, out = sys.argv[1:3]; YEARS = list(range(1963, 2024, 10))
REGION = {'SSF': 'Sub-Saharan Africa', 'ECS': 'Europe and Central Asia', 'LCN': 'Latin America', 'EAS': 'East Asia and Pacific', 'MEA': 'Middle East and North Africa', 'SAS': 'South Asia', 'NAC': 'North America'}
NAME = {'Egypt, Arab Rep.': 'Egypt', 'Iran, Islamic Rep.': 'Iran', 'Korea, Rep.': 'South Korea', "Korea, Dem. People's Rep.": 'North Korea', 'Russian Federation': 'Russia', 'Syrian Arab Republic': 'Syria', 'Yemen, Rep.': 'Yemen', 'Congo, Dem. Rep.': 'DR Congo', 'Congo, Rep.': 'Congo', 'Lao PDR': 'Laos', 'Kyrgyz Republic': 'Kyrgyzstan', 'Slovak Republic': 'Slovakia', 'Hong Kong SAR, China': 'Hong Kong', 'Gambia, The': 'Gambia', 'Viet Nam': 'Vietnam', 'Turkiye': 'Turkey', 'Türkiye': 'Turkey', "Cote d'Ivoire": 'Ivory Coast', 'Puerto Rico (US)': 'Puerto Rico', 'West Bank and Gaza': 'West Bank and Gaza', 'Venezuela, RB': 'Venezuela', 'Somalia, Fed. Rep.': 'Somalia', 'Timor-Leste': 'Timor-Leste', 'Czechia': 'Czechia', 'Trinidad and Tobago': 'Trinidad and Tobago'}
rows = lambda k: json.load(open(base + '/' + k + '.json', encoding='utf-8'))[1]
C = {c['id']: c for c in rows('c') if c['region']['value'] != 'Aggregates'}
def table(k):
    d = {}
    for r in rows(k):
        if r['countryiso3code'] in C and r['value'] is not None: d.setdefault(r['countryiso3code'], {})[int(r['date'])] = r['value']
    return d
kids, life, pop = table('SP.DYN.TFRT.IN'), table('SP.DYN.LE00.IN'), table('SP.POP.TOTL'); nodes = []
for i in C:
    if pop.get(i, {}).get(2023, 0) < 1e6 or not all(y in kids.get(i, {}) for y in YEARS): continue
    n = NAME.get(C[i]['name'], C[i]['name']); a = {}
    for y in YEARS: a['Children per woman %d' % y] = round(kids[i][y], 2)
    for y in YEARS:
        if y in life.get(i, {}): a['Life expectancy %d (years)' % y] = round(life[i][y], 1)
    nodes.append({'id': n, 'label': n, 'group': REGION[C[i]['region']['id']], 'attrs': a})
nodes.sort(key=lambda x: x['label']); edges = {}
for a in nodes:   # each country and the two whose family sizes went the most alike way
    near = sorted((sum(abs(a['attrs'][k] - b['attrs'][k]) for k in a['attrs'] if k.startswith('Ch')) / len(YEARS), b['id']) for b in nodes if a is not b)
    for d, b in near[:2]: edges[tuple(sorted((a['id'], b)))] = {'from': a['id'], 'to': b, 'label': '', 'weight': round(10 - d, 2)}
json.dump({'name': 'Family size around the world, 1963 to 2023', 'start': nodes[0]['id'], 'nodes': nodes, 'edges': list(edges.values())}, open(out + '/world-families-1963-2023.json', 'w'))
print(len(nodes), 'countries', [x['label'] for x in nodes if ',' in x['label'] or '.' in x['label']])
for y in YEARS:
    v = {x['label']: x['attrs']['Children per woman %d' % y] for x in nodes}; s = sorted(v, key=v.get); L = [x['attrs'].get('Life expectancy %d (years)' % y) for x in nodes]
    print(y, 'under 3:', sum(q < 3 for q in v.values()), '5 or more:', sum(q >= 5 for q in v.values()), 'middle', round(st.median(v.values()), 1), 'under 2.1:', sum(q < 2.1 for q in v.values()), [(k, v[k]) for k in s[:3] + s[-3:]], {r: round(st.mean(v[x['label']] for x in nodes if x['group'] == r), 1) for r in REGION.values()}, 'life', round(st.median(q for q in L if q), 1))
v = {x['label']: [x['attrs']['Children per woman %d' % y] for y in YEARS] for x in nodes}; print(sorted(((round(a[0] - a[-1], 1), k, a[0], a[-1]) for k, a in v.items()), reverse=True)[:12])
