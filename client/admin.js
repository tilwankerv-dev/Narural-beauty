const API = 'http://localhost:4000';
const money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 });
const byId = (id) => document.getElementById(id);
let products = [];
let categories = [];
let editingProduct = null;
let editingCategory = null;
let pendingAction = null;

async function api(path, options = {}) {
  const response = await fetch(API + path, {
    credentials: 'include',
    ...options,
    headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...options.headers }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Something went wrong. Please try again.');
  return data;
}

function showMessage(element, message = '') { element.textContent = message; }
function makeButton(label, className, action) {
  const button = document.createElement('button');
  button.type = 'button'; button.className = className; button.textContent = label;
  button.addEventListener('click', action);
  return button;
}
function setAccessScreen(screen) {
  byId('loading-screen').hidden = screen !== 'loading';
  byId('login-screen').hidden = screen !== 'login';
  byId('denied-screen').hidden = screen !== 'denied';
  byId('admin-screen').hidden = screen !== 'admin';
  byId('logout').hidden = screen === 'login' || screen === 'loading';
}

async function loadCategories() {
  categories = await api('/api/admin/categories');
  const select = document.querySelector('[name="categoryId"]');
  while (select.options.length > 1) select.remove(1);
  for (const category of categories) {
    const option = document.createElement('option');
    option.value = category.id; option.textContent = category.name;
    select.append(option);
  }
  renderCategories();
}

function renderProducts() {
  const body = byId('products-body'); body.replaceChildren();
  byId('products-empty').hidden = products.length > 0;
  for (const product of products) {
    const row = document.createElement('tr');
    const name = document.createElement('td'); name.textContent = product.name ?? '';
    if (Number(product.stock) <= 5) {
      const low = document.createElement('span'); low.className = 'low-stock'; low.textContent = Number(product.stock) === 0 ? 'Out of stock' : 'Low stock (5 or fewer)'; name.append(low);
    }
    const category = document.createElement('td'); category.textContent = product.category ?? '—';
    const price = document.createElement('td'); price.textContent = money.format(Number(product.base_price));
    const stock = document.createElement('td'); stock.textContent = String(product.stock ?? 0);
    const statusCell = document.createElement('td');
    const status = document.createElement('span'); status.className = `status${product.active ? '' : ' hidden-status'}`; status.textContent = product.active ? 'Active' : 'Hidden'; statusCell.append(status);
    const actions = document.createElement('td'); const buttons = document.createElement('div'); buttons.className = 'row-actions';
    buttons.append(makeButton('Edit', 'small-button', () => openProductForm(product)));
    if (product.active) buttons.append(makeButton('Hide', 'small-button danger', () => askConfirm('product', product)));
    actions.append(buttons); row.append(name, category, price, stock, statusCell, actions); body.append(row);
  }
}

function openProductForm(product = null) {
  editingProduct = product;
  const form = byId('product-form'); form.reset();
  byId('product-form-title').textContent = product ? 'Edit product' : 'Add product';
  form.elements.name.value = product?.name ?? '';
  form.elements.categoryId.value = product?.category_id == null ? '' : String(product.category_id);
  form.elements.description.value = product?.description ?? '';
  form.elements.ingredients.value = product?.ingredients ?? '';
  form.elements.basePrice.value = product ? String(product.base_price) : '';
  form.elements.stock.value = product ? String(product.stock) : '0';
  form.elements.imageUrl.value = product?.image_url ?? '';
  form.elements.active.checked = product ? Boolean(product.active) : true;
  showMessage(byId('product-message'));
  form.hidden = false; form.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function renderCategories() {
  const list = byId('categories-list'); list.replaceChildren();
  byId('categories-empty').hidden = categories.length > 0;
  for (const category of categories) {
    const row = document.createElement('li'); row.className = 'category-row';
    const name = document.createElement('span'); name.className = 'category-name'; name.textContent = category.name;
    const actions = document.createElement('div'); actions.className = 'row-actions';
    actions.append(makeButton('Rename', 'small-button', () => openCategoryForm(category)));
    actions.append(makeButton('Delete', 'small-button danger', () => askConfirm('category', category)));
    row.append(name, actions);
    if (pendingAction?.type === 'category' && String(pendingAction.item.id) === String(category.id)) {
      const message = document.createElement('span'); message.className = 'category-confirm'; message.textContent = `Delete “${category.name}”? Products or price rules may prevent this.`;
      row.append(message, makeButton('Yes, delete', 'small-button danger', deleteConfirmed), makeButton('Cancel', 'small-button', cancelConfirm));
    }
    list.append(row);
  }
}

function openCategoryForm(category = null) {
  editingCategory = category;
  byId('category-label').textContent = category ? 'Rename category' : 'Category name';
  byId('category-name').value = category?.name ?? '';
  byId('category-form').hidden = false;
  showMessage(byId('category-message'));
  byId('category-name').focus();
}

function askConfirm(type, item) {
  pendingAction = { type, item };
  if (type === 'category') renderCategories(); else renderProducts();
  if (type === 'product') {
    const row = [...byId('products-body').rows].find((tr) => tr.cells[0].textContent.startsWith(item.name));
    if (row) {
      const actions = row.cells[5].firstElementChild;
      actions.append(makeButton('Confirm hide', 'small-button danger', deleteConfirmed), makeButton('Cancel', 'small-button', cancelConfirm));
    }
  }
}
function cancelConfirm() { pendingAction = null; renderCategories(); renderProducts(); }
async function deleteConfirmed() {
  const action = pendingAction; if (!action) return;
  showMessage(byId(action.type === 'category' ? 'category-message' : 'global-message'));
  try {
    await api(`/api/admin/${action.type === 'category' ? 'categories' : 'products'}/${action.item.id}`, { method: 'DELETE' });
    pendingAction = null;
    await loadCategories();
    if (action.type === 'product') await loadProducts();
    showMessage(byId(action.type === 'category' ? 'category-message' : 'global-message'), action.type === 'category' ? 'Category deleted.' : 'Product hidden.');
  } catch (error) {
    showMessage(byId(action.type === 'category' ? 'category-message' : 'global-message'), error.message);
  }
  pendingAction = null; renderCategories(); renderProducts();
}

async function loadProducts() {
  products = await api('/api/admin/products');
  renderProducts();
}

document.querySelectorAll('.tab').forEach((tab) => tab.addEventListener('click', () => {
  document.querySelectorAll('.tab').forEach((item) => item.classList.toggle('active', item === tab));
  byId('products-view').hidden = tab.dataset.view !== 'products';
  byId('categories-view').hidden = tab.dataset.view !== 'categories';
  showMessage(byId('global-message'));
}));
byId('add-product').addEventListener('click', () => openProductForm());
byId('cancel-product').addEventListener('click', () => { byId('product-form').hidden = true; editingProduct = null; });
byId('product-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  if (!form.reportValidity()) return;
  const priceInput = form.elements.basePrice;
  const price = Number(priceInput.value);
  if (Math.abs(price * 100 - Math.round(price * 100)) > 1e-6) { showMessage(byId('product-message'), 'Use at most 2 decimal places for the price.'); return; }
  const imageUrl = form.elements.imageUrl.value.trim();
  if (imageUrl && !/^https?:\/\//i.test(imageUrl)) { showMessage(byId('product-message'), 'Enter a valid image URL starting with http:// or https://.'); return; }
  const payload = {
    name: form.elements.name.value.trim(),
    categoryId: form.elements.categoryId.value ? Number(form.elements.categoryId.value) : null,
    description: form.elements.description.value,
    ingredients: form.elements.ingredients.value,
    basePrice: price,
    stock: Number(form.elements.stock.value),
    imageUrl: imageUrl || null,
    active: form.elements.active.checked
  };
  if (!payload.name || !Number.isInteger(payload.stock) || payload.stock < 0 || price < 0 || price > 1000000) { showMessage(byId('product-message'), 'Check the product name, price and whole-number stock.'); return; }
  const submit = form.querySelector('[type="submit"]'); submit.disabled = true;
  try {
    await api(`/api/admin/products${editingProduct ? `/${editingProduct.id}` : ''}`, { method: editingProduct ? 'PUT' : 'POST', body: JSON.stringify(payload) });
    byId('product-form').hidden = true; editingProduct = null;
    await loadProducts();
    showMessage(byId('global-message'), 'Product saved.');
  } catch (error) { showMessage(byId('product-message'), error.message); }
  finally { submit.disabled = false; }
});
byId('add-category').addEventListener('click', () => openCategoryForm());
byId('cancel-category').addEventListener('click', () => { byId('category-form').hidden = true; editingCategory = null; });
byId('category-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const name = byId('category-name').value.trim();
  if (!name) { showMessage(byId('category-message'), 'Enter a category name.'); return; }
  try {
    await api(`/api/admin/categories${editingCategory ? `/${editingCategory.id}` : ''}`, { method: editingCategory ? 'PUT' : 'POST', body: JSON.stringify({ name }) });
    byId('category-form').hidden = true; editingCategory = null;
    await loadCategories(); await loadProducts();
    showMessage(byId('category-message'), 'Category saved.');
  } catch (error) { showMessage(byId('category-message'), error.message); }
});
byId('login-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  showMessage(byId('login-message'));
  try {
    await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ email: form.elements.email.value, password: form.elements.password.value }) });
    form.reset(); await checkSession();
  } catch (error) { showMessage(byId('login-message'), error.message); }
});
byId('logout').addEventListener('click', async () => {
  try { await api('/api/auth/logout', { method: 'POST' }); }
  catch (error) {
    showMessage(byId('global-message'), error.message);
    showMessage(byId('login-message'), error.message);
    return;
  }
  setAccessScreen('login');
});

async function checkSession() {
  setAccessScreen('loading');
  try {
    const user = await api('/api/auth/me');
    if (!user || user.role !== 'admin') { setAccessScreen('denied'); return; }
    setAccessScreen('admin');
    try { await Promise.all([loadCategories(), loadProducts()]); }
    catch (error) { showMessage(byId('global-message'), error.message); }
  } catch (error) {
    if (error.message === 'Failed to fetch') showMessage(byId('login-message'), 'Cannot reach the API. Make sure the server is running at http://localhost:4000.');
    setAccessScreen('login');
  }
}

checkSession();
