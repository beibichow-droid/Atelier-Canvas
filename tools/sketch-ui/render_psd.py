"""Create independent PSD layers and the matching PNG review composite."""
from itertools import groupby
from pathlib import Path
import os
import zlib

from PIL import Image, ImageColor, ImageDraw, ImageFont, ImageOps

FONT_PATH = Path(os.environ.get("WINDIR", "C:/Windows")) / "Fonts/msyhbd.ttc"


def text_bitmap(item):
    font = ImageFont.truetype(str(FONT_PATH), item["size"])
    text = item["text"]
    left, top, right, bottom = font.getbbox(text, anchor="ls")
    if right-left > item["width"] or bottom-top > item["height"]:
        raise ValueError(f'{item["name"]} 的文字超出图层框，请增加宽高或减小字号')
    bitmap = Image.new("RGBA", (max(1, right-left), max(1, bottom-top)))
    ImageDraw.Draw(bitmap).text((-left, -top), text, font=font, fill=item["color"], anchor="ls")
    return bitmap, (item["x"]-left, item["y"]-top)


def add_editable_text(layer, spec, baseline, index):
    from psd_tools.constants import Tag
    from psd_tools.psd.tagged_blocks import TaggedBlock, TypeToolObjectSetting
    # A one-character, single-run point text descriptor. Keep Adobe's font and
    # paragraph defaults, and replace every field which depends on the content.
    template = Path(__file__).with_name("point-type.zlib").read_bytes()
    data = TypeToolObjectSetting.frombytes(zlib.decompress(template))
    text = spec["text"]
    data.transform = (1, 0, 0, 1, *baseline)
    data.text_data[b"Txt "].value = text + "\0"
    data.text_data[b"TextIndex"].value = index
    engine = data.text_data[b"EngineData"].value["EngineDict"]
    engine["Editor"]["Text"].value = text + "\r"
    length = len(text.encode("utf-16-be")) // 2 + 1
    for key in ("StyleRun", "ParagraphRun"):
        engine[key]["RunLengthArray"][0].value = length
    style = engine["StyleRun"]["RunArray"][0]["StyleSheet"]["StyleSheetData"]
    style["FontSize"].value = float(spec["size"])
    for value, channel in zip(style["FillColor"]["Values"][1:], ImageColor.getrgb(spec["color"])):
        value.value = channel / 255.0
    key = Tag.TYPE_TOOL_OBJECT_SETTING
    layer.tagged_blocks[key] = TaggedBlock(key=key, data=data)


def render(job, png_path, psd_path=None):
    from psd_tools import PSDImage
    from psd_tools.api.layers import Group, PixelLayer
    from psd_tools.constants import Tag
    canvas = Image.new("RGBA", (job["width"], job["height"]))
    doc = PSDImage.new("RGBA", canvas.size, color=(0, 0, 0, 0)) if psd_path else None
    ids = 0
    groups = []
    for group_name, items in groupby(job["layers"], lambda item: item["group"]):
        parent = doc
        if doc is not None:
            names = [name.strip() for name in group_name.split("/")] if group_name else []
            common = 0
            while common < min(len(groups), len(names)) and groups[common].name == names[common]:
                common += 1
            del groups[common:]
            parent = groups[-1] if groups else doc
            for name in names[common:]:
                parent = Group.new(parent, name="Group")
                parent.name = name
                ids += 1
                parent.tagged_blocks.set_data(Tag.LAYER_ID, ids)
                groups.append(parent)
        for item in items:
            ids += 1
            x, y, width, height = (item[key] for key in ("x", "y", "width", "height"))
            kind = item["kind"]
            baseline = None
            if kind == "text":
                bitmap, baseline = text_bitmap(item)
            elif kind == "shape":
                bitmap = Image.new("RGBA", (width, height), ImageColor.getrgb(item["color"]))
            else:
                versions = item["versions"]
                active = versions[-1] if versions and versions[-1]["planVersion"] == item["planVersion"] else None
                if not active:
                    continue
                with Image.open(active["path"]) as asset:
                    bitmap = ImageOps.contain(asset.convert("RGBA"), (width, height), Image.Resampling.LANCZOS)
                x += (width-bitmap.width)//2
                y += (height-bitmap.height)//2
            canvas.alpha_composite(bitmap, (x, y))
            if doc is not None:
                # Set the Unicode name explicitly after construction (Pascal fallback).
                layer = PixelLayer.frompil(bitmap, parent, name="Layer", top=y, left=x)
                layer.name = item["name"]
                layer.tagged_blocks.set_data(Tag.LAYER_ID, ids)
                if baseline:
                    add_editable_text(layer, item, baseline, ids-1)
    if doc is not None:
        # psd-tools stores the transparency band as merged alpha for negative count.
        # Serialize the exact same composite as the review, without inferring a backdrop.
        doc._update_record()
        info = doc._record.layer_and_mask_information.layer_info
        info.layer_count = -abs(info.layer_count)
        # PSD merged RGB is white-matted; layer RGB and the standalone PNG are straight alpha.
        alpha = canvas.getchannel("A")
        matte = Image.new("RGB", canvas.size, "white")
        matte.paste(canvas.convert("RGB"), mask=alpha)
        doc._record.image_data.set_data([band.tobytes() for band in (*matte.split(), alpha)], doc._record.header)
        with open(psd_path, "wb") as fp:
            doc._record.write(fp)
        reopened = PSDImage.open(psd_path)
        leaves = [layer for layer in reopened.descendants() if not layer.is_group()]
        if ([layer.name for layer in leaves] != [item["name"] for item in job["layers"]]
                or any(layer.kind != "type" or layer.text != spec["text"]
                       for layer, spec in zip(leaves, job["layers"]) if spec["kind"] == "text")):
            raise ValueError("PSD 重开检查未通过，未发布输出")
    canvas.save(png_path, format="PNG")
