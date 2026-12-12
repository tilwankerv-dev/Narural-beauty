const API = 'http://localhost:4000';
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[char]));
const FALLBACK_IMAGE = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800"><rect width="800" height="800" fill="#e9e4da"/></svg>');
let products = [];
let categories = [];
let currentUser = null;
let activeCategory = 'all';
let toastTimer;
const cart = new Map();
let latestQuote = null;
let couponCode = '';
let quoteRequest = 0;
let continueAfterLogin = false;
let pendingPayOrderId = new URLSearchParams(window.location.search).get('pay');
const grid = document.querySelector('#product-grid');
const detail = document.querySelector('#product-detail');
const drawer = document.querySelector('.cart-drawer');
const overlay = document.querySelector('#overlay');
const money = value => '₹' + Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });

async function api(path, options = {}) {
  const response = await fetch(API + path, { credentials: 'include', ...options });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Something went wrong. Please try again.');
  return data;
}

async function loadProducts() {
  try {
    const [categoryItems, items] = await Promise.all([api('/api/categories'), api('/api/products')]);
    categories = categoryItems;
    renderCategoryTabs();
    const names = new Map(categories.map(category => [String(category.id), category.name]));
    products = items.map(product => ({
      id: product.id,
      slug: product.slug,
      name: product.name,
      description: product.description,
      ingredients: product.ingredients,
      categoryId: String(product.category_id),
      category: names.get(String(product.category_id)) || '',
      basePrice: Number(product.base_price),
      price: Number(product.price),
      stock: Number(product.stock),
      onSale: product.on_sale,
      tag: product.stock <= 0 ? 'SOLD OUT' : (product.on_sale ? 'SALE' : 'NEW'),
      rating: 'New',
      image: product.image_url || FALLBACK_IMAGE,
      tone: names.get(product.category_id) || ''
    }));
  } catch {
    products = [];
    showToast('Could not load products. Please try again.');
  }
  renderProducts();
}

function renderCategoryTabs() {
  const tabs = document.querySelector('.category-tabs');
  tabs.replaceChildren();
  const allButton = document.createElement('button');
  allButton.type = 'button';
  allButton.className = 'category-tab active';
  allButton.dataset.category = 'all';
  allButton.textContent = 'All products';
  tabs.append(allButton);
  categories.forEach(category => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'category-tab';
    button.dataset.category = String(category.id);
    button.textContent = category.name;
    tabs.append(button);
  });
}

function productCard(product) {
  return `<article class="product-card" data-product-slug="${esc(product.slug)}" tabindex="0" aria-label="View ${esc(product.name)}">
    <div class="product-image-wrap"><img class="product-image" src="${esc(product.image)}" alt="${esc(product.name)}" loading="lazy"><span class="badge">${esc(product.tag)}</span><button class="quick-add" data-add="${Number(product.id)}">Add to bag <span>＋</span></button></div>
    <div class="product-info"><div><div class="product-title">${esc(product.name)}</div><div class="product-category">${esc(product.tone)}</div><div class="product-rating"><span>★</span>${esc(product.rating)}</div></div><div class="product-price">${product.onSale ? `<del>${money(product.basePrice)}</del> ` : ''}${money(product.price)}</div></div>
  </article>`;
}

function renderProducts() {
  const list = products.filter(product => activeCategory === 'all' || product.categoryId === activeCategory);
  const sort = document.querySelector('#sort-select').value;
  if (sort === 'price-low') list.sort((a, b) => a.price - b.price);
  if (sort === 'price-high') list.sort((a, b) => b.price - a.price);
  grid.innerHTML = list.map(productCard).join('');
  if (!list.length && activeCategory !== 'all') {
    const message = document.createElement('p');
    message.textContent = 'No products in this category yet.';
    grid.append(message);
  }
}

async function openProduct(slug) {
  try {
    const product = await api('/api/products/' + encodeURIComponent(slug));
    detail.innerHTML = `<button class="product-back" type="button">← Back to products</button><div class="product-detail-layout"><img class="product-detail-image" src="${esc(product.image_url || FALLBACK_IMAGE)}" alt="${esc(product.name)}"><div class="product-detail-copy"><p class="eyebrow">${esc(product.stock > 0 ? 'A CLARY FAVOURITE' : 'CURRENTLY UNAVAILABLE')}</p><h2>${esc(product.name)}</h2><p class="product-detail-price">${money(product.price)}</p><p class="product-description">${esc(product.description || 'Details coming soon.')}</p><h3>Ingredients</h3><p class="product-description">${esc(product.ingredients || 'Ingredients details coming soon.')}</p><p class="stock-message">${product.stock > 0 ? `${Number(product.stock)} in stock` : 'Sold out'}</p><button class="button button-dark detail-add" data-add="${Number(product.id)}" ${product.stock <= 0 ? 'disabled' : ''}>${product.stock > 0 ? 'Add to bag' : 'Sold out'}</button></div></div>`;
    grid.hidden = true;
    detail.hidden = false;
    document.querySelector('.shop-toolbar').hidden = true;
    detail.querySelector('.product-back').addEventListener('click', closeProduct);
  } catch (error) {
    showToast(error.message);
  }
}

function closeProduct() {
  detail.hidden = true;
  detail.innerHTML = '';
  grid.hidden = false;
  document.querySelector('.shop-toolbar').hidden = false;
}

function updateCart() {
  const entries = [...cart.entries()].map(([id, qty]) => ({ product: products.find(product => Number(product.id) === id), qty })).filter(entry => entry.product);
  const count = entries.reduce((sum, entry) => sum + entry.qty, 0);
  document.querySelector('.cart-count').textContent = count;
  document.querySelector('.drawer-count').textContent = `(${count})`;
  document.querySelector('.cart-items').innerHTML = entries.map(({ product, qty }) => `<div class="cart-item"><img src="${esc(product.image)}" alt="${esc(product.name)}"><div><h3>${esc(product.name)}</h3><small>${esc(product.tone)}</small><div class="quantity"><button data-qty="${Number(product.id)}" data-delta="-1" aria-label="Remove one ${esc(product.name)}">−</button><span>${qty}</span><button data-qty="${Number(product.id)}" data-delta="1" aria-label="Add one ${esc(product.name)}">+</button></div></div></div>`).join('');
  document.querySelector('.cart-empty').style.display = count ? 'none' : 'flex';
  document.querySelector('.cart-footer').style.display = count ? 'block' : 'none';
  showMessage(document.querySelector('#cart-message'), '');
  if (entries.length) refreshQuote(couponCode);
  else {
    quoteRequest++; latestQuote = null; couponCode = '';
    document.querySelector('#cart-subtotal').textContent = money(0);
    document.querySelector('#cart-discount').textContent = money(0);
    document.querySelector('#cart-shipping').textContent = '—';
    document.querySelector('#cart-total').textContent = '—';
    document.querySelector('.shipping-message').textContent = '';
  }
}

function showMessage(element, message = '') { element.textContent = message; }
function quoteItems() { return [...cart].map(([productId, qty]) => ({ productId, qty })); }
function paintQuote(quote) {
  document.querySelector('#cart-subtotal').textContent = money(quote.subtotal);
  document.querySelector('#cart-discount').textContent = money(quote.discount);
  document.querySelector('#cart-shipping').textContent = Number(quote.shipping) === 0 ? 'Free' : money(quote.shipping);
  document.querySelector('#cart-total').textContent = money(quote.total);
  document.querySelector('.shipping-message').textContent = Number(quote.shipping) === 0 ? 'Shipping: Free' : `Shipping: ${money(quote.shipping)}`;
  const summary = document.querySelector('#checkout-lines'); summary.replaceChildren();
  for (const line of quote.lines) {
    const item = document.createElement('div'); item.className = 'checkout-line';
    const name = document.createElement('span'); name.textContent = `${line.name} × ${line.qty}`;
    const price = document.createElement('strong'); price.textContent = `${money(line.unit_price)} each`;
    item.append(name, price); summary.append(item);
  }
  document.querySelector('#checkout-subtotal').textContent = money(quote.subtotal);
  document.querySelector('#checkout-discount').textContent = money(quote.discount);
  document.querySelector('#checkout-shipping').textContent = Number(quote.shipping) === 0 ? 'Free' : money(quote.shipping);
  document.querySelector('#checkout-total').textContent = money(quote.total);
}
async function refreshQuote(candidateCoupon = couponCode) {
  const requestId = ++quoteRequest;
  const items = quoteItems();
  if (!items.length) return null;
  latestQuote = null;
  showMessage(document.querySelector('#cart-message'), 'Updating bag total…');
  try {
    const quote = await api('/api/cart/quote', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items, ...(candidateCoupon ? { coupon: candidateCoupon } : {}) }) });
    if (requestId !== quoteRequest) return null;
    latestQuote = quote; couponCode = quote.couponCode || '';
    document.querySelector('#coupon-code').value = couponCode;
    showMessage(document.querySelector('#cart-message'), ''); showMessage(document.querySelector('#checkout-message'), '');
    paintQuote(quote); return quote;
  } catch (error) {
    if (requestId !== quoteRequest) return null;
    latestQuote = null;
    showMessage(document.querySelector('#cart-message'), error.message);
    showMessage(document.querySelector('#checkout-message'), error.message);
    for (const id of ['cart-subtotal', 'cart-discount', 'cart-shipping', 'cart-total', 'checkout-subtotal', 'checkout-discount', 'checkout-shipping', 'checkout-total']) document.querySelector(`#${id}`).textContent = '—';
    return null;
  }
}

function showToast(message) {
  const element = document.querySelector('.toast');
  element.textContent = message;
  element.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => element.classList.remove('show'), 2600);
}

function openCart() { drawer.classList.add('open'); overlay.classList.add('open'); document.body.style.overflow = 'hidden'; }
function closeCart() { drawer.classList.remove('open'); overlay.classList.remove('open'); if (document.querySelector('#checkout-overlay').hidden) document.body.style.overflow = ''; }
function closeCheckout() { document.querySelector('#checkout-overlay').hidden = true; document.body.style.overflow = ''; }
async function openCheckout() {
  if (!cart.size) { showMessage(document.querySelector('#cart-message'), 'Your bag is empty. Add something before checkout.'); openCart(); return; }
  if (!currentUser) { continueAfterLogin = true; showAuth('login'); return; }
  closeCart();
  showCheckoutPanel('checkout-view');
  document.querySelector('#checkout-overlay').hidden = false;
  document.body.style.overflow = 'hidden';
  const form = document.querySelector('#checkout-form');
  if (currentUser?.name && !form.elements.name.value) form.elements.name.value = currentUser.name;
  showMessage(document.querySelector('#checkout-message'), '');
  await refreshQuote(couponCode);
}
function showConfirmation(orderId, quote, address, verified, serverMessage = '') {
  showCheckoutPanel('confirmation-view');
  document.querySelector('#checkout-overlay').hidden = false;
  document.body.style.overflow = 'hidden';
  document.querySelector('#confirmation-title').textContent = verified
    ? (serverMessage ? 'This order was cancelled' : 'Thank you, your order is confirmed')
    : 'We could not confirm your payment yet';
  document.querySelector('#confirmation-message').textContent = serverMessage || (verified
    ? `Order #${orderId} is confirmed. We’re confirming the payment with the store.`
    : `We could not verify payment for order #${orderId}. Please contact us with this order number. Your bag is still saved.`);
  const items = document.querySelector('#confirmation-items'); items.replaceChildren();
  for (const line of quote.lines || []) {
    const item = document.createElement('li'); item.textContent = `${line.name} × ${line.qty} — ${money(line.unit_price)} each`; items.append(item);
  }
  for (const [id, amount] of [['confirmation-subtotal', quote.subtotal], ['confirmation-discount', quote.discount], ['confirmation-shipping', quote.shipping], ['confirmation-total', quote.total]]) {
    document.querySelector(`#${id}`).textContent = id.endsWith('shipping') && Number(amount) === 0 ? 'Free' : money(amount);
  }
  const addressLines = [address.name, address.phone, address.line1, address.line2, [address.city, address.state, address.pincode].filter(Boolean).join(', ')].filter(Boolean);
  document.querySelector('#confirmation-address').textContent = addressLines.join('\n');
  document.querySelector('#confirmation-orders').hidden = !verified;
}
function showCheckoutPanel(panelId) {
  for (const id of ['checkout-view', 'account-view', 'confirmation-view']) {
    document.querySelector(`#${id}`).hidden = id !== panelId;
  }
  const titleIds = { 'checkout-view': 'checkout-title', 'account-view': 'account-title', 'confirmation-view': 'confirmation-title' };
  document.querySelector('.checkout-dialog').setAttribute('aria-labelledby', titleIds[panelId]);
}

function orderStatus(status) {
  const labels = {
    pending: 'Awaiting payment',
    paid: 'Confirmed',
    shipped: 'Shipped',
    delivered: 'Delivered',
    cancelled: 'Cancelled'
  };
  const safeStatus = Object.hasOwn(labels, status) ? status : 'pending';
  return { key: safeStatus, label: labels[safeStatus] };
}

function renderOrder(order) {
  const card = document.createElement('article'); card.className = 'order-card';
  const top = document.createElement('div'); top.className = 'order-card-top';
  const heading = document.createElement('h3'); heading.textContent = `Order #${order.id}`;
  const status = orderStatus(order.status);
  const badge = document.createElement('span'); badge.className = `status-badge status-${status.key}`; badge.textContent = status.label;
  top.append(heading, badge);
  const date = document.createElement('p'); date.className = 'order-date';
  date.textContent = new Date(order.created_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
  card.append(top, date);

  if (order.status === 'pending') {
    const note = document.createElement('p'); note.className = 'order-note'; note.textContent = 'Payment was not completed for this order.'; card.append(note);
    const payButton = document.createElement('button'); payButton.type = 'button'; payButton.className = 'button button-dark'; payButton.textContent = 'Pay now';
    payButton.addEventListener('click', () => payOrder(order.id, payButton)); card.append(payButton);
  } else if (order.status === 'cancelled') {
    const note = document.createElement('p'); note.className = 'order-note'; note.textContent = 'This order was cancelled.'; card.append(note);
  } else {
    const steps = ['Confirmed', 'Shipped', 'Delivered'];
    const currentStep = { paid: 0, shipped: 1, delivered: 2 }[order.status];
    const progress = document.createElement('ol'); progress.className = 'order-progress'; progress.setAttribute('aria-label', 'Order delivery progress');
    steps.forEach((step, index) => {
      const item = document.createElement('li');
      if (index < currentStep) item.classList.add('complete');
      if (index === currentStep) { item.classList.add('current'); item.setAttribute('aria-current', 'step'); }
      item.textContent = step; progress.append(item);
    });
    card.append(progress);
  }

  const items = document.createElement('ul'); items.className = 'order-items';
  for (const line of order.items || []) {
    const item = document.createElement('li'); item.textContent = `${line.name} × ${line.qty} — ${money(line.unit_price)} each`; items.append(item);
  }
  card.append(items);
  const totals = document.createElement('dl'); totals.className = 'order-totals';
  for (const [label, amount] of [['Subtotal', order.subtotal], ['Discount', order.discount], ['Shipping', order.shipping], ['Total', order.total]]) {
    const row = document.createElement('div'); row.className = label === 'Total' ? 'order-total-final' : '';
    const term = document.createElement('dt'); term.textContent = label;
    const value = document.createElement('dd'); value.textContent = money(amount);
    row.append(term, value); totals.append(row);
  }
  card.append(totals);
  if (order.status === 'pending' || order.status === 'paid') {
    const cancelArea = document.createElement('div'); cancelArea.className = 'order-cancel-area';
    const cancelButton = document.createElement('button'); cancelButton.type = 'button'; cancelButton.className = 'button button-outline order-cancel-button'; cancelButton.textContent = 'Cancel order';
    const confirmPanel = document.createElement('div'); confirmPanel.className = 'order-cancel-confirm'; confirmPanel.hidden = true;
    const prompt = document.createElement('p'); prompt.textContent = 'Cancel this order? Paid orders are refunded in full.';
    const result = document.createElement('p'); result.className = 'order-cancel-error'; result.setAttribute('aria-live', 'polite');
    const actions = document.createElement('div'); actions.className = 'order-cancel-actions';
    const confirmButton = document.createElement('button'); confirmButton.type = 'button'; confirmButton.className = 'button button-dark'; confirmButton.textContent = 'Yes, cancel order';
    const keepButton = document.createElement('button'); keepButton.type = 'button'; keepButton.className = 'button button-outline'; keepButton.textContent = 'Keep order';
    cancelButton.addEventListener('click', () => { confirmPanel.hidden = false; result.textContent = ''; });
    keepButton.addEventListener('click', () => { confirmPanel.hidden = true; result.textContent = ''; });
    confirmButton.addEventListener('click', async () => {
      cancelButton.disabled = true; confirmButton.disabled = true; keepButton.disabled = true;
      result.textContent = 'Cancelling order…';
      try {
        const response = await api(`/api/orders/${encodeURIComponent(order.id)}/cancel`, { method: 'POST' });
        const message = response.refunded
          ? 'Order cancelled. Your refund will reach your original payment method in a few working days.'
          : 'Order cancelled.';
        await openAccount(message);
      } catch (error) {
        result.textContent = error.message;
        cancelButton.disabled = false; confirmButton.disabled = false; keepButton.disabled = false;
      }
    });
    actions.append(confirmButton, keepButton); confirmPanel.append(prompt, result, actions); cancelArea.append(cancelButton, confirmPanel); card.append(cancelArea);
  }
  return card;
}

async function openAccount(successMessage = '') {
  if (!currentUser) { showAuth('login'); return; }
  closeCart();
  showCheckoutPanel('account-view');
  document.querySelector('#checkout-overlay').hidden = false;
  document.body.style.overflow = 'hidden';
  document.querySelector('#account-name').textContent = currentUser.name || '';
  document.querySelector('#account-email').textContent = currentUser.email || '';
  const list = document.querySelector('#orders-list'); list.replaceChildren();
  document.querySelector('#orders-empty').hidden = true;
  showMessage(document.querySelector('#orders-message'), 'Loading your orders…');
  try {
    const orders = await api('/api/orders/mine');
    orders.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    document.querySelector('#orders-empty').hidden = orders.length > 0;
    showMessage(document.querySelector('#orders-message'), successMessage);
    for (const order of orders) list.append(renderOrder(order));
    if (pendingPayOrderId) {
      const id = pendingPayOrderId; pendingPayOrderId = null;
      const pendingOrder = orders.find(order => String(order.id) === String(id) && order.status === 'pending');
      history.replaceState(null, '', `${location.pathname}${location.hash}`);
      if (pendingOrder) await payOrder(pendingOrder.id);
      else showMessage(document.querySelector('#orders-message'), 'That pending order could not be found in your account.');
    }
  } catch (error) { showMessage(document.querySelector('#orders-message'), error.message); }
}
function setUser(user) {
  currentUser = user;
  const accountButton = document.querySelector('#account-button');
  const logoutButton = document.querySelector('#logout-button');
  accountButton.textContent = user ? user.name.trim().split(/\s+/)[0] : '♙';
  accountButton.setAttribute('aria-label', user ? `Signed in as ${user.name}` : 'Sign in');
  logoutButton.hidden = !user;
}

const authOverlay = document.querySelector('#auth-overlay');
function showAuth(tab = 'login') {
  authOverlay.hidden = false;
  document.querySelectorAll('[data-auth-tab]').forEach(button => button.classList.toggle('active', button.dataset.authTab === tab));
  document.querySelector('.auth-tabs').hidden = false;
  document.querySelector('#login-form').hidden = tab !== 'login';
  document.querySelector('#register-form').hidden = tab !== 'register';
  document.querySelector('#forgot-form').hidden = true;
  document.querySelector('#auth-title').textContent = tab === 'login' ? 'Your account' : 'Create your account';
  document.querySelectorAll('.auth-error').forEach(error => error.textContent = '');
}
function showForgot() {
  document.querySelector('.auth-tabs').hidden = true;
  document.querySelector('#login-form').hidden = true;
  document.querySelector('#register-form').hidden = true;
  document.querySelector('#forgot-form').hidden = false;
  document.querySelector('#auth-title').textContent = 'Reset your password';
  document.querySelector('#forgot-message').textContent = '';
}
function hideAuth() { authOverlay.hidden = true; continueAfterLogin = false; }

async function submitAuth(event, mode) {
  event.preventDefault();
  const form = event.currentTarget;
  const errorElement = form.querySelector('.auth-error');
  errorElement.textContent = '';
  const values = Object.fromEntries(new FormData(form));
  if (mode === 'register' && !values.name.trim()) { errorElement.textContent = 'Please enter your name.'; return; }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) { errorElement.textContent = 'Enter a valid email address.'; return; }
  if (values.password.length < 8) { errorElement.textContent = 'Password must be at least 8 characters.'; return; }
  try {
    const user = await api('/api/auth/' + mode, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(values) });
    setUser(user);
    const shouldContinueToCheckout = continueAfterLogin;
    hideAuth();
    form.reset();
    showToast(mode === 'login' ? 'Welcome back!' : 'Your account is ready. Welcome!');
    if (pendingPayOrderId) openAccount();
    else if (shouldContinueToCheckout) openCheckout();
  } catch (error) {
    errorElement.textContent = error.message;
  }
}

function addProduct(productId) {
  const product = products.find(item => Number(item.id) === Number(productId));
  if (!product || product.stock <= 0) return;
  const id = Number(product.id);
  cart.set(id, (cart.get(id) || 0) + 1);
  updateCart();
  showToast(`${product.name} added to your bag`);
}
function handleAddClick(event) {
  const button = event.target.closest('[data-add]');
  if (button) { event.stopPropagation(); addProduct(button.dataset.add); }
}

grid.addEventListener('click', event => {
  if (event.target.closest('[data-add]')) return handleAddClick(event);
  const card = event.target.closest('[data-product-slug]');
  if (card) openProduct(card.dataset.productSlug);
});
grid.addEventListener('keydown', event => {
  if ((event.key === 'Enter' || event.key === ' ') && event.target.matches('[data-product-slug]')) { event.preventDefault(); openProduct(event.target.dataset.productSlug); }
});
detail.addEventListener('click', handleAddClick);
document.querySelector('.cart-items').addEventListener('click', event => {
  const button = event.target.closest('[data-qty]');
  if (!button) return;
  const id = Number(button.dataset.qty), next = (cart.get(id) || 0) + Number(button.dataset.delta);
  if (next <= 0) cart.delete(id); else cart.set(id, next);
  updateCart();
});
document.querySelector('.category-tabs').addEventListener('click', event => {
  const button = event.target.closest('.category-tab');
  if (!button) return;
  document.querySelector('.category-tab.active')?.classList.remove('active');
  button.classList.add('active'); activeCategory = button.dataset.category; renderProducts();
});
document.querySelectorAll('[data-category-link]').forEach(link => link.addEventListener('click', () => {
  const wanted = link.dataset.categoryLink.trim().toLocaleLowerCase();
  const match = categories.find(category => String(category.name).trim().toLocaleLowerCase() === wanted);
  activeCategory = match ? String(match.id) : 'all';
  document.querySelectorAll('.category-tab').forEach(button => button.classList.toggle('active', button.dataset.category === activeCategory));
  renderProducts(); document.querySelector('.main-nav').classList.remove('open');
}));
document.querySelector('#sort-select').addEventListener('change', renderProducts);
document.querySelector('.cart-button').addEventListener('click', openCart);
document.querySelector('.close-drawer').addEventListener('click', closeCart);
overlay.addEventListener('click', closeCart);
document.querySelector('.continue-shopping').addEventListener('click', () => { closeCart(); document.querySelector('#shop').scrollIntoView({ behavior: 'smooth' }); });
document.querySelector('.checkout-button').addEventListener('click', openCheckout);
document.querySelector('.checkout-empty').addEventListener('click', openCheckout);
document.querySelector('#checkout-close').addEventListener('click', closeCheckout);
document.querySelector('#checkout-overlay').addEventListener('click', event => { if (event.target.id === 'checkout-overlay') closeCheckout(); });
document.addEventListener('keydown', event => { if (event.key === 'Escape') { closeCart(); closeCheckout(); hideAuth(); } });
document.querySelector('#apply-coupon').addEventListener('click', async () => {
  const input = document.querySelector('#coupon-code');
  await refreshQuote(input.value.trim());
});
async function loadRazorpay() {
  if (window.Razorpay) return;
  await new Promise((resolve, reject) => {
    const script = document.createElement('script'); script.src = 'https://checkout.razorpay.com/v1/checkout.js'; script.onload = resolve; script.onerror = () => reject(new Error('Could not load the payment window. Please try again.'));
    document.head.append(script);
  });
}
async function payOrder(orderId, button = null) {
  if (button) button.disabled = true;
  try {
    const order = await api(`/api/orders/${encodeURIComponent(orderId)}/pay`, { method: 'POST' });
    await loadRazorpay();
    const payment = new window.Razorpay({
      key: order.keyId, order_id: order.razorpayOrderId, name: 'Clary Naturals',
      description: `Order #${order.orderId}`,
      prefill: { name: currentUser?.name || '', email: currentUser?.email || '' },
      handler: async result => {
        try {
          await api('/api/checkout/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ razorpay_order_id: result.razorpay_order_id, razorpay_payment_id: result.razorpay_payment_id, razorpay_signature: result.razorpay_signature }) });
          await openAccount(`Payment received for order #${order.orderId}.`);
        } catch (error) { showMessage(document.querySelector('#orders-message'), error.message); }
      },
      modal: { ondismiss: () => { if (button) button.disabled = false; } }
    });
    payment.on('payment.failed', response => showMessage(document.querySelector('#orders-message'), response.error?.description || 'Payment could not be completed.'));
    payment.open();
  } catch (error) {
    showMessage(document.querySelector('#orders-message'), error.message);
    if (button) button.disabled = false;
  }
}
document.querySelector('#checkout-form').addEventListener('submit', async event => {
  event.preventDefault(); const form = event.currentTarget;
  if (!form.reportValidity()) return;
  const button = form.querySelector('.place-order'); button.disabled = true;
  try {
    const quote = await refreshQuote(couponCode);
    if (!quote) return;
    const address = { name: form.elements.name.value.trim(), phone: form.elements.phone.value, line1: form.elements.line1.value.trim(), city: form.elements.city.value.trim(), state: form.elements.state.value.trim(), pincode: form.elements.pincode.value };
    if (form.elements.line2.value.trim()) address.line2 = form.elements.line2.value.trim();
    const response = await api('/api/checkout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items: quoteItems(), ...(couponCode ? { coupon: couponCode } : {}), address }) });
    if (!response.paymentConfigured) {
      showMessage(document.querySelector('#checkout-message'), `Order saved (#${response.orderId}). Online payment is not switched on yet.`);
      return;
    }
    if (!response.razorpayOrderId || !response.keyId) throw new Error('The payment order could not be started. Please contact the store.');
    await loadRazorpay();
    const payment = new window.Razorpay({ key: response.keyId, order_id: response.razorpayOrderId, name: 'Clary Naturals', description: `Order #${response.orderId}`, prefill: { name: address.name, contact: address.phone }, handler: async paymentResult => {
      try {
        const verification = await api('/api/checkout/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(paymentResult) });
        if (!verification.ok) throw new Error('The server could not verify this payment.');
        cart.clear(); couponCode = ''; latestQuote = null; updateCart();
        showConfirmation(response.orderId, quote, address, true, verification.cancelled ? verification.message : '');
      } catch {
        showConfirmation(response.orderId, quote, address, false);
      }
    } });
    payment.on('payment.failed', result => showMessage(document.querySelector('#checkout-message'), result.error?.description || 'Payment could not be completed. Please try again.'));
    payment.open();
  } catch (error) { showMessage(document.querySelector('#checkout-message'), error.message); }
  finally { button.disabled = false; }
});
document.querySelector('#newsletter-form').addEventListener('submit', event => { event.preventDefault(); document.querySelector('.newsletter-message').textContent = 'You’re on the list. Welcome to the ritual ✳'; event.target.reset(); });
document.querySelector('.menu-toggle').addEventListener('click', () => document.querySelector('.main-nav').classList.toggle('open'));
document.querySelector('.search-toggle').addEventListener('click', () => {
  const query = prompt('What are you looking for?'); if (!query) return;
  activeCategory = 'all';
  document.querySelectorAll('.category-tab').forEach(button => button.classList.toggle('active', button.dataset.category === 'all'));
  const matches = products.filter(product => `${product.name} ${product.category} ${product.tone}`.toLowerCase().includes(query.toLowerCase()));
  grid.innerHTML = matches.length ? matches.map(productCard).join('') : '<p>No products found. Try another search.</p>';
  document.querySelector('#shop').scrollIntoView({ behavior: 'smooth' });
});
document.querySelector('#account-button').addEventListener('click', () => currentUser ? openAccount() : showAuth());
async function logoutUser() {
  try { await api('/api/auth/logout', { method: 'POST' }); setUser(null); showToast('You have signed out.'); }
  catch (error) { showToast(error.message); }
  closeCheckout();
}
document.querySelector('#logout-button').addEventListener('click', logoutUser);
document.querySelector('#account-logout').addEventListener('click', logoutUser);
document.querySelector('#confirmation-orders').addEventListener('click', openAccount);
document.querySelector('#confirmation-shop').addEventListener('click', () => { closeCheckout(); document.querySelector('#shop').scrollIntoView({ behavior: 'smooth' }); });
document.querySelector('#account-shop-link').addEventListener('click', closeCheckout);
document.querySelector('#auth-close').addEventListener('click', hideAuth);
authOverlay.addEventListener('click', event => { if (event.target === authOverlay) hideAuth(); });
document.querySelectorAll('[data-auth-tab]').forEach(button => button.addEventListener('click', () => showAuth(button.dataset.authTab)));
document.querySelector('#login-form').addEventListener('submit', event => submitAuth(event, 'login'));
document.querySelector('#register-form').addEventListener('submit', event => submitAuth(event, 'register'));
document.querySelector('#forgot-link').addEventListener('click', event => { event.preventDefault(); showForgot(); });
document.querySelector('#forgot-back').addEventListener('click', () => showAuth('login'));
document.querySelector('#forgot-form').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget; const message = document.querySelector('#forgot-message'); message.textContent = '';
  try {
    const result = await api('/api/auth/forgot', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: form.elements.email.value.trim() }) });
    message.textContent = result.message || 'If this email has an account, we\'ve sent a reset link.';
  } catch (error) { message.textContent = error.message; }
});
document.querySelector('#customer-password-form').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget; const message = document.querySelector('#customer-password-message'); message.textContent = '';
  const currentPassword = form.elements.currentPassword.value; const newPassword = form.elements.newPassword.value;
  if (newPassword.length < 8) { message.textContent = 'New password must be at least 8 characters.'; return; }
  if (newPassword !== form.elements.confirmPassword.value) { message.textContent = 'The new passwords do not match.'; return; }
  try {
    await api('/api/auth/change-password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ currentPassword, newPassword }) });
    form.reset(); message.textContent = 'Your password has been changed.';
  } catch (error) { message.textContent = error.message; }
});

async function restoreSession() {
  try { setUser(await api('/api/auth/me')); }
  catch { setUser(null); }
  if (pendingPayOrderId) {
    if (currentUser) openAccount();
    else showAuth('login');
  }
}
loadProducts();
updateCart();
restoreSession();
