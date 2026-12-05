/*
 * Consent Mode v2 + GTM loader + minimal CMP banner.
 * Loaded as a classic (blocking) script in <head>, BEFORE any other tag,
 * so the consent default is in the dataLayer before GTM evaluates anything.
 */
(function () {
    // >>> Set your container ID here (single place for all pages) <<<
    var GTM_ID = 'GTM-M7NK83KC';
    var CONSENT_KEY = 'consent_v1';

    window.dataLayer = window.dataLayer || [];
    function gtag() { window.dataLayer.push(arguments); }
    window.gtag = gtag;

    // 1. Default: everything denied (EU), wait for the CMP up to 500 ms
    gtag('consent', 'default', {
        ad_storage: 'denied',
        ad_user_data: 'denied',
        ad_personalization: 'denied',
        analytics_storage: 'denied',
        functionality_storage: 'granted',
        security_storage: 'granted',
        wait_for_update: 500
    });
    gtag('set', 'ads_data_redaction', true);
    gtag('set', 'url_passthrough', true);

    // 2. Returning visitor: re-apply the stored choice before GTM loads
    var stored = null;
    try { stored = JSON.parse(localStorage.getItem(CONSENT_KEY)); } catch (e) { stored = null; }

    function toConsentState(choice) {
        var a = choice.analytics ? 'granted' : 'denied';
        var m = choice.marketing ? 'granted' : 'denied';
        return { analytics_storage: a, ad_storage: m, ad_user_data: m, ad_personalization: m };
    }

    if (stored) {
        gtag('consent', 'update', toConsentState(stored));
    }

    // 3. Logged-in user: expose user_id before GTM loads, so the Google tag
    //    (fired on Initialization) can read it on every page
    var uid = null;
    try { uid = localStorage.getItem('user_id'); } catch (e) { uid = null; }
    if (uid) window.dataLayer.push({ user_id: uid });

    // 4. Load GTM
    (function (w, d, s, l, i) {
        w[l] = w[l] || []; w[l].push({ 'gtm.start': new Date().getTime(), event: 'gtm.js' });
        var f = d.getElementsByTagName(s)[0], j = d.createElement(s), dl = l != 'dataLayer' ? '&l=' + l : '';
        j.async = true; j.src = 'https://www.googletagmanager.com/gtm.js?id=' + i + dl; f.parentNode.insertBefore(j, f);
    })(window, document, 'script', 'dataLayer', GTM_ID);

    // 5. CMP banner
    function saveChoice(choice) {
        try { localStorage.setItem(CONSENT_KEY, JSON.stringify(choice)); } catch (e) { /* ignore */ }
        gtag('consent', 'update', toConsentState(choice));
        // Custom event so GTM can (re)fire tags right after the choice
        window.dataLayer.push({
            event: 'consent_update',
            consent_analytics: choice.analytics,
            consent_marketing: choice.marketing
        });
        var b = document.getElementById('cmp-banner');
        if (b) b.remove();
    }

    function renderBanner() {
        if (document.getElementById('cmp-banner')) return;
        var el = document.createElement('div');
        el.id = 'cmp-banner';
        el.setAttribute('role', 'dialog');
        el.setAttribute('aria-label', 'Cookie consent');
        el.innerHTML =
            '<p>We use cookies for analytics and marketing. Demo site: no real data is collected.</p>' +
            '<label><input type="checkbox" id="cmp-analytics" checked> Analytics</label>' +
            '<label><input type="checkbox" id="cmp-marketing" checked> Marketing</label>' +
            '<div class="cmp-actions">' +
            '<button type="button" class="btn" id="cmp-reject">Reject all</button>' +
            '<button type="button" class="btn" id="cmp-save">Save choice</button>' +
            '<button type="button" class="btn" id="cmp-accept">Accept all</button>' +
            '</div>';
        document.body.appendChild(el);
        document.getElementById('cmp-accept').onclick = function () { saveChoice({ analytics: true, marketing: true }); };
        document.getElementById('cmp-reject').onclick = function () { saveChoice({ analytics: false, marketing: false }); };
        document.getElementById('cmp-save').onclick = function () {
            saveChoice({
                analytics: document.getElementById('cmp-analytics').checked,
                marketing: document.getElementById('cmp-marketing').checked
            });
        };
    }

    // Lets the nav "Cookie settings" link reopen the banner
    window.openConsentBanner = renderBanner;

    document.addEventListener('DOMContentLoaded', function () {
        if (!stored) renderBanner();
    });
})();
