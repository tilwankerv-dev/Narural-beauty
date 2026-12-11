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
  const total = entries.reduce((sum, entry) => sum + entry.product.price * entry.qty, 0);
  document.querySelector('.cart-count').textContent = count;
  document.querySelector('.drawer-count').textContent = `(${count})`;
  document.querySelector('.subtotal strong').textContent = money(total);
  const remaining = Math.max(999 - total, 0);
  document.querySelector('.shipping-message').textContent = remaining ? `You’re ${money(remaining)} away from free shipping` : 'You’ve unlocked free shipping ✳';
  document.querySelector('.progress-track span').style.width = `${Math.min(total / 999 * 100, 100)}%`;
  document.querySelector('.cart-items').innerHTML = entries.map(({ product, qty }) => `<div class="cart-item"><img src="${esc(product.image)}" alt="${esc(product.name)}"><div><h3>${esc(product.name)}</h3><small>${esc(product.tone)}</small><div class="quantity"><button data-qty="${Number(product.id)}" data-delta="-1" aria-label="Remove one ${esc(product.name)}">−</button><span>${qty}</span><button data-qty="${Number(product.id)}" data-delta="1" aria-label="Add one ${esc(product.name)}">+</button></div></div><span class="cart-item-price">${product.onSale ? `<del>${money(product.basePrice * qty)}</del> ` : ''}${money(product.price * qty)}</span></div>`).join('');
  document.querySelector('.cart-empty').style.display = count ? 'none' : 'flex';
  document.querySelector('.cart-footer').style.display = count ? 'block' : 'none';
}

function showToast(message) {
  const element = document.querySelector('.toast');
  element.textContent = message;
  element.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => element.classList.remove('show'), 2600);
}

function openCart() { drawer.classList.add('open'); overlay.classList.add('open'); document.body.style.overflow = 'hidden'; }
function closeCart() { drawer.classList.remove('open'); overlay.classList.remove('open'); document.body.style.overflow = ''; }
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
  document.querySelector('#login-form').hidden = tab !== 'login';
  document.querySelector('#register-form').hidden = tab !== 'register';
  document.querySelector('#auth-title').textContent = tab === 'login' ? 'Your account' : 'Create your account';
  document.querySelectorAll('.auth-error').forEach(error => error.textContent = '');
}
function hideAuth() { authOverlay.hidden = true; }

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
    hideAuth();
    form.reset();
    showToast(mode === 'login' ? 'Welcome back!' : 'Your account is ready. Welcome!');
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
document.addEventListener('keydown', event => { if (event.key === 'Escape') { closeCart(); hideAuth(); } });
document.querySelector('.checkout-button').addEventListener('click', () => showToast('Checkout will be available soon.'));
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
document.querySelector('#account-button').addEventListener('click', () => currentUser ? showToast(`You’re signed in as ${currentUser.name}.`) : showAuth());
document.querySelector('#logout-button').addEventListener('click', async () => {
  try { await api('/api/auth/logout', { method: 'POST' }); setUser(null); showToast('You have signed out.'); }
  catch (error) { showToast(error.message); }
});
document.querySelector('#auth-close').addEventListener('click', hideAuth);
authOverlay.addEventListener('click', event => { if (event.target === authOverlay) hideAuth(); });
document.querySelectorAll('[data-auth-tab]').forEach(button => button.addEventListener('click', () => showAuth(button.dataset.authTab)));
document.querySelector('#login-form').addEventListener('submit', event => submitAuth(event, 'login'));
document.querySelector('#register-form').addEventListener('submit', event => submitAuth(event, 'register'));

async function restoreSession() {
  try { setUser(await api('/api/auth/me')); }
  catch { setUser(null); }
}
loadProducts();
updateCart();
restoreSession();
