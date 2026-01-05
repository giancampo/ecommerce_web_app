import { categories, products } from './data.js';

// --- DataLayer Utils ---
const pushEvent = (event_name, data = {}) => {
    window.dataLayer = window.dataLayer || [];
    const payload = { event: event_name, ...data };

    // Auth check for all events
    const userId = localStorage.getItem('user_id');
    if (userId) {
        payload.user_id = userId;
    }

    window.dataLayer.push(payload);
    console.log('DL Push:', payload);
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
    pushEvent('add_to_cart', {
        ecommerce: {
            currency: 'USD',
            value: product.price,
            items: [product]
        }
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
    pushEvent('remove_from_cart', {
        ecommerce: {
            currency: 'USD',
            value: item.price * item.quantity,
            items: [item]
        }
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
        </ul>
        <div class="nav-icons">
            <a href="cart.html">Cart <span id="cart-count">(0)</span></a>
        </div>
    `;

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
    pushEvent('select_item', {
        item_list_name: listName,
        items: [p]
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
    if (path.endsWith('index.html') || path === '/') {
        const featured = products.slice(0, 8); // Just grab first 8 as featured
        const container = document.getElementById('featured-products');
        if (container) {
            container.innerHTML = featured.map(p => renderProductCard(p, 'Featured Home')).join('');

            // View Item List Event
            pushEvent('view_item_list', {
                item_list_name: 'Featured Home',
                items: featured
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
            pushEvent('view_item_list', {
                item_list_name: category.name,
                items: filtered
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
            pushEvent('view_item', {
                currency: 'USD',
                value: p.price,
                items: [p]
            });

            // Related
            const related = products.filter(x => p.related_ids.includes(x.item_id));
            const container = document.getElementById('related-grid');
            if (container) {
                container.innerHTML = related.map(rp => renderProductCard(rp, 'Related Products')).join('');

                pushEvent('view_item_list', {
                    item_list_name: 'Related Products',
                    items: related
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
        pushEvent('begin_checkout', {
            ecommerce: {
                currency: 'USD',
                value: cart.reduce((s, i) => s + (i.price * i.quantity), 0),
                items: cart
            }
        });

        // Mock forms
        document.getElementById('shipping-form')?.addEventListener('change', () => {
            pushEvent('add_shipping_info', {
                ecommerce: { items: cart }
            });
        });
        document.getElementById('payment-form')?.addEventListener('change', () => {
            pushEvent('add_payment_info', {
                ecommerce: { items: cart, payment_type: 'Credit Card' }
            });
        });
    }

    // THANK YOU / PURCHASE
    if (path.includes('thank-you.html')) {
        const cart = getCart(); // In real app, this comes from backend or preserved state
        if (cart.length > 0) {
            pushEvent('purchase', {
                transaction_id: 'T_' + Math.floor(Math.random() * 100000),
                value: cart.reduce((s, i) => s + (i.price * i.quantity), 0),
                currency: 'USD',
                items: cart
            });
            // Clear cart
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
            const formData = new FormData(contactForm);
            localStorage.setItem('last_lead_email', formData.get('email'));
            window.location.href = 'contact-success.html';
        });
    }

    // CONTACT SUCCESS
    if (path.includes('contact-success.html')) {
        pushEvent('generate_lead', {
            email: localStorage.getItem('last_lead_email')
        });
    }

    // LOGIN
    const loginForm = document.getElementById('login-form');
    if (loginForm) {
        loginForm.addEventListener('submit', (e) => {
            e.preventDefault();
            const email = document.getElementById('email').value;
            login(email);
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
            pushEvent('refund', {
                transaction_id: 'REF_' + Math.floor(Math.random() * 1000),
                value: 50 // Mock
            });
            alert('Refund requested (mock event sent)');
        });
    }
};

const renderCart = () => {
    const list = document.getElementById('cart-list');
    const totalEl = document.getElementById('cart-total');
    if (!list) return;

    const cart = getCart();

    pushEvent('view_cart', {
        ecommerce: {
            currency: 'USD',
            value: cart.reduce((s, i) => s + (i.price * i.quantity), 0),
            items: cart
        }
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
