import json, re, sys, time, urllib.error, urllib.request

url = sys.argv[1].rstrip('/') + '/api/game/play'

def post(payload):
    req = urllib.request.Request(url, json.dumps(payload).encode(), {'Content-Type':'application/json', 'User-Agent':'Mozilla/5.0'})
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            return r.status, json.load(r)
    except urllib.error.HTTPError as e:
        try:
            return e.code, json.load(e)
        except ValueError:
            return e.code, {}

status, init = post({})
assert (status, init.get('cleared'), init.get('nextRule', {}).get('id')) == (200, 0, 'R01'), (status, init.get('error'))
match = re.search(r'\d{4}-\d{2}-\d{2}', init['nextRule']['description'])
assert match
date = match[0]
time.sleep(2)
for sentence, expected in [
    (f'The teachar marked {date} on the classroom calendar.', (422, 'misspelled_words')),
    (f'Calendar classroom {date} teacher the marked the on.', (422, 'not_a_sentence')),
    (f'The teacher marked {date} on the classroom calendar.', (200, 1)),
]:
    status, answer = post({'token':init['token'], 'sentence':sentence})
    result = (status, answer.get('error', answer.get('cleared')))
    print(url, result)
    if result == (503, 'game_validation_unavailable'):
        sys.exit(75)
    assert result == expected, (result, expected)
assert answer['nextRule']['id'] == 'R02'
