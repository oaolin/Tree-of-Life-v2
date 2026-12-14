"""把 assets/icon.svg 渲染成 PWA 需要的 PNG 尺寸。

用法：python3 tools/make_icons.py
需要 playwright（chromium）。"""
import pathlib
import shutil

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SVG = (ROOT / "assets" / "icon.svg").read_text(encoding="utf-8")
CHROMIUM = shutil.which("chromium") or shutil.which("chromium-browser") or shutil.which("google-chrome")


def page_for(size: int, maskable: bool) -> str:
    if maskable:
        # maskable：滿版底色，圖案縮到安全區內
        return f"""<!doctype html><html><body style="margin:0">
<div style="width:{size}px;height:{size}px;background:#2f5d46;display:grid;place-items:center">
  <div style="width:{size*0.72:.0f}px;height:{size*0.72:.0f}px">{SVG}</div>
</div></body></html>"""
    return f"""<!doctype html><html><body style="margin:0;background:transparent">
<div style="width:{size}px;height:{size}px">{SVG}</div></body></html>"""


def main() -> None:
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=CHROMIUM) if CHROMIUM else p.chromium.launch()
        for size, maskable, name in [
            (192, False, "icon-192.png"),
            (512, False, "icon-512.png"),
            (512, True, "icon-maskable-512.png"),
        ]:
            page = browser.new_page(viewport={"width": size, "height": size}, device_scale_factor=1)
            page.set_content(page_for(size, maskable))
            out = ROOT / "assets" / name
            page.screenshot(path=str(out), omit_background=not maskable)
            page.close()
            print("wrote", out.relative_to(ROOT), out.stat().st_size, "bytes")
        browser.close()


if __name__ == "__main__":
    main()
