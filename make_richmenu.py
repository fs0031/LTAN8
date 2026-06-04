"""
產生 LINE Rich Menu 圖片 (2500 x 843 px)
3格：取號 / 領贈品 / 後台管理
存檔：C:\LTAN8\richmenu.png
"""

from PIL import Image, ImageDraw, ImageFont

# ── 尺寸 ──────────────────────────────────────────────
W, H   = 2500, 843
COLS   = 3
COL_W  = W // COLS   # 833 px per column

# ── 顏色 ──────────────────────────────────────────────
BG      = (200, 16, 46)      # #C8102E  深紅（背景）
ACCENT  = (255, 68, 68)      # #FF4444  亮紅（頂條）
WHITE   = (255, 255, 255)
SHADOW  = (160, 10, 30)      # 卡片陰影
C_RED   = (200, 16, 46)
C_GREEN = (0, 102, 0)
C_BLUE  = (30, 58, 138)
SUB_COL = (150, 150, 150)
BRAND   = (255, 180, 180)    # #FFB4B4

# ── 字型 ──────────────────────────────────────────────
def font(path, size, index=0):
    try:
        return ImageFont.truetype(path, size, index=index)
    except Exception:
        return ImageFont.load_default()

JH_BOLD   = r'C:\Windows\Fonts\msjhbd.ttc'
JH_REG    = r'C:\Windows\Fonts\msjh.ttc'
EMOJI_TTF = r'C:\Windows\Fonts\seguiemj.ttf'

f_emoji = font(EMOJI_TTF, 200)
f_title = font(JH_BOLD,   108)
f_sub   = font(JH_REG,     56)
f_brand = font(JH_REG,     42)

# ── 卡片資料 ──────────────────────────────────────────
cards = [
    {'emoji': '\U0001F4CB', 'title': '取  號',   'sub': '點我取得序號',   'color': C_RED},
    {'emoji': '\U0001F381', 'title': '領贈品',   'sub': '捐血後核驗領取', 'color': C_GREEN},
    {'emoji': '\U0001F527', 'title': '後台管理', 'sub': '志工管理儀表板', 'color': C_BLUE},
]
# 📋 U+1F4CB  🎁 U+1F381  🔧 U+1F527

# ── 繪圖 ──────────────────────────────────────────────
img  = Image.new('RGB', (W, H), BG)
draw = ImageDraw.Draw(img)

# 頂部裝飾條
TOP_BAR = 18
draw.rectangle([0, 0, W, TOP_BAR], fill=ACCENT)

PAD    = 22       # 卡片離邊緣
RADIUS = 36       # 圓角半徑
BOT_STRIP = 46    # 底部品牌文字保留高度

for i, c in enumerate(cards):
    # 卡片邊界
    x1 = COL_W * i       + PAD
    y1 = TOP_BAR          + PAD
    x2 = COL_W * (i + 1) - PAD
    y2 = H                - BOT_STRIP

    cw = x2 - x1
    ch = y2 - y1
    cx = (x1 + x2) // 2

    # 陰影（輕微偏移的暗色圓角矩形）
    draw.rounded_rectangle([x1 + 6, y1 + 6, x2 + 6, y2 + 6],
                           radius=RADIUS, fill=SHADOW)

    # 白色卡片
    draw.rounded_rectangle([x1, y1, x2, y2],
                           radius=RADIUS, fill=WHITE)

    # ── Emoji（上 38%）──
    ey = y1 + int(ch * 0.22)
    draw.text((cx, ey), c['emoji'],
              font=f_emoji, fill=(0, 0, 0), anchor='mm',
              embedded_color=True)

    # ── 主標題（62%）──
    ty = y1 + int(ch * 0.63)
    draw.text((cx, ty), c['title'],
              font=f_title, fill=c['color'], anchor='mm')

    # ── 副說明（83%）──
    sy = y1 + int(ch * 0.83)
    draw.text((cx, sy), c['sub'],
              font=f_sub, fill=SUB_COL, anchor='mm')

# 格線
for i in [1, 2]:
    lx = COL_W * i
    draw.rectangle([lx - 3, TOP_BAR, lx + 3, H - BOT_STRIP], fill=BG)

# 底部品牌文字
draw.text((W // 2, H - 14),
          '🩸  蓮潭8號慈善會捐血活動',
          font=f_brand, fill=BRAND, anchor='mb',
          embedded_color=True)

# ── 儲存 ──────────────────────────────────────────────
out = r'C:\LTAN8\richmenu.png'
img.save(out, 'PNG', optimize=True)
print(f'OK  {out}')
print(f'    尺寸：{img.size[0]} x {img.size[1]} px')
sz = __import__('os').path.getsize(out) / 1024
print(f'    檔案：{sz:.1f} KB  (LINE 上限 1 MB)')
