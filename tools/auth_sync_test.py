"""以 mock Supabase 驗證登入門禁、同步失敗保留與雙瀏覽器載入。
實際 Supabase RLS/帳號驗收仍需在 Supabase Dashboard 完成。
用法：python3 tools/auth_sync_test.py
"""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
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

            # 模擬遠端失敗：本機先保存，表單保持開啟；重試不會建立重複人物。
            page.evaluate("window.__mockFail=true")
            page.click("#btn-add-person")
            page.fill("#person-form input[name=name]", "同步失敗測試")
            page.click("#person-form button[type=submit]")
            page.wait_for_function("document.querySelector('#person-sync-status').textContent.includes('simulated network unavailable')")
            assert page.locator("#person-dialog").evaluate("e=>e.open")
            page.evaluate("window.__mockFail=false")
            page.click("#person-form button[type=submit]")
            page.wait_for_function("!document.querySelector('#person-dialog').open")
            assert page.evaluate("window.__mockRemote['user-alpha'].people.filter(p=>p.name==='同步失敗測試').length") == 1

            # 聊天分析先提議而不直接改寫。
            page.click("[data-view=feed]")
            page.click("#btn-add-interaction")
            page.fill("#interaction-transcript", "老家在高雄，最想去北海道，喜歡吃壽司。")
            page.click("#btn-analyze-chat")
            page.wait_for_selector("#analysis-proposals .proposal")
            assert page.locator("#analysis-proposals .proposal").count() >= 2
            page.locator("#interaction-dialog button[data-close]").first.click()

            # 另一個瀏覽器（全新 localStorage）以同帳號讀取 mock 雲端快照。
            remote = page.evaluate("JSON.stringify(window.__mockRemote)")
            c2 = browser.new_context(service_workers="block")
            c2.route("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2*", lambda route: route.fulfill(content_type="application/javascript", body=MOCK_SDK))
            c2.add_init_script("window.__mockRemote=" + remote + ";")
            p2 = c2.new_page()
            p2.goto(url, wait_until="domcontentloaded")
            p2.fill("#auth-form input[name=email]", "alpha@example.test")
            p2.fill("#auth-form input[name=password]", "mock-password")
            p2.click("#btn-auth-submit")
            p2.wait_for_function("!document.querySelector('#app-shell').hidden")
            p2.click("[data-view=people]")
            p2.wait_for_selector(".person-card")
            assert p2.locator(".person-card", has_text="同步失敗測試").count() == 1
            assert p2.evaluate("Object.keys(localStorage).some(k=>k==='life-tree.v2:user-alpha')")
            print("PASS: auth gate, local-first failure retention, retry without duplicate, analysis proposals, second-browser snapshot read")
            c1.close(); c2.close(); browser.close()
    finally:
        server.shutdown(); server.server_close()


if __name__ == "__main__":
    main()
