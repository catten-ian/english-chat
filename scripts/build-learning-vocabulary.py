"""Build an offline, versioned EN→ZH bank and separate POS/level index.

Run with Python 3.11+, wordfreq==3.1.1 and the files listed in SOURCES in
the input directory. Only pinned local inputs are read. No runtime downloads.
"""
from __future__ import annotations
import argparse
import csv
import hashlib
import json
import random
import re
import zipfile
from collections import Counter, defaultdict
from importlib.metadata import version
from pathlib import Path
from wordfreq import zipf_frequency

SOURCES = {
    "wordnet.zip": ("https://raw.githubusercontent.com/nltk/nltk_data/gh-pages/packages/corpora/wordnet.zip", "cbda5ea6eef7f36a97a43d4a75f85e07fccbb4f23657d27b4ccbc93e2646ab59"),
    "wn-data-cmn.tab": ("https://raw.githubusercontent.com/omwn/omw-data/main/wns/cow/wn-data-cmn.tab", "379fd2e41d3e1395f9f27cf23a39c6181849ffb4020c14a07ed2a4d4dd651122"),
    "cefrj.csv": ("https://raw.githubusercontent.com/openlanguageprofiles/olp-en-cefrj/master/cefrj-vocabulary-profile-1.5.csv", "b0dd3c635f1c9a4fdf1490c7e5b7c48e8bbe55b652ad0c9860a95f98e10ae498"),
    "octanove.csv": ("https://raw.githubusercontent.com/openlanguageprofiles/olp-en-cefrj/master/octanove-vocabulary-profile-c1c2-1.0.csv", "18c33a407f2f89f7b8de9671c6d45fe3ea0bce45e7d2d7dcaab48d73e0f7b380"),
    "cefrj-grammar.csv": ("https://raw.githubusercontent.com/openlanguageprofiles/olp-en-cefrj/master/cefrj-grammar-profile-20180315.csv", "94953af376c1336166257e56c78d2139697b40ad8cf6f1235d8f9e89c2efc428"),
    "ecdict.csv": ("https://raw.githubusercontent.com/skywind3000/ECDICT/master/ecdict.csv", "d1ecbdf9ee2b920afb6f430ca6b6bb9f559588cf0dff86e04bd255f9390843cc")
}
ROOT = Path(__file__).resolve().parents[1]
POS = {"noun": "n", "verb": "v", "adjective": "a", "adverb": "r"}
WORD = re.compile("[a-z]{3,18}")
GLOSS = re.compile("[\u4e00-\u9fa5]{2,9}")
TAGS = {"n": "n", "v": "v", "vt": "v", "vi": "v", "a": "a", "adj": "a", "adv": "r", "ad": "r"}
EXAMS = ["zk", "gk", "cet4", "cet6", "ky", "ielts", "toefl", "gre"]
# Only independently checked common senses. In particular, a proper name,
# grammatical homograph or abbreviation can have a very high frequency.
EXCLUDE = set("""abb ain all any are ass but can cum fag fuck fucking
gonna gotta herself himself his its itself may might must
one our per said shall shit shithead should some such their them
there these they thru was were what when where which who whom whose why
would yes your""".split())
REVIEW = {
    "time": ("n", "时间"), "good": ("a", "好的"), "after": ("r", "后来"),
    "great": ("a", "极好的"), "other": ("a", "其他的"), "first": ("r", "首先"),
    "long": ("a", "长的"), "right": ("n", "权利"), "day": ("n", "白天"),
    "have": ("v", "拥有"), "will": ("n", "意愿"), "think": ("v", "思考"),
    "being": ("n", "存在"), "substantiate": ("v", "证实"), "spar": ("v", "对练"),
    "ferment": ("v", "发酵"), "shaving": ("n", "刮胡子"), "salesmanship": ("n", "推销技巧"),
    "heterogeneity": ("n", "异质性"), "introverted": ("a", "内向的"), "bat": ("n", "蝙蝠"),
    "only": ("r", "仅仅"), "going": ("n", "离去"), "best": ("a", "最好的"),
    "realisation": ("n", "实现"), "permutation": ("n", "排列"), "sin": ("n", "罪过"),
    "racy": ("a", "生动的"), "sergeant": ("n", "中士"), "sleet": ("n", "雨夹雪"),
    "striking": ("a", "引人注目的"), "unsung": ("a", "未受赞颂的"),
    "monoxide": ("n", "一氧化物"), "ruthlessness": ("n", "冷酷无情"),
}


def load_levels(folder):
    vocab = {}
    for file in ("cefrj.csv", "octanove.csv"):
        with (folder / file).open(encoding="utf-8") as f:
            for row in csv.DictReader(f):
                for head in row["headword"].split("/"):
                    head, pos = head.strip().lower(), row["pos"].strip()
                    if not pos or not head or pos == "vern":
                        continue
                    entry = [POS.get(pos, pos), row["CEFR"]]
                    if entry not in vocab.setdefault(head, []):
                        vocab[head].append(entry)
    with (folder / "cefrj-grammar.csv").open(encoding="utf-8") as f:
        grammar = [[r["Grammatical Item"], r["CEFR-J Level"], r["Sentence Type"]] for r in csv.DictReader(f)
                   if r["CEFR-J Level"] and r["Grammatical Item"]]
    return vocab, grammar


def read_wordnet(folder):
    chinese, senses, counts, links = defaultdict(set), defaultdict(set), Counter(), defaultdict(set)
    with (folder / "wn-data-cmn.tab").open(encoding="utf-8") as f:
        for line in f:
            parts = line.strip().split("\t")
            if len(parts) == 3 and parts[1] == "cmn:lemma":
                chinese[parts[0]].add(parts[-1])
    lower = set()
    with zipfile.ZipFile(folder / "wordnet.zip") as z:
        for line in z.read("wordnet/index.sense").decode().splitlines():
            name, num, _, count = line.split()
            word, code = name.split("%", 1)
            pos = "-nvara"[int(code[0])]
            key = num + "-" + pos
            if WORD.fullmatch(word):
                senses[word, pos].add(key)
                counts[word, pos] += int(count)
        for part in ["noun", "verb", "adj", "adv"]:
            for line in z.read("wordnet/data." + part).decode().splitlines():
                if line.startswith(" "):
                    continue
                fields = line.split("|")[0].split()
                offset = 4 + 2 * int(fields[3], 16)
                key = fields[0] + "-" + fields[2].replace("s", "a")
                for head in fields[4:offset:2]:
                    if WORD.fullmatch(head):
                        lower.add((head, key[-1]))
                for i in range(offset + 1, offset + 1 + int(fields[offset]) * 4, 4):
                    if fields[i] in ("!", "@", "~", "&", "+", "^", "="):
                        links[key].add(fields[i + 1] + "-" + fields[i + 2])
    return chinese, {k: v for k, v in senses.items() if k in lower}, counts, links


def select_entries(folder, vocab):
    chinese, senses, counts, links = read_wordnet(folder)
    old = (ROOT / "js/smart-learning-vocabulary-data.js").read_text(encoding="utf-8")
    edited = {word: (row[0], gloss) for row in json.loads(old.split("const SMART_LEARNING_VOCABULARY_DATA = ")[1].strip().rstrip(";"))
              for word, gloss, _ in row[1:]}
    candidates = {}
    with (folder / "ecdict.csv").open(encoding="utf-8-sig", newline="") as f:
        for r in csv.DictReader(f):
            word = r["word"]
            if not WORD.fullmatch(word) or word in candidates or word in EXCLUDE:
                continue
            if not any((word, p) in senses for p in "nvar"):
                continue
            freq = round(100 * zipf_frequency(word, "en"))
            if freq < 170 or freq < 245 and word not in vocab and word not in edited:
                continue
            flags = sum(1 << i for i, tag in enumerate(EXAMS) if tag in r["tag"].split())
            pos_gloss = defaultdict(list)
            for line in r["translation"].split("\\n"):
                m = re.fullmatch(r"(n|v|vt|vi|a|adj|adv|ad)\.\s*(.+)", line.strip())
                if not m:
                    continue
                for g in re.split("[,，;；、]", m[2]):
                    g = g.strip()
                    if GLOSS.fullmatch(g) and not re.search(r"^(一种|某种|用于|指的是|指某|表示|姓氏|人名|地名|音译|网络|名词|复数|缩写)|过去式|过去分词|国人名|复数形式|第三人称", g):
                        pos_gloss[TAGS[m[1]]].append(g)
            meanings, related, ids = set(), set(), set()
            rankings = []
            for pos in "nvar":
                meanings.update(pos_gloss[pos])
                keys = senses.get((word, pos))
                if not keys:
                    continue
                ids.update(keys)
                related.update(*(links[k] for k in keys))
                cow = set().union(*(chinese[k] for k in keys))
                meanings.update(cow)
                if word in REVIEW and REVIEW[word][0] == pos:
                    rankings.append((2000, pos, REVIEW[word][1], "reviewed"))
                if word in edited and edited[word][0] == pos:
                    rankings.append((1000, pos, edited[word][1], "edited"))
                for index, g in enumerate(pos_gloss[pos][:5]):
                    agreed = g in cow
                    listed = any(p == pos for p, _ in vocab.get(word, []))
                    if not agreed and not (listed or flags or 0 < int(r["bnc"] or 0) < 37000 or 0 < int(r["frq"] or 0) < 30000):
                        continue
                    if not agreed and index:
                        continue
                    importance = min(counts[word, pos], 8) + listed * 6 + agreed * 8 - index * 2
                    rankings.append((importance, pos, g, "matched" if agreed else "dict"))
            if not rankings:
                continue
            _, pos, g, origin = max(rankings)
            meanings.add(g)
            candidates[word] = {"row": [word, g, freq, flags], "pos": pos, "ids": ids,
                "related": related, "meanings": meanings, "origin": origin}
    return candidates


def compatible(a, b):
    if a["ids"] & (b["related"] | b["ids"]) or b["ids"] & a["related"]:
        return False
    if a["meanings"] & b["meanings"]:
        return False
    for x, y in ((a, b), (b, a)):
        if x["row"][0][:4] == y["row"][0][:4] or x["row"][0] in y["row"][0]:
            return False
        if any(x["row"][1] in g or (len(g) >= 2 and g in x["row"][1]) for g in y["meanings"]):
            return False
    return True


def group_entries(candidates):
    # Assign every headword to one stable option group. Comparable frequency
    # and the same part of speech avoid easy cues. Group overlap is disallowed.
    ordered = sorted(candidates.values(), key=lambda x: (-x["row"][2], x["row"][0]))
    randomizer = random.Random(3267)
    rows = []
    for band in range(4):
        portion = ordered[len(ordered) * band // 4:len(ordered) * (band + 1) // 4]
        for pos in "nvar":
            bag = [entry for entry in portion if entry["pos"] == pos]
            randomizer.shuffle(bag)
            while len(bag) >= 4:
                group = [bag.pop()]
                for i in reversed(range(len(bag))):
                    if all(compatible(bag[i], member) for member in group):
                        group.append(bag.pop(i))
                        if len(group) == 4:
                            break
                if len(group) == 4:
                    rows.append([pos, band, *(e["row"] for e in group)])
    return rows


def reviewed_glosses(rows):
    # The compact learner log indexes each word by group and position. Apply
    # wording corrections only after grouping to keep those indices stable.
    path = ROOT / "scripts/learning-vocabulary-glosses.tsv"
    edits = {}
    for line in path.read_text(encoding="utf-8-sig").splitlines():
        if not line or line.startswith("#"):
            continue
        word, pos, meaning = line.split("\t")
        if (word, pos) in edits or not re.fullmatch(r"[\u3400-\u9fff]{1,12}", meaning):
            raise ValueError(f"Invalid gloss correction for {word} ({pos})")
        edits[word, pos] = meaning
    for row in rows:
        for entry in row[2:]:
            entry[1] = edits.pop((entry[0], row[0]), entry[1])
        if len({entry[1] for entry in row[2:]}) != 4:
            raise ValueError(f"Duplicate gloss in {row}")
    if edits:
        raise ValueError(f"Unknown words in corrections: {list(edits)}")
    return rows


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("input", type=Path)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--install", action="store_true", help="Update the bundled browser data file as well")
    args = parser.parse_args()
    if version("wordfreq") != "3.1.1":
        raise ValueError("wordfreq==3.1.1 required")
    for name, (_, checksum) in SOURCES.items():
        if hashlib.sha256((args.input / name).read_bytes()).hexdigest() != checksum:
            raise ValueError("Unexpected source file: " + name)
    vocab, grammar = load_levels(args.input)
    entries = select_entries(args.input, vocab)
    rows = reviewed_glosses(group_entries(entries))
    selected = [entries[item[0]] for row in rows for item in row[2:]]
    print("headwords", len(selected), "groups", len(rows), "profiles", len(vocab), "grammar", len(grammar))
    print(Counter(x["origin"] for x in selected), Counter(x["pos"] for x in selected), Counter(r[1] for r in rows))
    args.out.mkdir(exist_ok=True, parents=True)
    text = lambda value: json.dumps(value, separators=(",", ":"), ensure_ascii=False)
    (args.out / "rows.json").write_text(text(rows), encoding="utf-8")
    (args.out / "profiles.json").write_text(text([vocab, grammar]), encoding="utf-8")
    (args.out / "review.tsv").write_text("\n".join("\t".join(map(str, [e["origin"], e["pos"], *e["row"]]))
        for e in sorted(selected, key=lambda e: -e["row"][2])), encoding="utf-8")
    if args.install:
        # Keep data and license text together even when only js/ is deployed.
        old = (ROOT / "js/smart-learning-vocabulary-data.js").read_text(encoding="utf-8")
        legal = old[old.index("WordNet Release 3.0"):old.index("*/")]
        generated = """/*
English recognition bank (lex-2) and CEFR-J lookup. See scripts/build-learning-vocabulary.py.
Rows: [POS, stratum, [headword, selected Chinese gloss, Zipf * 100, ECDICT tags] x 4].
Headwords, senses, groups and tags have been selected, edited and rearranged.
Word ratings are reference data for materials, not calibrated difficulty for these MCQs.
Derived data under CC BY-SA 4.0 https://creativecommons.org/licenses/by-sa/4.0/
Original notices and source-specific terms follow.

The CEFR-J Wordlist Version 1.5, compiled by Yukio Tono, Tokyo University of
Foreign Studies, and The CEFR-J Grammar Profile Version 20180315. Copyright Tono
Laboratory at TUFS. http://www.cefr-j.org/download.html (1/20/2020, per OLP).
Octanove Labs Vocabulary Profile C1/C2 v1.0 (CC BY-SA 4.0). The POS labels
are abbreviated, alternatives split and unlabelled grammar rows omitted.
https://github.com/openlanguageprofiles/olp-en-cefrj

Robyn Speer (2022), wordfreq v3, https://doi.org/10.5281/zenodo.7199437
English frequencies from wordfreq 3.1.1, https://github.com/rspeer/wordfreq
CC BY-SA 4.0. Credits: Google Books Ngram Viewer http://books.google.com/ngrams
Leeds Internet Corpus http://corpus.leeds.ac.uk/list.html, Wikipedia
https://www.wikipedia.org, ParaCrawl https://paracrawl.eu, OPUS OpenSubtitles
2018 https://www.opensubtitles.org and Marc Brysbaert et al. for SUBTLEX,
freely available at http://crr.ugent.be/programs-data/subtitle-frequencies.

https://github.com/skywind3000/ECDICT
MIT License
Copyright (c) 2025 Linwei

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

WordNet 3.0 and Chinese Open Wordnet https://github.com/omwn/omw-data/tree/main/wns/cow
Wang, Shan and Francis Bond (2013). Building the Chinese Open Wordnet (COW):
Starting from Core Synsets. IJCNLP, pp. 10–18.
""" + legal + "*/\n'use strict';\n"
        generated += "const SMART_LEARNING_LEXICON = [\n" + ",\n".join(map(text, rows)) + "\n];\n"
        generated += "const SMART_LEARNING_LEVEL_INDEX = " + text(vocab) + ";\n"
        generated += "const SMART_LEARNING_GRAMMAR_INDEX = " + text(grammar) + ";\n"
        (ROOT / "js/smart-learning-vocabulary-extra.js").write_text(generated, encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()
