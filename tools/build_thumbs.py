# 설명회 썸네일 → 웹용 작은 JPG + thumbs.js 목록 만들기
# 원본: outputs/설명회_썸네일_최종/<강연자>/<번호>_<설명회 이름>.png  (다른 작업에서 만든 것 — 읽기만 함)
# 결과: thumbs/<강연자 코드>-<번호>.jpg (640×360) + thumbs.js
# 썸네일을 새로 만들거나 고쳤으면 이 스크립트를 다시 돌리고 커밋하면 됩니다.
#   python tools/build_thumbs.py
import hashlib, json, os, re, sys
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "outputs", "설명회_썸네일_최종")
OUT = os.path.join(ROOT, "thumbs")
os.makedirs(OUT, exist_ok=True)

items = {}
keep = set()
for coach in sorted(os.listdir(SRC)):
    d = os.path.join(SRC, coach)
    if not os.path.isdir(d):
        continue
    code = hashlib.md5(coach.encode("utf-8")).hexdigest()[:8]
    for f in sorted(os.listdir(d)):
        m = re.match(r"^(\d+)_(.+)\.(png|jpg|jpeg)$", f, re.I)
        if not m:
            continue
        num, title = m.group(1), m.group(2)
        name = "%s-%s.jpg" % (code, num)
        im = Image.open(os.path.join(d, f)).convert("RGB")
        im.thumbnail((640, 360), Image.LANCZOS)
        im.save(os.path.join(OUT, name), quality=82, optimize=True, progressive=True)
        keep.add(name)
        items.setdefault(coach, []).append({"t": title, "src": "thumbs/" + name})

# 원본에서 사라진 썸네일은 지움
for f in os.listdir(OUT):
    if f.endswith(".jpg") and f not in keep:
        os.remove(os.path.join(OUT, f))

with open(os.path.join(ROOT, "thumbs.js"), "w", encoding="utf-8", newline="\n") as fp:
    fp.write("// 설명회 썸네일 목록 — tools/build_thumbs.py가 만듦 (직접 고치지 말고 스크립트를 다시 돌리세요)\n")
    fp.write("// 강연자 이름 → [{ t: 썸네일 파일의 설명회 이름, src }] · 화면에서는 설명회 이름이 가장 비슷한 것을 씀\n")
    fp.write("window.TOPIC_THUMBS = " + json.dumps(items, ensure_ascii=False, indent=1) + ";\n")

sys.stdout.reconfigure(encoding="utf-8")
print("강연자 %d명 · 썸네일 %d장" % (len(items), len(keep)))
