"""以 mock Supabase 驗證登入門禁、同步失敗保留與雙瀏覽器載入。
實際 Supabase RLS/帳號驗收仍需在 Supabase Dashboard 完成。
用法：python3 tools/auth_sync_test.py
"""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import base64
import pathlib
import shutil
import threading
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
MOCK_SDK = r"""
window.__mockRemote=window.__mockRemote||{};
window.__mockFail=false;
window.supabase={createClient:function(){
 let authListener=null;
 return {auth:{
  onAuthStateChange:function(fn){authListener=fn;return{data:{subscription:{unsubscribe:function(){}}}};},
  getSession:async function(){return{data:{session:null},error:null};},
  signInWithPassword:async function(args){let user={id:'user-alpha',email:args.email};return{data:{user:user,session:{user:user,access_token:'mock'}},error:null};},
  signUp:async function(args){let user={id:'user-alpha',email:args.email};return{data:{user:user,session:{user:user,access_token:'mock'}},error:null};},
  resetPasswordForEmail:async function(){return{error:null};},
  signOut:async function(){if(authListener)authListener('SIGNED_OUT',null);return{error:null};}
 },from:function(){let uid=null;return{
  select:function(){return this;},eq:function(col,val){uid=val;return this;},
  maybeSingle:async function(){return{data:window.__mockRemote[uid]?{user_id:uid,payload:window.__mockRemote[uid]}:null,error:null};},
  upsert:async function(row){if(window.__mockFail)return{error:{message:'simulated network unavailable'}};window.__mockRemote[row.user_id]=row.payload;return{error:null};}
 };}};
}};
"""


def main():
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory=str(ROOT)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{server.server_port}/index.html"
    try:
        with sync_playwright() as p:
            chromium = shutil.which("chromium") or shutil.which("chromium-browser") or shutil.which("google-chrome")
            browser = p.chromium.launch(executable_path=chromium) if chromium else p.chromium.launch()
            c1 = browser.new_context(service_workers="block")
            c1.route("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2*", lambda route: route.fulfill(content_type="application/javascript", body=MOCK_SDK))
            c1.add_init_script("window.__mockRemote={};")
            page = c1.new_page()
            page.on("pageerror", lambda e: print("PAGE ERROR:", e))
            page.on("console", lambda m: print("CONSOLE ERROR:", m.text) if m.type == "error" else None)
            page.goto(url, wait_until="domcontentloaded")
            page.wait_for_selector("#auth-form")
            assert page.locator("#app-shell").is_hidden()
            assert page.evaluate("Object.keys(localStorage).filter(k=>k.startsWith('life-tree')).length") == 0
            page.fill("#auth-form input[name=email]", "alpha@example.test")
            page.fill("#auth-form input[name=password]", "mock-password")
            page.click("#btn-auth-submit")
            page.wait_for_function("!document.querySelector('#app-shell').hidden")
            assert page.locator("#btn-demo").count() == 0

            # 模擬遠端失敗：本機先保存，表單保持開啟；重試不會建立重複人物。
            page.evaluate("window.__mockFail=true")
            page.click("#btn-add-person")
            page.fill("#person-form input[name=name]", "同步失敗測試")
            page.fill("#person-form input[name=birthday]", "1990-01-01")
            page.fill("#person-form input[name=tags]", "大學、登山、台北")
            page.click("#person-form button[type=submit]")
            page.wait_for_function("document.querySelector('#person-sync-status').textContent.includes('simulated network unavailable')")
            assert '待同步' in page.locator('#sync-badge').inner_text()
            assert page.locator("#person-dialog").evaluate("e=>e.open")
            page.evaluate("window.__mockFail=false;window.dispatchEvent(new Event('online'))")
            page.wait_for_function("window.__mockRemote['user-alpha']&&window.__mockRemote['user-alpha'].people.some(p=>p.name==='同步失敗測試')")
            assert '已同步' in page.locator('#sync-badge').inner_text()
            page.click("#person-form button[type=submit]")
            page.wait_for_function("!document.querySelector('#person-dialog').open")
            assert page.evaluate("window.__mockRemote['user-alpha'].people.filter(p=>p.name==='同步失敗測試').length") == 1
            assert page.evaluate("window.__mockRemote['user-alpha'].people.find(p=>p.name==='同步失敗測試').tags.join('、')") == "大學、登山、台北"

            # 每個人物健康資料預設不同意分享；欄位獨立保存於人物快照。
            page.click("[data-view=people]")
            page.locator(".person-card", has_text="同步失敗測試").click()
            page.click("#drawer [data-act=edit-health]")
            assert page.locator("#health-form input[name=shareConsent]").is_checked() is False
            assert page.locator("#drawer .health-unfilled").count() >= 9
            assert page.locator("#health-form input[name=bodyAge]").input_value() == ""
            health_png = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/pWQAAAAASUVORK5CYII=")
            for side in ["front", "left", "right"]:
                page.locator(f"#health-form input[data-health-image={side}]").set_input_files({"name":f"{side}.png","mimeType":"image/png","buffer":health_png})
                page.wait_for_function(f"document.querySelector('#health-form [data-health-preview={side}]').hidden===false")
            page.fill("#health-form textarea[name=chronicConditions]", "無")
            page.select_option("#health-form select[name=medication]", label="否")
            for field, value in [("visceralFat", "7"), ("bodyFatPercent", "22.5"), ("skeletalMusclePercent", "31"), ("basalMetabolicRate", "1350"), ("bodyAge", "38"), ("bmi", "21.4")]:
                page.fill(f"#health-form input[name={field}]", value)
            page.click("#health-form button[type=submit]")
            page.wait_for_function("window.__mockRemote['user-alpha'].people.find(p=>p.name==='同步失敗測試').health.bodyAge==='38'")
            assert page.evaluate("window.__mockRemote['user-alpha'].people.find(p=>p.name==='同步失敗測試').health.shareConsent") is False
            assert page.evaluate("window.__mockRemote['user-alpha'].people.find(p=>p.name==='同步失敗測試').healthHistory.length") == 1
            assert page.evaluate("Object.values(window.__mockRemote['user-alpha'].people.find(p=>p.name==='同步失敗測試').healthHistory[0]).filter(v=>typeof v==='string'&&v.startsWith('data:image')).length") == 3
            assert page.evaluate("window.__mockRemote['user-alpha'].interactions.filter(i=>i.type==='體齡更新').length") == 1
            assert page.locator('#drawer .health-trend-table [data-trend="na"]').count() == 6
            page.click("#drawer [data-act=edit-health]")
            assert page.locator("#health-form input[name=bodyAge]").input_value() == "38"
            page.fill("#health-form input[name=bodyAge]", "37")
            page.fill("#health-form input[name=visceralFat]", "8")
            page.click("#health-form button[type=submit]")
            page.wait_for_function("window.__mockRemote['user-alpha'].people.find(p=>p.name==='同步失敗測試').healthHistory.length===2")
            assert page.evaluate("window.__mockRemote['user-alpha'].interactions.filter(i=>i.type==='體齡更新').length") == 2
            trend = page.locator("#drawer .health-trend-table tr[data-health-metric=bodyAge]")
            assert "37 歲" in trend.inner_text() and "38 歲" in trend.inner_text()
            assert trend.locator('[data-trend="down"]').inner_text() == "↓ 減少 1 歲"
            assert page.locator('#drawer tr[data-health-metric="visceralFat"] [data-trend="up"]').inner_text() == "↑ 增加 1"
            assert page.locator('#drawer tr[data-health-metric="bmi"] [data-trend="same"]').inner_text() == "→ 無變化"
            page.click("#drawer-close")

            # 聊天分析先提議而不直接改寫。
            page.click("[data-view=feed]")
            assert page.locator("#feed .entry .type", has_text="體齡更新").count() == 2
            assert page.locator("#feed .interaction-progress-photos img").count() == 6
            assert page.evaluate("window.LT.getState().interactions.filter(i=>i.type==='體齡更新').every(i=>{var r=window.LT.findHealthRecord(i.personId,i.recordId);return r&&['photoFront','photoLeft','photoRight'].every(k=>r[k].startsWith('data:image'))})")
            page.click("#btn-add-interaction")
            page.fill("#interaction-transcript", "老家在高雄，最想去北海道，喜歡吃壽司。")
            page.click("#btn-analyze-chat")
            page.wait_for_selector("#analysis-proposals .proposal")
            assert page.locator("#analysis-proposals .proposal").count() >= 2
            page.locator("#interaction-dialog button[data-close]").first.click()

            # 個人美容管理：膚況快照、肌膚問題、產品、療程與照片同步。
            page.click("[data-view=feed]")
            page.click("[data-feed-section=beauty]")
            page.wait_for_selector("#beauty-root .beauty-hero")
            page.click("#beauty-root [data-beauty-page=profile]")
            page.select_option("#beauty-root form[data-beauty-form=profile] select[name=skinType]", label="敏感性")
            page.select_option("#beauty-root form[data-beauty-form=profile] select[name=condition]", label="泛紅")
            page.fill("#beauty-root form[data-beauty-form=profile] textarea[name=notes]", "換季時容易泛紅")
            page.click("#beauty-root form[data-beauty-form=profile] button[type=submit]")
            page.wait_for_function("window.__mockRemote['user-alpha'].beauty.skinHistory.length===1")
            assert page.evaluate("window.__mockRemote['user-alpha'].beauty.profile.skinType") == "敏感性"

            # 人物美容資料使用獨立節點；返回本人檔案時舊資料仍完整保留。
            person_id = page.evaluate("window.LT.getState().people.find(p=>p.name==='同步失敗測試').id")
            page.evaluate("id=>window.LifeBeauty.setPersonContext(id)", person_id)
            assert "人物檔案：同步失敗測試" in page.locator("#beauty-root .beauty-scope").inner_text()
            assert page.locator("#beauty-root .beauty-profile-card").get_by_text("尚未填寫").count() >= 1
            page.click("#beauty-root [data-beauty-page=profile]")
            page.select_option("#beauty-root form[data-beauty-form=profile] select[name=skinType]", label="油性")
            for side in ["Front", "Left", "Right"]:
                page.locator(f"#beauty-root form[data-beauty-form=profile] input[data-image-field=photo{side}]").set_input_files({"name":f"beauty-{side}.png","mimeType":"image/png","buffer":health_png})
                page.wait_for_function(f"!document.querySelector('#beauty-root form[data-beauty-form=profile] [data-preview-wrap=photo{side}]').hidden")
            page.click("#beauty-root form[data-beauty-form=profile] button[type=submit]")
            page.wait_for_function("window.__mockRemote['user-alpha'].people.find(p=>p.name==='同步失敗測試').beauty.profile.skinType==='油性'")
            assert page.evaluate("window.__mockRemote['user-alpha'].people.find(p=>p.name==='同步失敗測試').beauty.skinHistory[0].photoFront.startsWith('data:image')")
            assert page.evaluate("window.__mockRemote['user-alpha'].interactions.filter(i=>i.type==='美容更新').length") == 1
            assert page.evaluate("window.__mockRemote['user-alpha'].beauty.profile.skinType") == "敏感性"
            page.click("#beauty-root [data-beauty-page=products]")
            page.click("#beauty-root [data-beauty-act=add][data-collection=products]")
            page.select_option("#beauty-dialog select[name=category]", label="精華液")
            page.fill("#beauty-dialog input[name=brand]", "人物專屬品牌")
            page.fill("#beauty-dialog input[name=name]", "人物專屬精華")
            page.fill("#beauty-dialog input[name=purpose]", "人物檔案測試")
            page.click("#beauty-dialog button[type=submit]")
            page.wait_for_function("window.__mockRemote['user-alpha'].people.find(p=>p.name==='同步失敗測試').beauty.products.length===1")
            page.click("#beauty-root [data-beauty-act=personal]")
            assert "本人私人檔案" in page.locator("#beauty-root .beauty-scope").inner_text()
            assert page.evaluate("window.LT.getBeauty().profile.skinType") == "敏感性"

            page.click("#beauty-root [data-beauty-page=issues]")
            page.click("#beauty-root [data-beauty-act=add][data-collection=issues]")
            page.select_option("#beauty-dialog select[name=problem]", label="痘痘")
            page.select_option("#beauty-dialog select[name=severity]", label="中等")
            page.select_option("#beauty-dialog select[name=progress]", label="改善中")
            page.fill("#beauty-dialog textarea[name=notes]", "下巴偶爾出現")
            page.click("#beauty-dialog button[type=submit]")
            page.wait_for_function("window.__mockRemote['user-alpha'].beauty.issues.length===1")
            page.click("#beauty-root [data-beauty-act=edit][data-collection=issues]")
            page.select_option("#beauty-dialog select[name=progress]", label="已改善")
            page.click("#beauty-dialog button[type=submit]")
            page.wait_for_function("window.__mockRemote['user-alpha'].beauty.issues[0].progress==='已改善'")

            # 同步失敗時保留美容表單；重試更新同一筆，不重複新增。
            page.evaluate("window.__mockFail=true")
            page.click("#beauty-root [data-beauty-act=add][data-collection=issues]")
            page.select_option("#beauty-dialog select[name=problem]", label="乾燥、脫皮")
            page.select_option("#beauty-dialog select[name=severity]", label="輕微")
            page.click("#beauty-dialog button[type=submit]")
            page.wait_for_function("document.querySelector('#beauty-dialog [data-form-status]').textContent.includes('simulated network unavailable')")
            assert page.locator("#beauty-dialog").evaluate("e=>e.open")
            page.evaluate("window.__mockFail=false")
            page.click("#beauty-dialog button[type=submit]")
            page.wait_for_function("!document.querySelector('#beauty-dialog') || !document.querySelector('#beauty-dialog').open")
            assert page.evaluate("window.__mockRemote['user-alpha'].beauty.issues.filter(x=>x.problem==='乾燥、脫皮').length") == 1
            remove_id = page.evaluate("window.__mockRemote['user-alpha'].beauty.issues.find(x=>x.problem==='乾燥、脫皮').id")
            page.once("dialog", lambda dialog: dialog.accept())
            page.locator(f"#beauty-root [data-beauty-act=delete][data-collection=issues][data-id='{remove_id}']").click()
            page.wait_for_function("window.__mockRemote['user-alpha'].beauty.issues.length===1")
            assert page.evaluate("window.__mockRemote['user-alpha'].tombstones.some(x=>x.kind==='beauty_issue')")

            page.click("#beauty-root [data-beauty-page=products]")
            page.click("#beauty-root [data-beauty-act=add][data-collection=products]")
            page.select_option("#beauty-dialog select[name=category]", label="精華液")
            page.fill("#beauty-dialog input[name=brand]", "測試品牌")
            page.fill("#beauty-dialog input[name=name]", "保濕精華")
            page.fill("#beauty-dialog input[name=purpose]", "保濕修護")
            page.fill("#beauty-dialog input[name=frequency]", "每日晚上")
            page.click("#beauty-dialog button[type=submit]")
            page.wait_for_function("window.__mockRemote['user-alpha'].beauty.products.length===1")

            page.click("#beauty-root [data-beauty-page=treatments]")
            page.click("#beauty-root [data-beauty-act=add][data-collection=treatments]")
            page.select_option("#beauty-dialog select[name=category]", label="保濕護理")
            page.fill("#beauty-dialog input[name=name]", "保濕護理測試")
            page.fill("#beauty-dialog input[name=clinic]", "測試美容室")
            page.fill("#beauty-dialog input[name=cost]", "1500")
            page.click("#beauty-dialog button[type=submit]")
            page.wait_for_function("window.__mockRemote['user-alpha'].beauty.treatments.length===1")

            png = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/pWQAAAAASUVORK5CYII=")
            for date, angle in [("2025-12-01", "front"), ("2026-12-01", "left")]:
                page.click("#beauty-root [data-beauty-page=photos]")
                page.click("#beauty-root [data-beauty-act=add][data-collection=photos]")
                page.fill("#beauty-dialog input[name=date]", date)
                page.select_option("#beauty-dialog select[name=angle]", angle)
                page.locator("#beauty-dialog input[data-image-field=photoDataUrl]").set_input_files({"name":"skin.png","mimeType":"image/png","buffer":png})
                page.wait_for_function("!document.querySelector('#beauty-dialog [data-preview-wrap=photoDataUrl]').hidden")
                page.fill("#beauty-dialog input[name=conditions]", "自然光、固定距離")
                page.click("#beauty-dialog button[type=submit]")
                page.wait_for_function(f"window.__mockRemote['user-alpha'].beauty.photos.length==={1 if angle == 'front' else 2}")
            page.wait_for_selector("#beauty-root .beauty-compare")
            page.select_option("#beauty-compare-a", label="2026/12/01 · 左側")
            page.select_option("#beauty-compare-b", label="2025/12/01 · 正面")
            page.click("#beauty-root [data-beauty-act=compare]")
            assert page.locator("#beauty-root .beauty-compare-grid figure").count() == 2
            page.click("#beauty-root [data-beauty-page=history]")
            assert page.locator("#beauty-root .beauty-timeline-item").count() >= 6
            # 美容資料匯出必須產生可列印 PDF 預覽，而非下載 JSON。
            assert page.get_by_role("button", name="匯出美容資料 PDF").count() == 1
            page.click("#beauty-root [data-beauty-act=export]")
            assert page.locator("#beauty-report-dialog").is_visible()
            page.wait_for_function("document.querySelector('#beauty-report-dialog iframe')&&document.querySelector('#beauty-report-dialog iframe').contentDocument.body&&document.querySelector('#beauty-report-dialog iframe').contentDocument.body.innerText.includes('美容與肌膚管理報告')")
            beauty_report = page.frame_locator("#beauty-report-dialog iframe")
            for expected in ["美容與肌膚管理報告", "測試品牌", "保濕護理測試", "自然光"]:
                assert expected in beauty_report.locator("body").inner_text(), expected
            beauty_html = page.locator("#beauty-report-dialog iframe").evaluate("f=>'<!doctype html>'+f.contentDocument.documentElement.outerHTML")
            beauty_pdf_page = page.context.new_page()
            beauty_pdf_page.set_content(beauty_html)
            assert beauty_pdf_page.pdf(path="/tmp/life-tree-beauty-report.pdf", format="A4", print_background=True).startswith(b"%PDF-")
            beauty_pdf_page.close()
            with page.expect_popup() as beauty_print_popup:
                beauty_report.get_by_role("button", name="列印／另存為 PDF").click()
            beauty_print_page = beauty_print_popup.value
            beauty_print_page.wait_for_load_state()
            assert "美容與肌膚管理報告" in beauty_print_page.locator("body").inner_text()
            beauty_print_page.evaluate("window.__printCalled=false;window.print=()=>{window.__printCalled=true}")
            beauty_print_page.get_by_role("button", name="列印／另存為 PDF").click()
            assert beauty_print_page.evaluate("window.__printCalled")
            beauty_print_page.close()
            page.click("#beauty-report-dialog [data-beauty-report-back]")
            assert page.locator("#beauty-report-dialog").is_hidden()
            page.set_viewport_size({"width": 390, "height": 844})
            assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")
            page.screenshot(path="/tmp/life-tree-beauty-mobile.png", full_page=True)
            page.set_viewport_size({"width": 1280, "height": 900})

            # 人物報告包含此人物各模組，不得匯入登入者本人私人美容檔案。
            page.click("[data-view=people]")
            page.locator(".person-card", has_text="同步失敗測試").click()
            assert page.locator('#drawer [data-act="export-pdf"]').count() == 1
            action_order = page.locator("#drawer .drawer-actions button").evaluate_all("els=>els.map(e=>e.dataset.act)")
            assert action_order.index("edit") < action_order.index("export-pdf") < action_order.index("delete")
            page.click('#drawer [data-act="export-pdf"]')
            assert page.locator("#person-report-dialog").is_visible()
            page.wait_for_function("document.querySelector('#person-report-frame')&&document.querySelector('#person-report-frame').contentDocument.body&&document.querySelector('#person-report-frame').contentDocument.body.innerText.includes('人物個人報告')")
            report_frame = page.frame_locator("#person-report-frame")
            report_text = report_frame.locator("body").inner_text()
            report_html = page.locator("#person-report-frame").evaluate("f=>'<!doctype html>'+f.contentDocument.documentElement.outerHTML")
            pdf_page = page.context.new_page()
            pdf_page.set_content(report_html)
            assert pdf_page.pdf(path="/tmp/life-tree-person-report.pdf", format="A4", print_background=True).startswith(b"%PDF-")
            pdf_page.close()
            for expected in ["人物個人報告", "同步失敗測試", "37 歲", "油性", "人物專屬品牌", "人物專屬精華", "體齡更新", "美容更新"]:
                assert expected in report_text, expected
            expected_age = page.evaluate("window.LT.ageFromBirthday('1990-01-01')")
            assert f"1990-01-01（{expected_age} 歲）" in report_text
            assert "敏感性" not in report_text  # 登入者本人私人膚質資料不可混入人物報告。
            assert "測試品牌" not in report_text  # 登入者本人私人產品不可混入人物報告。
            assert "保濕護理測試" not in report_text  # 登入者本人私人療程不可混入人物報告。
            assert page.locator("#person-report-frame").evaluate("f=>f.contentDocument.documentElement.scrollWidth<=f.clientWidth+1")
            with page.expect_popup() as person_print_popup:
                page.frame_locator("#person-report-frame").get_by_role("button", name="列印／另存為 PDF").click()
            person_print_page = person_print_popup.value
            person_print_page.wait_for_load_state()
            assert "人物個人報告" in person_print_page.locator("body").inner_text()
            person_print_page.evaluate("window.__printCalled=false;window.print=()=>{window.__printCalled=true}")
            person_print_page.get_by_role("button", name="列印／另存為 PDF").click()
            assert person_print_page.evaluate("window.__printCalled")
            person_print_page.close()
            page.click("#person-report-back")
            assert page.locator("#person-report-dialog").is_hidden()
            assert page.locator("#drawer").get_attribute("aria-hidden") == "false"

            # 完整 JSON 備份可下載並在另一個乾淨帳號匯入；無效檔案不得改動資料。
            page.click("#drawer-close")
            page.click("#btn-account")
            assert page.locator("#app-version").inner_text() == "V1.10"
            assert page.locator("#btn-settings").count() == 0
            assert page.locator("#sync-badge").evaluate("e=>{const r=e.getBoundingClientRect();return r.width>0&&r.left>=0&&r.right<=window.innerWidth}")
            assert '活動通知可另外啟用手機 Web Push' in page.locator('.reminder-settings').inner_text()
            assert page.locator('#tab-events').inner_text() == '活動通知'
            assert page.locator('#events-root').count() == 1
            event_test = page.evaluate("""() => {const p=window.LT.getState().people[0], e={id:'test-event-1',title:'完成活動測試',starts_at:'2026-12-19T12:30:00+08:00',participant_ids:[p.id],participant_names:[{id:p.id,name:p.name}],location:'測試餐廳',notes:'測試備註'};const first=window.LT.addCompletedEventInteractions(e),second=window.LT.addCompletedEventInteractions(e),rows=window.LT.interactionsOf(p.id).filter(i=>i.recordKind==='event'&&i.recordId===e.id);return {first,second,count:rows.length,type:rows[0]&&rows[0].type,topic:rows[0]&&rows[0].topic};}""")
            assert event_test == {"first": 1, "second": 0, "count": 1, "type": "活動", "topic": "完成活動：完成活動測試"}
            page.evaluate("async()=>await window.Sync.saveAndSync()")
            page.wait_for_function("window.__mockRemote['user-alpha'].interactions.some(i=>i.recordKind==='event'&&i.recordId==='test-event-1')")
            page.locator('#settings-form input[name="birthdayReminder"]').uncheck()
            page.locator('#settings-form input[name="quietReminder"]').uncheck()
            page.locator('#settings-form input[name="themeBrand"]').fill("#805ad5")
            page.locator('#settings-form input[name="themeBg"]').fill("#f2e8ff")
            page.locator('#settings-form input[name="themeSurface"]').fill("#fff9ff")
            page.locator('#settings-form input[name="themeAccent"]').fill("#c026d3")
            assert page.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--brand').trim()") == "#805ad5"
            page.click('#settings-form button[type="submit"]')
            page.wait_for_function("window.__mockRemote['user-alpha'].settings.theme.brand==='#805ad5'")
            assert page.evaluate("window.__mockRemote['user-alpha'].settings.birthdayReminder===false&&window.__mockRemote['user-alpha'].settings.quietReminder===false")
            page.click("#btn-account")
            assert page.locator('#settings-form input[name="themeBrand"]').input_value() == "#805ad5"
            with page.expect_download() as download_info:
                page.click("#btn-export")
            backup = download_info.value.path().read_text(encoding="utf-8")
            backup_data = json.loads(backup)
            assert backup_data["app"] == "life-tree" and backup_data["schemaVersion"] == 1
            assert len(backup_data["people"][0]["healthHistory"]) == 2
            assert backup_data["people"][0]["beauty"]["products"][0]["name"] == "人物專屬精華"
            merge_probe = page.evaluate("d=>{var newer=JSON.parse(JSON.stringify(d)),person=newer.people[0],product=person.beauty.products[0];person.updatedAt='2099-01-01T00:00:00Z';person.healthHistory=[];person.beauty.products=[];newer.tombstones.push({kind:'beauty_product',id:product.id,updatedAt:'2099-01-01T00:00:00Z'});var merged=window.LT.mergeSnapshots(newer,d),result=merged.people[0];return{history:result.healthHistory.length,products:result.beauty.products.length}}", backup_data)
            assert merge_probe == {"history": 2, "products": 0}
            c3 = browser.new_context(service_workers="block")
            c3.route("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2*", lambda route: route.fulfill(content_type="application/javascript", body=MOCK_SDK))
            c3.add_init_script("window.__mockRemote={};")
            p3 = c3.new_page()
            p3.goto(url, wait_until="domcontentloaded")
            p3.fill("#auth-form input[name=email]", "beta@example.test")
            p3.fill("#auth-form input[name=password]", "mock-password")
            p3.click("#btn-auth-submit")
            p3.wait_for_function("!document.querySelector('#app-shell').hidden")
            p3.click("#btn-account")
            p3.click("#btn-import")
            p3.locator("#import-file").set_input_files({"name":"broken.json","mimeType":"application/json","buffer":b'{bad json'})
            p3.wait_for_function("document.querySelector('#sync-status').textContent.includes('JSON 預覽失敗')")
            assert p3.evaluate("window.LT.getState().people.length") == 0
            p3.locator("#import-file").set_input_files({"name":"life-tree-backup.json","mimeType":"application/json","buffer":backup.encode('utf-8')})
            p3.wait_for_function("document.querySelector('#import-preview-dialog').open")
            assert p3.locator('#import-preview-dialog').is_visible()
            assert '新增 1 位人物' in p3.locator('#import-preview-summary').inner_text()
            p3.click('#btn-import-confirm')
            p3.wait_for_function("document.querySelector('#sync-status').textContent.includes('JSON 備份已合併匯入並同步完成')")
            assert p3.evaluate("window.LT.getState().people.length") == 1
            assert p3.evaluate("window.LT.getState().people[0].healthHistory.length") == 2
            assert p3.evaluate("window.LT.getState().people[0].beauty.products[0].name") == "人物專屬精華"
            assert p3.evaluate("window.LT.getState().beauty.profile.skinType") == "敏感性"
            assert p3.evaluate("window.LT.getState().settings.theme.brand") == "#805ad5"
            # 預覽同 ID 合併，並警告同名不同 ID；取消時資料不變。
            duplicate_backup = json.loads(backup)
            duplicate = json.loads(json.dumps(duplicate_backup["people"][0]))
            duplicate["id"] = "different-id-same-name"
            duplicate_backup["people"].append(duplicate)
            p3.locator("#import-file").set_input_files({"name":"duplicate.json","mimeType":"application/json","buffer":json.dumps(duplicate_backup).encode()})
            p3.wait_for_function("document.querySelector('#import-preview-dialog').open")
            assert p3.locator("#import-preview-dialog").is_visible()
            assert "同名但 ID 不同" in p3.locator("#import-duplicate-warning").inner_text()
            assert "同 ID 人物 1 位" in p3.locator("#import-preview-summary").inner_text()
            p3.click("[data-preview-close]")
            assert p3.evaluate("window.LT.getState().people.length") == 1
            # 回收桶可復原；永久清除保留刪除標記，避免同步復活。
            p3.evaluate("window.LT.removePerson(window.LT.getState().people[0].id)")
            p3.click("#btn-trash")
            assert p3.locator("#trash-list .trash-item").count() == 1
            p3.click("#trash-list [data-trash-restore]")
            p3.wait_for_function("window.__mockRemote['user-alpha'].people.length===1")
            assert p3.evaluate("window.LT.getState().people.length") == 1
            p3.click('[data-trash-close]')
            p3.evaluate("window.LT.removePerson(window.LT.getState().people[0].id)")
            p3.click("#btn-trash")
            p3.once("dialog", lambda dialog: dialog.accept())
            p3.click("#trash-list [data-trash-purge]")
            p3.wait_for_function("window.__mockRemote['user-alpha'].trash.some(x=>x.status==='purged')")
            assert p3.evaluate("window.LT.getState().people.length") == 0
            assert p3.evaluate("window.__mockRemote['user-alpha'].tombstones.some(x=>x.kind==='person')")
            # 從刪除前匯出的完整備份匯入，仍可復原備份資料。

            p3.locator("#import-file").set_input_files({"name":"life-tree-backup.json","mimeType":"application/json","buffer":backup.encode('utf-8')})
            p3.wait_for_function("document.querySelector('#import-preview-dialog').open")
            p3.click('#btn-import-confirm')
            p3.wait_for_function("document.querySelector('#sync-status').textContent.includes('JSON 備份已合併匯入並同步完成')")
            assert p3.evaluate("window.LT.getState().people.length") == 1
            assert p3.evaluate("window.LT.getState().interactions.length") >= 1
            assert p3.evaluate("window.LT.getState().people[0].healthHistory.length") == 2
            assert p3.evaluate("window.LT.getState().people[0].beauty.products[0].name") == "人物專屬精華"
            assert p3.evaluate("window.__mockRemote['user-alpha'].people.length") == 1
            c3.close()

            # 另一個瀏覽器（全新 localStorage）以同帳號讀取 mock 雲端快照。
            remote = page.evaluate("JSON.stringify(window.__mockRemote)")
            c2 = browser.new_context(service_workers="block", viewport={"width":390,"height":844})
            c2.route("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2*", lambda route: route.fulfill(content_type="application/javascript", body=MOCK_SDK))
            c2.add_init_script("window.__mockRemote=" + remote + ";")
            p2 = c2.new_page()
            p2.goto(url, wait_until="domcontentloaded")
            p2.fill("#auth-form input[name=email]", "alpha@example.test")
            p2.fill("#auth-form input[name=password]", "mock-password")
            p2.click("#btn-auth-submit")
            p2.wait_for_function("!document.querySelector('#app-shell').hidden")
            assert p2.locator("#sync-badge").evaluate("e=>{const r=e.getBoundingClientRect();return r.width>0&&r.left>=0&&r.right<=window.innerWidth}")
            assert p2.locator("#btn-settings").count() == 0
            assert p2.locator("#btn-account").evaluate("e=>{const r=e.getBoundingClientRect();return r.width>0&&r.right<=window.innerWidth}")
            assert p2.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--brand').trim()") == "#805ad5"
            p2.click("[data-view=people]")
            p2.wait_for_selector(".person-card")
            assert p2.locator(".person-card", has_text="同步失敗測試").count() == 1
            p2.click("[data-view=feed]")
            p2.click("[data-feed-section=beauty]")
            assert p2.evaluate("window.LT.getBeauty().photos.length") == 2
            assert p2.evaluate("window.LT.getBeauty().profile.skinType") == "敏感性"
            person_beauty = p2.evaluate("id=>window.LT.getBeauty(id).profile.skinType", person_id)
            assert person_beauty == "油性"
            assert p2.evaluate("Object.keys(localStorage).some(k=>k==='life-tree.v2:user-alpha')")
            p2.click("[data-view=events]")
            p2.wait_for_selector("#btn-event-add")
            p2.click("#btn-event-add")
            assert p2.locator('#event-form input[name="remindAtTime"]').is_visible()
            assert p2.locator('#event-form input[name="remindAtTime"]').is_enabled()
            p2.locator('#event-form input[name="title"]').fill("手機提醒欄位測試")
            p2.locator('#event-form input[name="startsAt"]').fill("2030-01-01T18:00")
            p2.locator('#event-form input[name="remindAtTime"]').fill("2030-01-01T19:00")
            p2.locator('#event-form button[type="submit"]').click()
            assert "不晚於活動開始" in p2.locator("#event-form-status").inner_text()
            assert p2.locator('#event-form input[name="remindAtTime"]').evaluate("e=>{const r=e.getBoundingClientRect();return r.width>0&&r.right<=window.innerWidth}")
            print("PASS: auth gate, sync retry, data privacy, 390px mobile header layout, custom reminder datetime validation, event UI, second-browser snapshot read")
            c1.close(); c2.close(); browser.close()
    finally:
        server.shutdown(); server.server_close()


if __name__ == "__main__":
    main()
