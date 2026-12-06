#!/usr/bin/env python3
"""
Traffico sintetico per la demo Luxe Fashion (GTM -> GA4 -> BigQuery).

Apre il sito in Chromium headless e simula sessioni realistiche: ogni sessione
ha un client_id nuovo (o di un utente di ritorno), sorgente/UTM, device,
scelta di consenso e un percorso nel funnel con abbandoni. Gli hit partono
davvero da GTM, quindi in GA4/BigQuery i dati sono uguali a quelli di utenti veri.

Setup (una volta):
    pip install playwright
    python -m playwright install chromium

Uso:
    python genera_traffico_sintetico.py                 # 100 sessioni, 4 in parallelo
    python genera_traffico_sintetico.py -n 20 --dry-run # prova senza inviare hit a Google
    python genera_traffico_sintetico.py -n 100 -c 6 --seed 42
"""
import argparse
import asyncio
import json
import random
import time
import uuid

from playwright.async_api import async_playwright

BASE_URL = "https://giancampo.github.io/ecommerce_web_app/"
CATEGORIES = ["new-arrivals", "men", "women", "accessories", "sale"]
PRODUCT_IDS = [str(100 + i) for i in range(40)]

# --- Sorgenti di traffico: (peso, utm dict o None, referer) ---------------------
SOURCES = [
    (30, None, "https://www.google.com/"),                                   # organic search
    (20, None, None),                                                        # direct
    (15, {"utm_source": "google", "utm_medium": "cpc", "utm_campaign": "brand_search"}, None),
    (8,  {"utm_source": "google", "utm_medium": "cpc", "utm_campaign": "pmax_fashion"}, None),
    (10, {"utm_source": "facebook", "utm_medium": "paid_social", "utm_campaign": "winter_sale",
          "utm_content": "carousel_a"}, "https://l.facebook.com/"),
    (5,  {"utm_source": "instagram", "utm_medium": "social", "utm_campaign": "influencer_dec"},
          "https://l.instagram.com/"),
    (7,  {"utm_source": "newsletter", "utm_medium": "email", "utm_campaign": "dec_week1"}, None),
    (3,  None, "https://www.bing.com/"),                                     # organic bing
    (2,  None, "https://www.vogue.it/"),                                     # referral
]

# --- Device: (peso, impostazioni contesto Playwright) ---------------------------
CHROME_VER = "131.0.0.0"
DEVICES = [
    (45, dict(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, device_scale_factor=3,
              user_agent="Mozilla/5.0 (iPhone; CPU iPhone OS 17_6 like Mac OS X) AppleWebKit/605.1.15 "
                         "(KHTML, like Gecko) Version/17.6 Mobile/15E148 Safari/604.1")),
    (15, dict(viewport={"width": 412, "height": 915}, is_mobile=True, has_touch=True, device_scale_factor=2.6,
              user_agent=f"Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 "
                         f"(KHTML, like Gecko) Chrome/{CHROME_VER} Mobile Safari/537.36")),
    (30, dict(viewport={"width": 1440, "height": 900},
              user_agent=f"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                         f"(KHTML, like Gecko) Chrome/{CHROME_VER} Safari/537.36")),
    (10, dict(viewport={"width": 1512, "height": 982},
              user_agent=f"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
                         f"(KHTML, like Gecko) Chrome/{CHROME_VER} Safari/537.36")),
]

# --- Consenso: (peso, bottone del banner) ---------------------------------------
CONSENT = [(75, "accept"), (15, "reject"), (10, "analytics_only")]

# --- Probabilità del funnel (condizionate al passo precedente) -------------------
P = dict(
    landing_pdp=0.25,       # atterra direttamente su una PDP (es. da campagna)
    browse_plp=0.75,        # dalla home va in una categoria
    view_pdp=0.80,          # apre almeno una PDP
    extra_pdp=0.35,         # guarda una seconda PDP (related)
    add_to_cart=0.40,
    second_add=0.25,
    view_cart=0.85,
    remove_item=0.10,
    begin_checkout=0.70,
    shipping=0.85,
    payment=0.80,
    purchase=0.85,
    contact_lead=0.06,      # invia il form contatti
    login=0.12,             # fa login (solo se non ha già user_id)
    returning=0.25,         # sessione di un utente già visto
)

FIRST = ["giulia", "marco", "sara", "luca", "anna", "paolo", "elena", "andrea", "chiara", "matteo"]


def pick(weighted):
    total = sum(w for w, *_ in weighted)
    r = random.uniform(0, total)
    for item in weighted:
        r -= item[0]
        if r <= 0:
            return item[1:] if len(item) > 2 else item[1]
    return weighted[-1][1:] if len(weighted[-1]) > 2 else weighted[-1][1]


def chance(p):
    return random.random() < p


async def think(a=1.5, b=6.0):
    """Pausa 'umana': dà tempo a GTM di inviare gli hit e genera engagement time."""
    await asyncio.sleep(random.uniform(a, b))


async def goto_link(page, href_part, base):
    """Clicca un link interno (mantiene page_referrer); se non è cliccabile, naviga."""
    loc = page.locator(f'a[href*="{href_part}"]').first
    try:
        if await loc.count() and await loc.is_visible():
            async with page.expect_navigation(timeout=15000):
                await loc.click(timeout=5000)
            return
    except Exception:
        pass
    await page.goto(base + href_part, wait_until="load")


async def handle_consent(page, choice):
    try:
        await page.wait_for_selector("#cmp-banner", timeout=4000)
    except Exception:
        return  # utente di ritorno: scelta già salvata
    await think(0.8, 2.5)
    if choice == "accept":
        await page.click("#cmp-accept")
    elif choice == "reject":
        await page.click("#cmp-reject")
    else:
        await page.uncheck("#cmp-marketing")
        await page.click("#cmp-save")


async def run_session(browser, idx, args, returning_pool, stats):
    returning = bool(returning_pool) and chance(P["returning"])
    if returning:
        state, device = random.choice(returning_pool)
    else:
        state, device = None, pick(DEVICES)

    ctx = await browser.new_context(
        **device, locale="it-IT", timezone_id="Europe/Rome", storage_state=state,
    )
    page = await ctx.new_page()
    page.on("dialog", lambda d: asyncio.ensure_future(d.accept()))
    if args.dry_run:
        await page.route("**/googletagmanager.com/**", lambda r: r.abort())
        await page.route("**/google-analytics.com/**", lambda r: r.abort())
    await page.route("**/placehold.co/**", lambda r: r.abort())  # immagini inutili

    base = args.base_url
    utm, referer = pick(SOURCES)
    land_pdp = chance(P["landing_pdp"]) and utm is not None
    path = f"pdp.html?id={random.choice(PRODUCT_IDS)}" if land_pdp else ""
    if utm:
        q = "&".join(f"{k}={v}" for k, v in utm.items())
        path += ("&" if "?" in path else "?") + q
    log = []
    try:
        await page.goto(base + path, referer=referer, wait_until="load")
        await handle_consent(page, pick(CONSENT))
        await think()

        # Login (crea user_id) per una parte degli utenti
        logged = await page.evaluate("!!localStorage.getItem('user_id')")
        if not logged and chance(P["login"]):
            await goto_link(page, "login.html", base)
            await think(1, 3)
            email = f"{random.choice(FIRST)}.{uuid.uuid4().hex[:6]}@example.com"
            await page.fill("#email", email)
            async with page.expect_navigation():
                await page.click("#login-form button[type=submit]")
            log.append("login")
            await think()

        # Lead dal form contatti
        if chance(P["contact_lead"]):
            await goto_link(page, "contact.html", base)
            await think(2, 5)
            await page.fill("input[name=name]", random.choice(FIRST).title())
            await page.fill("input[name=email]", f"{random.choice(FIRST)}{random.randint(1, 999)}@example.com")
            await page.fill("textarea[name=message]", "Vorrei info su taglie e resi.")
            async with page.expect_navigation():
                await page.click("#contact-form button[type=submit]")
            log.append("lead")
            await think()

        # Navigazione catalogo
        if not land_pdp:
            if chance(P["browse_plp"]):
                await goto_link(page, f"plp.html?cat={random.choice(CATEGORIES)}", base)
                log.append("plp")
                await think()
            if chance(P["view_pdp"]):
                cards = page.locator(".product-card")
                n = await cards.count()
                if n:
                    async with page.expect_navigation():
                        await cards.nth(random.randrange(n)).locator("h3").click()  # select_item
                    log.append("pdp")
                    await think()
        on_pdp = "pdp.html" in page.url

        if on_pdp and chance(P["extra_pdp"]):
            rel = page.locator("#related-grid .product-card")
            if await rel.count():
                async with page.expect_navigation():
                    await rel.nth(random.randrange(await rel.count())).locator("h3").click()
                log.append("pdp2")
                await think()

        # Carrello e checkout
        if on_pdp and chance(P["add_to_cart"]):
            await page.click("#add-to-cart-main")
            log.append("atc")
            await think(1, 3)
            if chance(P["second_add"]):
                await page.click("#add-to-cart-main")  # quantità 2
                await think(0.5, 1.5)
            if chance(P["view_cart"]):
                await goto_link(page, "cart.html", base)
                log.append("cart")
                await think()
                if chance(P["remove_item"]):
                    await page.locator("#cart-list button", has_text="Remove").first.click()
                    log.append("remove")
                    await think(1, 3)
                cart_len = await page.evaluate("JSON.parse(localStorage.getItem('cart')||'[]').length")
                if cart_len and chance(P["begin_checkout"]):
                    await goto_link(page, "checkout.html", base)
                    log.append("checkout")
                    await think(3, 8)
                    if chance(P["shipping"]):
                        await page.fill("#shipping-form input[name=fullname]", random.choice(FIRST).title() + " Rossi")
                        await page.fill("#shipping-form input[name=address]", f"Via Roma {random.randint(1, 200)}")
                        await page.locator("#shipping-form input[name=address]").blur()
                        log.append("shipping")
                        await think(2, 5)
                        if chance(P["payment"]):
                            await page.fill("#payment-form input[type=text]", "4111 1111 1111 1111")
                            await page.locator("#payment-form input[type=text]").blur()
                            log.append("payment")
                            await think(2, 5)
                            if chance(P["purchase"]):
                                await goto_link(page, "thank-you.html", base)
                                log.append("PURCHASE")
                                stats["purchases"] += 1
                                await think(3, 6)

        # Lascia tempo agli ultimi hit (user_engagement parte alla chiusura pagina)
        await think(1, 2)
        if not returning and len(returning_pool) < 40:
            returning_pool.append((await ctx.storage_state(), device))
        stats["ok"] += 1
    except Exception as e:  # una sessione fallita non ferma le altre
        stats["err"] += 1
        log.append(f"ERRORE: {type(e).__name__}: {str(e)[:80]}")
    finally:
        await ctx.close()

    src = (utm or {}).get("utm_source") or (referer.split("/")[2] if referer else "direct")
    tag = "ritorno" if returning else "nuovo"
    print(f"[{idx:>4}] {tag:<7} {src:<18} {' > '.join(log) or 'bounce'}", flush=True)


async def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("-n", "--sessions", type=int, default=100)
    ap.add_argument("-c", "--concurrency", type=int, default=4)
    ap.add_argument("--base-url", default=BASE_URL)
    ap.add_argument("--seed", type=int)
    ap.add_argument("--dry-run", action="store_true", help="blocca GTM/GA4: prova i flussi senza inviare dati")
    ap.add_argument("--headed", action="store_true", help="mostra il browser")
    args = ap.parse_args()
    if not args.base_url.endswith("/"):
        args.base_url += "/"
    if args.seed is not None:
        random.seed(args.seed)

    stats = {"ok": 0, "err": 0, "purchases": 0}
    returning_pool = []
    sem = asyncio.Semaphore(args.concurrency)
    t0 = time.time()

    async with async_playwright() as pw:
        browser = await pw.chromium.launch(headless=not args.headed)

        async def worker(i):
            async with sem:
                await asyncio.sleep(random.uniform(0, 3))  # sfalsa le partenze
                await run_session(browser, i, args, returning_pool, stats)

        await asyncio.gather(*(worker(i) for i in range(1, args.sessions + 1)))
        await browser.close()

    print(json.dumps({**stats, "minuti": round((time.time() - t0) / 60, 1),
                      "dry_run": args.dry_run}, ensure_ascii=False))


if __name__ == "__main__":
    asyncio.run(main())
