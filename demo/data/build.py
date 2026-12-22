# Builds the fictional demo team: smartshift-demo-backup.json (restorable in Settings) and smartshift-demo-data.xlsx.
# Everything here is invented. No real names, phones, ids, addresses or emails. Run: python demo/data/build.py
import json, pathlib
from openpyxl import Workbook

out = pathlib.Path(__file__).parent
C = {'climb': 'demo-c-climb', 'elec': 'demo-c-elec', 'ant': 'demo-c-ant40', 'weld': 'demo-c-weld', 'truck': 'demo-c-truck'}
certs = [
    {'id': C['climb'], 'name': 'טיפוס'},
    {'id': C['elec'], 'name': 'חשמלאי מוסמך'},
    {'id': C['ant'], 'name': 'אנטנה בגובה 40 מטר'},
    {'id': C['weld'], 'name': 'ריתוך'},
    {'id': C['truck'], 'name': 'נהג משאית'},
]
cname = {c['id']: c['name'] for c in certs}
# id, first, last, phone, department, certs {key: (stars, expiry)}, status, sickUntil
W = [
    ('demo-w1', 'דנה', 'כהן', '050-0000001', 'dept-masts', {'climb': (5, '2027-06-30'), 'ant': (4, '2027-03-15')}, None, None),
    ('demo-w2', 'עדי', 'חזן', '050-0000002', 'dept-masts', {'climb': (4, '2027-05-01'), 'weld': (3, '2027-09-01')}, 'sick', '2026-12-28'),
    ('demo-w3', 'גיל', 'דהן', '050-0000003', 'dept-communication', {'elec': (5, '2027-02-10'), 'ant': (3, '2026-12-10')}, None, None),  # ant expired
    ('demo-w4', 'שלמה', 'ברק', '050-0000004', 'dept-masts', {'climb': (3, '2027-04-20'), 'truck': (5, '2027-08-08')}, None, None),
    ('demo-w5', 'מיכל', 'אילון', '050-0000005', 'dept-communication', {'elec': (4, '2027-07-01')}, None, None),
    ('demo-w6', 'אורי', 'שמש', '050-0000006', 'dept-robots', {'weld': (5, '2027-10-10'), 'truck': (2, '2026-12-31')}, None, None),  # truck expires soon
    ('demo-w7', 'נועה', 'לביא', '050-0000007', 'dept-drones', {'elec': (3, '2027-01-25')}, None, None),
    ('demo-w8', 'רן', 'אפק', '050-0000008', 'dept-penetration', {'climb': (2, '2027-11-11'), 'weld': (4, '2027-12-01')}, None, None),
    ('demo-w9', 'תמר', 'גל', '050-0000009', 'dept-rokek', {}, None, None),
    ('demo-w10', 'יוסי', 'נדב', '050-0000010', 'dept-masts', {'climb': (4, '2027-03-03'), 'ant': (5, '2027-05-05'), 'elec': (2, '2027-02-02')}, None, None),
]
workers = []
for i, f, l, ph, d, cs, st, su in W:
    w = {'id': i, 'firstName': f, 'lastName': l, 'mobilePhone': ph, 'departmentId': d, 'certificationIds': [C[k] for k in cs],
         'certRatings': {C[k]: v[0] for k, v in cs.items()}, 'certExpiry': {C[k]: v[1] for k, v in cs.items()}, 'constraints': []}
    if st: w['status'] = st; w['sickUntil'] = su
    workers.append(w)
byid = {w['id']: w for w in workers}
def con(wid, cid, frm, to, kind=None, **kw):
    c = {'id': cid, 'when': 'dates', 'from': frm, 'to': to, **kw}
    if kind: c['kind'] = kind
    byid[wid]['constraints'].append(c)
con('demo-w1', 'demo-k1', '2026-12-30', '2027-01-02', 'vacation', note='חופשה משפחתית')
con('demo-w2', 'demo-k2', '2026-12-22', '2026-12-28', 'sick', note='חולה')
con('demo-w4', 'demo-k3', '2026-12-24', '2026-12-24')
con('demo-w5', 'demo-k4', '2026-12-25', '2026-12-26', 'study', note='קורס בטיחות')
con('demo-w7', 'demo-k5', '2026-12-23', '2026-12-23', part='morning')
byid['demo-w6']['constraints'].append({'id': 'demo-k6', 'when': 'weekdays', 'weekdays': [5], 'note': 'לא עובד בשישי'})
byid['demo-w10']['constraints'].append({'id': 'demo-k7', 'when': 'weekdays', 'weekdays': [2], 'nightsOnly': True})

shiftDefs = [
    {'id': 'demo-s-day', 'name': 'יום', 'requiredCertificationIds': [], 'startTime': '07:00', 'endTime': '16:00'},
    {'id': 'demo-s-night', 'name': 'לילה', 'requiredCertificationIds': [], 'startTime': '07:00', 'endTime': '16:00', 'endsNextDay': True},
]
places = [{'id': f'demo-p{i}', 'name': n} for i, n in enumerate(['דימונה', 'אילת', 'אשקלון', 'ערד'], 1)]
slot = lambda *ks: {'certificationIds': [C[k] for k in ks]}
# date, place, description, day/night, staffing, crew
J = [
    ('2026-12-22', 'דימונה', 'החלפת אנטנה בתורן', 'day', [slot('climb'), slot('climb'), slot('ant')], ['demo-w1', 'demo-w4']),
    ('2026-12-23', 'אילת', 'בדיקת חשמל באתר תקשורת', 'day', [slot('elec'), slot('elec')], ['demo-w3', 'demo-w5']),
    ('2026-12-24', 'אשקלון', 'ריתוך מסבך בתורן', 'night', [slot('weld'), slot('climb')], ['demo-w8', 'demo-w10']),
    ('2026-12-27', 'ערד', 'תחזוקה שגרתית', 'day', [slot(), slot()], ['demo-w9', 'demo-w7']),
    ('2026-12-28', 'דימונה', 'התקנת רחפן עוגן', 'day', [slot('elec'), slot()], ['demo-w7']),
    ('2026-12-29', 'אילת', 'החלפת כבלים בגובה', 'day', [slot('climb'), slot('climb'), slot('ant')], []),  # no staff: demo exception
    ('2026-12-30', 'אשקלון', 'פירוק ציוד ישן', 'night', [slot('truck'), slot()], ['demo-w4', 'demo-w6']),
    ('2027-01-03', 'ערד', 'בדיקת גשר חשמל', 'day', [slot('elec')], ['demo-w5']),
]
shifts = [{'id': f'demo-sh{i}', 'date': d, 'shiftDefinitionId': 'demo-s-night' if n == 'night' else 'demo-s-day', 'location': p, 'jobDescription': t,
           'crew': [{'workerId': x} for x in crew], 'staffing': st} for i, (d, p, t, n, st, crew) in enumerate(J, 1)]
pending = [{'id': 'demo-pj1', 'location': 'אילת', 'jobDescription': 'תיקון תורן לאחר רוח חזקה', 'staffing': [slot('climb'), slot('weld')],
            'shiftDefinitionId': 'demo-s-day', 'reasonIds': [], 'createdAt': '2026-12-20T09:00:00.000Z'}]

files = {k: [] for k in ['certifications', 'shiftDefinitions', 'postponeReasons', 'places', 'jobTypes', 'workKinds', 'departments', 'constraintWords',
         'pronunciations', 'approvedWords', 'newWords', 'assistantNicknames', 'vehicles', 'journal', 'equipment', 'workers', 'pendingJobs', 'shifts']}
files.update(certifications=certs, shiftDefinitions=shiftDefs, places=places, workers=workers, pendingJobs=pending, shifts=shifts,
             departments=[{'id': i, 'name': n} for i, n in [('dept-communication', 'תקשורת'), ('dept-masts', 'תרנים'), ('dept-rokek', 'רוקק'),
                          ('dept-penetration', 'נתיבי חדירה'), ('dept-robots', 'רובוטים'), ('dept-drones', 'רחפנים')]])
backup = {'app': 'masha7000', 'version': 1, 'createdAt': '2026-12-22T12:00:00.000Z', 'files': files}
(out / 'smartshift-demo-backup.json').write_text(json.dumps(backup, ensure_ascii=False, indent=2), encoding='utf-8')

dep = {d['id']: d['name'] for d in files['departments']}
wb = Workbook(); ws = wb.active; ws.title = 'עובדים'
ws.append(['שם מלא', 'נייד', 'מחלקה', 'סטטוס', 'הסמכות (כוכבים, תוקף)'])
for w in workers:
    ws.append([f"{w['firstName']} {w['lastName']}", w['mobilePhone'], dep[w['departmentId']], {'sick': 'חולה'}.get(w.get('status'), 'פעיל'),
               '; '.join(f"{cname[c]} ({w['certRatings'][c]}★, עד {w['certExpiry'][c]})" for c in w['certificationIds'])])
ws = wb.create_sheet('עבודות'); ws.append(['תאריך', 'מקום', 'תיאור', 'יום/לילה', 'דרישות איוש', 'מאוישים', 'הערה'])
wn = {w['id']: f"{w['firstName']} {w['lastName']}" for w in workers}
for s in shifts:
    need = ' + '.join(' & '.join(cname[c] for c in sl['certificationIds']) or 'כללי' for sl in s['staffing'])
    note = 'חסר איוש' if len(s['crew']) < len(s['staffing']) else ''
    ws.append([s['date'], s['location'], s['jobDescription'], 'לילה' if 'night' in s['shiftDefinitionId'] else 'יום', need, ', '.join(wn[c['workerId']] for c in s['crew']), note])
for p in pending:
    ws.append(['', p['location'], p['jobDescription'], 'יום', ' + '.join(' & '.join(cname[c] for c in sl['certificationIds']) for sl in p['staffing']), '', 'ממתינה לשיבוץ'])
ws = wb.create_sheet('אילוצים וחופשות'); ws.append(['עובד', 'סוג', 'מתאריך', 'עד תאריך', 'ימי שבוע', 'הערה'])
days = 'א ב ג ד ה ו ש'.split()
for w in workers:
    for c in w['constraints']:
        ws.append([wn[w['id']], {'vacation': 'חופשה', 'study': 'לימודים', 'sick': 'מחלה'}.get(c.get('kind'), 'אילוץ'), c.get('from', ''), c.get('to', ''),
                   ','.join(days[d] for d in c.get('weekdays', [])), c.get('note', '') + (' (לילות בלבד)' if c.get('nightsOnly') else '') + (' (בוקר בלבד)' if c.get('part') else '')])
ws = wb.create_sheet('חריגים להדגמה'); ws.append(['חריג', 'איפה'])
ws.append(['הסמכה שפגה', 'גיל דהן: אנטנה בגובה 40 מטר, פגה ב-2026-12-10'])
ws.append(['הסמכה שפגה בקרוב', 'אורי שמש: נהג משאית, עד 2026-12-31'])
ws.append(['עבודה בלי איוש', 'אילת, 2026-12-29: החלפת כבלים בגובה'])
ws.append(['עבודה עם איוש חלקי', 'דימונה, 2026-12-28 (חסר אחד)'])
ws.append(['עובד חולה', 'עדי חזן, עד 2026-12-28'])
for s in wb.worksheets: s.sheet_view.rightToLeft = True
wb.save(out / 'smartshift-demo-data.xlsx')
print('ok', len(workers), len(shifts))
