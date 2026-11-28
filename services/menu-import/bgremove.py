# Local background removal (rembg / u2net on CPU). stdin: image bytes, stdout: PNG with alpha. No network use
# (the u2net weights are read from ~/.u2net). Input is downscaled to <= 1024px first.
import sys, io
from PIL import Image
from rembg import remove, new_session

MAX = 1024
data = sys.stdin.buffer.read()
im = Image.open(io.BytesIO(data))
im.load()
im = im.convert("RGBA")
if max(im.size) > MAX:
    im.thumbnail((MAX, MAX))
session = new_session("u2net", providers=["CPUExecutionProvider"])
out = remove(im, session=session)
buf = io.BytesIO()
out.save(buf, format="PNG")
sys.stdout.buffer.write(buf.getvalue())
