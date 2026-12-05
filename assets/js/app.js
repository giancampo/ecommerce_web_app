import { categories, products } from './data.js';

// --- DataLayer Utils ---
const CURRENCY = 'USD';

// Unique id per event: lets sGTM / Meta CAPI deduplicate browser vs server hits
const newEventId = () =>
    (crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(36).slice(2));

// Only GA4 item fields go into the dataLayer (no image/description/related_ids)
const toItem = (p, extra = {}) => ({
    item_id: p.item_id,
    item_name: p.item_name,
    item_brand: p.item_brand,
    item_category: p.item_category,
    price: p.price,
    quantity: p.quantity || 1,
    ...extra
});

const toListItems = (list, listName) =>
    list.map((p, idx) => toItem(p, { index: idx, item_list_name: listName }));

const cartValue = (cart) =>
    Math.round(cart.reduce((s, i) => s + i.price * i.quantity, 0) * 100) / 100;

const pushEvent = (event_name, data = {}) => {
    window.dataLayer = window.dataLayer || [];
    const payload = { event: event_name, event_id: newEventId(), ...data };

    // Auth check for all events
    const userId = localStorage.getItem('user_id');
    if (userId) {
        payload.user_id = userId;
    }

    // Clear the previous ecommerce object so values don't merge between pushes
    if (payload.ecommerce) {
        window.dataLayer.push({ ecommerce: null });
    }

    window.dataLayer.push(payload);
    console.log('DL Push:', payload);
};

// All ecommerce events share the same shape: { ecommerce: { currency, value, items, ... } }
const pushEcommerce = (event_name, ecommerce) =>
    pushEvent(event_name, { ecommerce: { currency: CURRENCY, ...ecommerce } });

// SHA-256 (hex) for Enhanced Conversions / CAPI: never push raw PII
const sha256 = async (value) => {
    const normalized = String(value || '').trim().toLowerCase();
    if (!normalized || !crypto.subtle) return undefined;
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(normalized));
    return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
};

// --- Cart Logic ---
const getCart = () => JSON.parse(localStorage.getItem('cart') || '[]');
const saveCart = (cart) => localStorage.setItem('cart', JSON.stringify(cart));

const addToCart = (product) => {
    let cart = getCart();
    const existing = cart.find(i => i.item_id === product.item_id);
    if (existing) {
        existing.quantity += 1;
    } else {
        cart.push({ ...product, quantity: 1 });
    }
    saveCart(cart);

    // DL Event
    pushEcommerce('add_to_cart', {
        value: product.price,
        items: [toItem(product, { quantity: 1 })]
    });

    updateCartIcon();
    alert('Added to cart!');
};

const removeFromCart = (itemId) => {
    let cart = getCart();
    const item = cart.find(i => i.item_id === itemId);
    if (!item) return;

    cart = cart.filter(i => i.item_id !== itemId);
    saveCart(cart);

    // DL Event
    pushEcommerce('remove_from_cart', {
        value: item.price * item.quantity,
        items: [toItem(item)]
    });

    renderCart(); // Re-render if on cart page
    updateCartIcon();
};

const updateCartIcon = () => {
    const count = getCart().reduce((sum, i) => sum + i.quantity, 0);
    const badge = document.getElementById('cart-count');
    if (badge) badge.innerText = `(${count})`;
};

// --- Auth Mock ---
const login = (email) => {
    const uid = 'USER_' + Math.random().toString(36).substr(2, 9).toUpperCase();
    localStorage.setItem('user_email', email);
    localStorage.setItem('user_id', uid);
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push({ user_id: uid });
    return uid;
};

const logout = () => {
    localStorage.removeItem('user_email');
    localStorage.removeItem('user_id');
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push({ user_id: null });
};

// --- Renderers ---
const renderNav = () => {
    const nav = document.getElementById('main-nav');
    if (!nav) return;

    // Dynamically add PLP links
    const plpLinks = categories.map(c => `<li><a href="plp.html?cat=${c.id}">${c.name}</a></li>`).join('');

    const isLoggedIn = !!localStorage.getItem('user_id');
    const accountLink = isLoggedIn
        ? `<li><a href="account.html">Account</a></li><li><a href="#" id="logout-btn">Logout</a></li>`
        : `<li><a href="login.html">Login</a></li>`;

    nav.innerHTML = `
        <div class="logo"><a href="index.html" class="logo">LUXE FASHION</a></div>
        <ul class="nav-links">
            ${plpLinks}
            <li><a href="contact.html">Contact</a></li>
            ${accountLink}
            <li><a href="#" id="cookie-settings">Cookie settings</a></li>
        </ul>
        <div class="nav-icons">
            <a href="cart.html">Cart <span id="cart-count">(0)</span></a>
        </div>
    `;

    document.getElementById('cookie-settings')?.addEventListener('click', (e) => {
        e.preventDefault();
        window.openConsentBanner?.();
    });

    document.getElementById('logout-btn')?.addEventListener('click', (e) => {
        e.preventDefault();
        logout();
        window.location.href = 'index.html';
    });

    updateCartIcon();
};

const renderProductCard = (p, listName) => `
    <div class="product-card" onclick="location.href='pdp.html?id=${p.item_id}'" data-id="${p.item_id}">
        <img src="${p.image}" alt="${p.item_name}" />
        <h3>${p.item_name}</h3>
        <p class="price">$${p.price}</p>
        <button class="btn btn-add" data-id="${p.item_id}" onclick="event.stopPropagation(); window.handleAddToCart('${p.item_id}')">Add to Cart</button>
    </div>
`;

// Helper for 'select_item' DL event on click
const handleProductClick = (p, listName) => {
    pushEcommerce('select_item', {
        item_list_name: listName,
        items: [toItem(p, { item_list_name: listName })]
    });
};

// Global exports for inline HTML calls
window.handleAddToCart = (id) => {
    const p = products.find(x => x.item_id === id);
    if (p) addToCart(p);
};

window.handleRemoveFromCart = removeFromCart;

// --- Page Specific inits ---
const init = () => {
    renderNav();

    const path = window.location.pathname;
    const params = new URLSearchParams(window.location.search);

    // HOMEPAGE
    // Detect by element, not path: on GitHub Pages the home is /ecommerce_web_app/
    if (document.getElementById('featured-products')) {
        const featured = products.slice(0, 8); // Just grab first 8 as featured
        const container = document.getElementById('featured-products');
        if (container) {
            container.innerHTML = featured.map(p => renderProductCard(p, 'Featured Home')).join('');

            // View Item List Event
            pushEcommerce('view_item_list', {
                item_list_name: 'Featured Home',
                items: toListItems(featured, 'Featured Home')
            });

            // Bind click for select_item
            container.querySelectorAll('.product-card').forEach((el, idx) => {
                el.addEventListener('click', () => handleProductClick(featured[idx], 'Featured Home'));
            });
        }
    }

    // PLP
    if (path.includes('plp.html')) {
        const catId = params.get('cat');
        const category = categories.find(c => c.id === catId);
        if (category) {
            document.getElementById('category-title').innerText = category.title;
            const filtered = products.filter(p => p.item_category === category.name);
            const container = document.getElementById('plp-grid');
            container.innerHTML = filtered.map(p => renderProductCard(p, category.name)).join('');

            // View Item List Event
            pushEcommerce('view_item_list', {
                item_list_name: category.name,
                items: toListItems(filtered, category.name)
            });

            // Bind click for select_item
            container.querySelectorAll('.product-card').forEach((el, idx) => {
                el.addEventListener('click', () => handleProductClick(filtered[idx], category.name));
            });
        }
    }

    // PDP
    if (path.includes('pdp.html')) {
        const id = params.get('id');
        const p = products.find(x => x.item_id === id);
        if (p) {
            document.title = p.item_name + ' | Luxe';
            document.getElementById('pdp-img').src = p.image;
            document.getElementById('pdp-title').innerText = p.item_name;
            document.getElementById('pdp-price').innerText = '$' + p.price;
            document.getElementById('pdp-desc').innerText = p.description;

            document.getElementById('add-to-cart-main').addEventListener('click', () => {
                addToCart(p);
            });

            // View Item Event
            pushEcommerce('view_item', {
                value: p.price,
                items: [toItem(p)]
            });

            // Related
            const related = products.filter(x => p.related_ids.includes(x.item_id));
            const container = document.getElementById('related-grid');
            if (container) {
                container.innerHTML = related.map(rp => renderProductCard(rp, 'Related Products')).join('');

                pushEcommerce('view_item_list', {
                    item_list_name: 'Related Products',
                    items: toListItems(related, 'Related Products')
                });

                container.querySelectorAll('.product-card').forEach((el, idx) => {
                    el.addEventListener('click', () => handleProductClick(related[idx], 'Related Products'));
                });
            }
        }
    }

    // CART
    if (path.includes('cart.html')) {
        renderCart();
    }

    // CHECKOUT
    if (path.includes('checkout.html')) {
        const cart = getCart();
        const items = cart.map(i => toItem(i));
        const value = cartValue(cart);
        pushEcommerce('begin_checkout', { value, items });

        // Mock forms: fire each step once, not on every field change
        document.getElementById('shipping-form')?.addEventListener('change', () => {
            pushEcommerce('add_shipping_info', { value, items, shipping_tier: 'Standard' });
        }, { once: true });
        document.getElementById('payment-form')?.addEventListener('change', () => {
            pushEcommerce('add_payment_info', { value, items, payment_type: 'Credit Card' });
        }, { once: true });
    }

    // THANK YOU / PURCHASE
    if (path.includes('thank-you.html')) {
        const cart = getCart(); // In real app, this comes from backend or preserved state
        if (cart.length > 0) {
            // Unique, non-colliding order id (was T_ + random 0-99999)
            const transactionId = 'T_' + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 6).toUpperCase();
            pushEcommerce('purchase', {
                transaction_id: transactionId,
                value: cartValue(cart),
                tax: 0,
                shipping: 0,
                items: cart.map(i => toItem(i))
            });
            // Keep the last order for the refund demo, then clear the cart
            // (clearing also prevents a duplicate purchase on page reload)
            localStorage.setItem('last_order', JSON.stringify({ transaction_id: transactionId, value: cartValue(cart) }));
            localStorage.setItem('cart', '[]');
            updateCartIcon();
        }
    }

    // CONTACT
    const contactForm = document.getElementById('contact-form');
    if (contactForm) {
        contactForm.addEventListener('submit', (e) => {
            e.preventDefault();
            // Store email implies we assume it "sends"
            // Store only the SHA-256 hash: raw email must never reach the dataLayer / GA4
            const formData = new FormData(contactForm);
            sha256(formData.get('email')).then((hash) => {
                if (hash) sessionStorage.setItem('lead_email_sha256', hash);
                window.location.href = 'contact-success.html';
            });
        });
    }

    // CONTACT SUCCESS
    if (path.includes('contact-success.html')) {
        // Hashed email kept in a separate user_data object, for Enhanced Conversions /
        // Meta CAPI only: do NOT map it to GA4 event parameters
        const hash = sessionStorage.getItem('lead_email_sha256');
        if (hash) {
            pushEvent('generate_lead', {
                lead_source: 'contact_form',
                user_data: { sha256_email_address: hash }
            });
            sessionStorage.removeItem('lead_email_sha256'); // no duplicate on reload
        }
    }

    // LOGIN
    const loginForm = document.getElementById('login-form');
    if (loginForm) {
        loginForm.addEventListener('submit', (e) => {
            e.preventDefault();
            const email = document.getElementById('email').value;
            login(email);
            pushEvent('login', { method: 'email' });
            window.location.href = 'account.html';
        });
    }

    // ACCOUNT
    if (path.includes('account.html')) {
        if (!localStorage.getItem('user_id')) {
            window.location.href = 'login.html';
        }
        document.getElementById('user-email-display').innerText = localStorage.getItem('user_email');

        document.getElementById('refund-btn')?.addEventListener('click', () => {
            // A refund must reference the original transaction_id to net out revenue
            const lastOrder = JSON.parse(localStorage.getItem('last_order') || 'null');
            if (!lastOrder) {
                alert('No order to refund yet: complete a purchase first.');
                return;
            }
            pushEcommerce('refund', {
                transaction_id: lastOrder.transaction_id,
                value: lastOrder.value
            });
            localStorage.removeItem('last_order');
            alert('Refund requested (mock event sent)');
        });
    }
};

const renderCart = () => {
    const list = document.getElementById('cart-list');
    const totalEl = document.getElementById('cart-total');
    if (!list) return;

    const cart = getCart();

    pushEcommerce('view_cart', {
        value: cartValue(cart),
        items: cart.map(i => toItem(i))
    });

    if (cart.length === 0) {
        list.innerHTML = '<tr><td colspan="4">Your cart is empty</td></tr>';
        totalEl.innerText = '0.00';
        return;
    }

    list.innerHTML = cart.map(item => `
        <tr>
            <td>${item.item_name}</td>
            <td>$${item.price}</td>
            <td>
                ${item.quantity} 
                <button onclick="window.handleAddToCart('${item.item_id}')">+</button>
            </td>
            <td><button onclick="window.handleRemoveFromCart('${item.item_id}')">Remove</button></td>
        </tr>
    `).join('');

    const total = cart.reduce((sum, item) => sum + (item.price * item.quantity), 0);
    totalEl.innerText = total.toFixed(2);
};

document.addEventListener('DOMContentLoaded', init);
