"""以 Chromium 實際跑一遍主要流程，檢查主控台錯誤並輸出截圖。

用法：python3 tools/smoke_test.py [base_url]
"""
import pathlib
import shutil
import sys

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = ROOT / "tools" / "shots"
BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8000/index.html"
CHROMIUM = shutil.which("chromium") or shutil.which("chromium-browser") or shutil.which("google-chrome")


def main() -> int:
    SHOTS.mkdir(parents=True, exist_ok=True)
    problems: list[str] = []

    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=CHROMIUM) if CHROMIUM else p.chromium.launch()
        context = browser.new_context(viewport={"width": 1440, "height": 1000}, device_scale_factor=1, locale="zh-TW")
        page = context.new_page()
        page.on("console", lambda m: problems.append(f"console.{m.type}: {m.text}") if m.type in ("error", "warning") else None)
        page.on("pageerror", lambda e: problems.append(f"pageerror: {e}"))

        page.goto(BASE, wait_until="networkidle")
        page.evaluate("localStorage.clear()")
        page.reload(wait_until="networkidle")
        page.wait_for_timeout(500)
        page.screenshot(path=str(SHOTS / "01-empty.png"), full_page=True)
        print("empty state ok:", page.locator("#tree-svg text").first.text_content())

        # 載入範例資料
        page.click("#btn-settings")
        page.once("dialog", lambda d: d.accept())
        page.click("#btn-demo")
        page.wait_for_timeout(600)
        page.screenshot(path=str(SHOTS / "02-tree.png"), full_page=True)

        leaves = page.locator(".leaf-group").count()
        print("leaves:", leaves)
        print("stats:", page.locator(".stat strong").all_inner_texts())

        # 點葉子開抽屜
        page.locator(".leaf-group .leaf").first.click()
        page.wait_for_timeout(500)
        print("drawer:", page.locator("#drawer-name").inner_text(), "|", page.locator("#drawer-meta").inner_text())
        page.screenshot(path=str(SHOTS / "03-drawer.png"))
        page.click("#drawer-close")
        page.wait_for_timeout(400)

        # 人物頁
        page.click("[data-view='people']")
        page.wait_for_timeout(400)
        print("cards:", page.locator(".person-card").count())
        page.screenshot(path=str(SHOTS / "04-people.png"), full_page=True)

        # 搜尋
        page.fill("#global-search", "咖啡")
        page.wait_for_timeout(300)
        print("search 咖啡 ->", page.locator(".person-card").count())
        page.fill("#global-search", "")
        page.wait_for_timeout(200)

        # 互動頁
        page.click("[data-view='feed']")
        page.wait_for_timeout(400)
        print("entries:", page.locator(".entry").count())
        page.screenshot(path=str(SHOTS / "05-feed.png"), full_page=True)

        # 新增人物流程
        page.click("#btn-add-person")
        page.wait_for_timeout(300)
        page.fill("#person-form input[name='name']", "測試人物")
        page.select_option("#person-form select[name='group']", "work")
        page.fill("#person-form input[name='tags']", "測試, QA")
        page.click("#person-form button[type='submit']")
        page.wait_for_timeout(400)
        page.click("[data-view='people']")
        page.wait_for_timeout(300)
        print("after add:", page.locator(".person-card").count())

        # 記錄互動
        page.click("[data-view='feed']")
        page.wait_for_timeout(300)
        page.click("#btn-add-interaction")
        page.wait_for_timeout(300)
        page.select_option("#interaction-person", label="測試人物（同事）")
        page.select_option("#interaction-type", "通話")
        page.fill("#interaction-form textarea[name='note']", "自動測試的一筆互動")
        page.click("#interaction-form button[type='submit']")
        page.wait_for_timeout(400)
        page.click("[data-view='feed']")
        page.wait_for_timeout(300)
        print("entries after add:", page.locator(".entry").count())

        # 匯出／持久化
        stored = page.evaluate("JSON.parse(localStorage.getItem('life-tree.v2'))")
        print("stored people:", len(stored["people"]), "interactions:", len(stored["interactions"]))

        # 手機版
        mobile = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, locale="zh-TW",
                                     storage_state=context.storage_state())
        mpage = mobile.new_page()
        mpage.on("pageerror", lambda e: problems.append(f"mobile pageerror: {e}"))
        mpage.goto(BASE, wait_until="networkidle")
        mpage.wait_for_timeout(500)
        mpage.screenshot(path=str(SHOTS / "06-mobile-tree.png"), full_page=True)
        mpage.click("[data-view='people']")
        mpage.wait_for_timeout(400)
        mpage.screenshot(path=str(SHOTS / "07-mobile-people.png"), full_page=True)
        mobile.close()

        browser.close()

    print("\n--- problems ---")
    print("\n".join(problems) if problems else "none")
    return 0 if not problems else 1


if __name__ == "__main__":
    sys.exit(main())
