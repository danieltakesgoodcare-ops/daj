"""Learns English spelling-to-sound rules from Kokoro's British word list, for words the list doesn't have.

Usage: python make-pronounce.py lexicon-gb-en.txt ../pronounce.json
Only needed if the word list changes. DAJ itself only reads the finished pronounce.json.
"""
import collections, json, random, re, sys

words = []
for line in open(sys.argv[1], encoding="utf8"):
    word, *sounds = line.rstrip("\n").split(" ")
    if re.fullmatch("[a-z]{3,}", word):
        words.append((word, re.findall("[ˈˌ]?[^ˈˌː]ː?", "".join(sounds))))
random.seed(7)
random.shuffle(words)
MOST = 3  # sounds one letter can make, such as x in "example"


def paths(word, units, score):
    """Best and total scores for every way to share the sounds among the letters."""
    n, m = len(word), len(units)
    ahead = [[0.0] * (m + 1) for _ in range(n + 1)]
    ahead[0][0] = 1.0
    for i in range(n):
        for j in range(m + 1):
            if ahead[i][j]:
                for k in range(min(MOST, m - j) + 1):
                    ahead[i + 1][j + k] += ahead[i][j] * score(word[i], tuple(units[j:j + k]))
    return ahead


def bare(units):
    return tuple(u.lstrip("ˈˌ") for u in units)


table = None
def score(letter, out):
    if table is None:
        return [0.15, 1, 0.1, 0.01][len(out)]
    return table.get((letter, bare(out)), 1e-7)


for step in range(6):
    counts = collections.Counter()
    for word, units in words[:30000]:
        ahead = paths(word, units, score)
        n, m = len(word), len(units)
        total = ahead[n][m]
        if not total:
            continue
        back = [0.0] * (m + 1)
        back[m] = 1.0
        for i in range(n - 1, -1, -1):
            new = [0.0] * (m + 1)
            for j in range(m + 1):
                for k in range(min(MOST, m - j) + 1):
                    if back[j + k]:
                        out = tuple(units[j:j + k])
                        s = score(word[i], out) * back[j + k]
                        new[j] += s
                        if ahead[i][j]:
                            counts[word[i], bare(out)] += ahead[i][j] * s / total
            back = new
    sums = collections.Counter()
    for (letter, _), c in counts.items():
        sums[letter] += c
    table = {key: c / sums[key[0]] for key, c in counts.items() if c > 0.5}


def align(word, units):
    n, m = len(word), len(units)
    best = [{0: (1.0, None)}]
    for i in range(n):
        row = {}
        for j, (s, _) in best[i].items():
            for k in range(min(MOST, m - j) + 1):
                v = s * score(word[i], tuple(units[j:j + k]))
                if v > row.get(j + k, (0,))[0]:
                    row[j + k] = (v, j)
        best.append(row)
    if m not in best[n]:
        return None
    out, j = [], m
    for i in range(n, 0, -1):
        start = best[i][j][1]
        out.append("".join(units[start:j]))
        j = start
    return out[::-1]


# How many letters to look at on the left and right, from least to most.
VIEWS = [(0, 0), (0, 1), (1, 1), (1, 2), (2, 2), (2, 3), (3, 3), (3, 4), (4, 4)]
key = lambda w, i, left, right: f"{w[i - left:i]}{w[i].upper()}{w[i + 1:i + 1 + right]}"


def learn(sample):
    seen = [collections.defaultdict(collections.Counter) for _ in VIEWS]
    for word, units in sample:
        sounds = align(word, units)
        if sounds:
            w = f"____{word}____"
            for i, s in enumerate(sounds, 4):
                for v, (left, right) in enumerate(VIEWS):
                    seen[v][key(w, i, left, right)][s] += 1
    rules = {}
    for v, (left, right) in enumerate(VIEWS):
        for k, c in seen[v].items():
            s, n = c.most_common(1)[0]
            if v and sum(c.values()) < 4:
                continue
            at = next(i for i, ch in enumerate(k) if ch.isupper())
            parent = next((rules[p] for q in range(v - 1, -1, -1) if (p := k[at - VIEWS[q][0]:at + 1 + VIEWS[q][1]]) in rules), None)
            if s != parent:
                rules[k] = s
    return rules


def say(word, rules):
    w = f"____{word}____"
    out = ""
    for i in range(4, 4 + len(word)):
        out += next(rules[k] for left, right in reversed(VIEWS) if (k := key(w, i, left, right)) in rules)
    return out


def distance(a, b):
    row = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        last, row[0] = row[0], i
        for j, y in enumerate(b, 1):
            last, row[j] = row[j], min(row[j] + 1, row[j - 1] + 1, last + (x != y))
    return row[-1]


held, rest = words[:5000], words[5000:]
rules = learn(rest)
plain = lambda s: re.sub("[ˈˌː]", "", s)
wrong = total = exact = 0
for word, units in held:
    a, b = plain(say(word, rules)), plain("".join(units))
    wrong += distance(a, b)
    total += len(b)
    exact += a == b
print(f"Words it never saw: {100 * exact / len(held):.0f}% exactly right, {100 - 100 * wrong / total:.0f}% of sounds right")

# An exact rule for every view that matters, grouped by sound to keep the file small.
groups = collections.defaultdict(list)
for k, s in learn(words).items():
    groups[s].append(k)
with open(sys.argv[2], "w", encoding="utf8", newline="\n") as f:
    json.dump({s: " ".join(sorted(ks)) for s, ks in sorted(groups.items())}, f, ensure_ascii=False, indent=0)
print(f"{sum(map(len, groups.values()))} rules")
