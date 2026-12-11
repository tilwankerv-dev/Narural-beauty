const API = 'http://localhost:4000';
const money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 });
const byId = (id) => document.getElementById(id);
let products = [];
let categories = [];
let editingProduct = null;
let editingCategory = null;
let pendingAction = null;
let rules = [];
let editingRule = null;
let pendingRuleDelete = null;
let selectedRuleProductIds = new Set();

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

const localDateTime = value => {
  if (!value) return '';
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
const isoDateTime = value => value ? new Date(value).toISOString() : null;
const ruleStatus = rule => {
  if (!rule.active) return 'Off';
  const now = Date.now();
  if (rule.ends_at && new Date(rule.ends_at).getTime() <= now) return 'Expired';
  if (rule.starts_at && new Date(rule.starts_at).getTime() > now) return 'Scheduled';
  return 'Active now';
};
const dateLabel = value => value ? new Date(value).toLocaleString() : '—';

function renderRuleProducts(selected) {
  const container = byId('rule-products'); container.replaceChildren();
  if (selected) selectedRuleProductIds = new Set(selected.map(String));
  const selectedIds = selectedRuleProductIds;
  const search = byId('product-search').value.trim().toLocaleLowerCase();
  products.filter(product => String(product.name).toLocaleLowerCase().includes(search)).forEach(product => {
    const label = document.createElement('label'); label.className = 'product-check';
    const checkbox = document.createElement('input'); checkbox.type = 'checkbox'; checkbox.name = 'productIds'; checkbox.value = product.id; checkbox.checked = selectedIds.has(String(product.id));
    const name = document.createElement('span'); name.textContent = `${product.name} — ${money.format(Number(product.base_price))}`;
    label.append(checkbox, name); container.append(label);
  });
}

function updateRulePreview() {
  const form = byId('rule-form');
  const categoryId = form.elements.categoryId.value;
  const selectedIds = selectedRuleProductIds;
  const targets = products.filter(product => selectedIds.has(String(product.id)) || (categoryId && String(product.category_id) === categoryId));
  const body = byId('rule-preview'); body.replaceChildren();
  const type = form.elements.type.value; const value = Number(form.elements.value.value);
  for (const product of targets) {
    const base = Number(product.base_price);
    const discount = type === 'percent' ? base * value / 100 : value;
    const after = Math.max(0, base - discount);
    const row = document.createElement('tr');
    for (const text of [product.name, money.format(base), money.format(after)]) { const cell = document.createElement('td'); cell.textContent = text; row.append(cell); }
    body.append(row);
  }
  if (!targets.length) { const row = document.createElement('tr'); const cell = document.createElement('td'); cell.colSpan = 3; cell.textContent = 'Choose a category or products to see the preview.'; row.append(cell); body.append(row); }
}

function renderRules() {
  const body = byId('rules-body'); body.replaceChildren();
  byId('rules-empty').hidden = rules.length > 0;
  for (const rule of rules) {
    const row = document.createElement('tr');
    const linkedProducts = Array.isArray(rule.product_ids) ? rule.product_ids.length : 0;
    const category = categories.find(item => String(item.id) === String(rule.category_id));
    const applies = [linkedProducts ? `${linkedProducts} product${linkedProducts === 1 ? '' : 's'}` : '', category?.name || ''].filter(Boolean).join(' and ') || 'No targets';
    const values = [rule.name, rule.type === 'percent' ? `${Number(rule.value)}% off` : `${money.format(Number(rule.value))} off`, applies, dateLabel(rule.starts_at), dateLabel(rule.ends_at)];
    values.forEach(text => { const cell = document.createElement('td'); cell.textContent = text; row.append(cell); });
    const statusCell = document.createElement('td'); const status = document.createElement('span'); status.className = 'status'; status.textContent = ruleStatus(rule); statusCell.append(status); row.append(statusCell);
    const actions = document.createElement('td'); const buttons = document.createElement('div'); buttons.className = 'row-actions';
    buttons.append(makeButton('Edit', 'small-button', () => openRuleForm(rule)));
    const toggle = makeButton(rule.active ? 'Turn off' : 'Turn on', 'small-button', async () => {
      try { await api(`/api/admin/price-rules/${rule.id}`, { method: 'PATCH', body: JSON.stringify({ active: !rule.active }) }); await loadRules(); }
      catch (error) { showMessage(byId('rules-message'), error.message); }
    }); buttons.append(toggle);
    if (pendingRuleDelete === String(rule.id)) {
      const confirm = document.createElement('span'); confirm.className = 'rule-confirm'; confirm.textContent = `Delete “${rule.name}”?`;
      buttons.append(confirm, makeButton('Yes, delete', 'small-button danger', async () => {
        try { await api(`/api/admin/price-rules/${rule.id}`, { method: 'DELETE' }); pendingRuleDelete = null; await loadRules(); }
        catch (error) { showMessage(byId('rules-message'), error.message); }
      }), makeButton('Cancel', 'small-button', () => { pendingRuleDelete = null; renderRules(); }));
    } else buttons.append(makeButton('Delete', 'small-button danger', () => { pendingRuleDelete = String(rule.id); renderRules(); }));
    actions.append(buttons); row.append(actions); body.append(row);
  }
}

async function loadRules() { rules = await api('/api/admin/price-rules'); renderRules(); }

function openRuleForm(rule = null) {
  editingRule = rule; const form = byId('rule-form'); form.reset();
  byId('rule-form-title').textContent = rule ? 'Edit discount' : 'Add discount';
  while (form.elements.categoryId.options.length > 1) form.elements.categoryId.remove(1);
  for (const category of categories) { const option = document.createElement('option'); option.value = category.id; option.textContent = category.name; form.elements.categoryId.append(option); }
  form.elements.name.value = rule?.name ?? '';
  form.elements.type.value = rule?.type ?? 'percent'; form.elements.value.value = rule?.value ?? '';
  form.elements.categoryId.value = rule?.category_id == null ? '' : String(rule.category_id);
  form.elements.startsAt.value = localDateTime(rule?.starts_at); form.elements.endsAt.value = localDateTime(rule?.ends_at);
  form.elements.active.checked = rule ? Boolean(rule.active) : true;
  byId('product-search').value = ''; renderRuleProducts(rule?.product_ids ?? []);
  showMessage(byId('rule-message')); updateRulePreview(); form.hidden = false;
  form.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

byId('add-rule').addEventListener('click', () => openRuleForm());
byId('cancel-rule').addEventListener('click', () => { byId('rule-form').hidden = true; editingRule = null; });
byId('product-search').addEventListener('input', () => {
  renderRuleProducts();
});
byId('rule-products').addEventListener('change', event => {
  const input = event.target.closest('[name="productIds"]'); if (!input) return;
  if (input.checked) selectedRuleProductIds.add(String(input.value)); else selectedRuleProductIds.delete(String(input.value));
  updateRulePreview();
});
byId('rule-form').addEventListener('input', updateRulePreview);
byId('rule-form').addEventListener('change', updateRulePreview);
byId('rule-form').addEventListener('submit', async event => {
  event.preventDefault(); const form = event.currentTarget;
  const value = Number(form.elements.value.value); const type = form.elements.type.value;
  const selectedProducts = [...selectedRuleProductIds].map(Number);
  const categoryId = form.elements.categoryId.value ? Number(form.elements.categoryId.value) : null;
  const startRaw = form.elements.startsAt.value; const endRaw = form.elements.endsAt.value;
  if (!form.elements.name.value.trim()) { showMessage(byId('rule-message'), 'Enter a discount name.'); return; }
  if (!Number.isFinite(value) || value <= 0 || (type === 'percent' && value > 100) || Math.round(value * 100) !== value * 100) { showMessage(byId('rule-message'), type === 'percent' ? 'Enter a percent from 0.01 to 100, with at most 2 decimals.' : 'Enter a rupee amount above 0, with at most 2 decimals.'); return; }
  if (!categoryId && !selectedProducts.length) { showMessage(byId('rule-message'), 'Choose at least one product or a category.'); return; }
  if (startRaw && endRaw && new Date(endRaw) <= new Date(startRaw)) { showMessage(byId('rule-message'), 'The end date and time must be after the start.'); return; }
  const payload = { name: form.elements.name.value.trim(), type, value, startsAt: isoDateTime(startRaw), endsAt: isoDateTime(endRaw), categoryId, productIds: selectedProducts, active: form.elements.active.checked };
  const submit = form.querySelector('[type="submit"]'); submit.disabled = true;
  try {
    await api(`/api/admin/price-rules${editingRule ? `/${editingRule.id}` : ''}`, { method: editingRule ? 'PUT' : 'POST', body: JSON.stringify(payload) });
    form.hidden = true; editingRule = null; await loadRules(); showMessage(byId('rules-message'), 'Discount saved.');
  } catch (error) { showMessage(byId('rule-message'), error.message); }
  finally { submit.disabled = false; }
});

document.querySelectorAll('.tab').forEach((tab) => tab.addEventListener('click', () => {
  document.querySelectorAll('.tab').forEach((item) => item.classList.toggle('active', item === tab));
  byId('products-view').hidden = tab.dataset.view !== 'products';
  byId('categories-view').hidden = tab.dataset.view !== 'categories';
  byId('prices-view').hidden = tab.dataset.view !== 'prices';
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
    try { await Promise.all([loadCategories(), loadProducts(), loadRules()]); renderRules(); }
    catch (error) { showMessage(byId('global-message'), error.message); }
  } catch (error) {
    if (error.message === 'Failed to fetch') showMessage(byId('login-message'), 'Cannot reach the API. Make sure the server is running at http://localhost:4000.');
    setAccessScreen('login');
  }
}

checkSession();
