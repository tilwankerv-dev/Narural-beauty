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
let orders = [];
let coupons = [];
let editingCoupon = null;
let pendingCouponDelete = null;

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
    const category = document.createElement('td'); category.textContent = product.category ?? 'â€”';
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
      const message = document.createElement('span'); message.className = 'category-confirm'; message.textContent = `Delete â€œ${category.name}â€? Products or price rules may prevent this.`;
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
const dateLabel = value => value ? new Date(value).toLocaleString() : 'â€”';

function renderRuleProducts(selected) {
  const container = byId('rule-products'); container.replaceChildren();
  if (selected) selectedRuleProductIds = new Set(selected.map(String));
  const selectedIds = selectedRuleProductIds;
  const search = byId('product-search').value.trim().toLocaleLowerCase();
  products.filter(product => String(product.name).toLocaleLowerCase().includes(search)).forEach(product => {
    const label = document.createElement('label'); label.className = 'product-check';
    const checkbox = document.createElement('input'); checkbox.type = 'checkbox'; checkbox.name = 'productIds'; checkbox.value = product.id; checkbox.checked = selectedIds.has(String(product.id));
    const name = document.createElement('span'); name.textContent = `${product.name} â€” ${money.format(Number(product.base_price))}`;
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
      const confirm = document.createElement('span'); confirm.className = 'rule-confirm'; confirm.textContent = `Delete â€œ${rule.name}â€?`;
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

const utcDateTime = value => value ? new Date(value).toISOString() : null;

let selectedOrderStatus = '';
async function updateOrder(orderId, payload, message) {
  try { await api(`/api/admin/orders/${orderId}`, { method: 'PATCH', body: JSON.stringify(payload) }); await loadOrders(); showMessage(byId('orders-message'), message); }
  catch (error) { showMessage(byId('orders-message'), error.message); }
}
function renderOrders() {
  const body = byId('orders-body'); body.replaceChildren();
  const visible = orders.filter(order => !selectedOrderStatus || order.status === selectedOrderStatus);
  byId('orders-empty').hidden = visible.length > 0;
  for (const order of visible) {
    const row = document.createElement('tr');
    for (const value of [`#${order.id}`, new Date(order.created_at).toLocaleString('en-IN'), `${order.customer || 'Customer'}${order.email ? ` (${order.email})` : ''}`]) { const cell = document.createElement('td'); cell.textContent = value; row.append(cell); }
    const itemsCell = document.createElement('td'); const items = document.createElement('ul'); items.className = 'admin-order-items';
    for (const item of order.items || []) { const li = document.createElement('li'); li.textContent = `${item.name} × ${item.qty} at ${money.format(Number(item.unit_price))} each`; items.append(li); }
    itemsCell.append(items); row.append(itemsCell);
    const total = document.createElement('td'); total.textContent = money.format(Number(order.total)); row.append(total);
    const statusCell = document.createElement('td'); const badge = document.createElement('span'); badge.className = 'status'; badge.textContent = order.status; statusCell.append(badge); row.append(statusCell);
    const actions = document.createElement('td'); const details = document.createElement('details'); details.className = 'order-detail';
    const summary = document.createElement('summary'); summary.textContent = 'Order details'; details.append(summary);
    const address = typeof order.address === 'string' ? JSON.parse(order.address) : (order.address || {});
    const addressLine = document.createElement('p'); addressLine.textContent = `Delivery address: ${[address.name, address.phone, address.line1, address.line2, address.city, address.state, address.pincode].filter(Boolean).join(', ') || 'Not available'}`; details.append(addressLine);
    if (order.status === 'paid') {
      const form = document.createElement('form'); form.className = 'ship-form';
      const field = (labelText, name, type = 'text') => { const label = document.createElement('label'); label.textContent = labelText; const input = document.createElement('input'); input.name = name; input.type = type; label.append(input); return { label, input }; };
      const courier = field('Courier', 'courier'); courier.input.maxLength = 60; courier.input.required = true;
      const awb = field('AWB number', 'awb_number'); awb.input.maxLength = 40; awb.input.pattern = '[A-Za-z0-9-]+'; awb.input.required = true;
      const tracking = field('Tracking link (optional)', 'tracking_url', 'url'); tracking.input.placeholder = 'https://';
      const submit = document.createElement('button'); submit.type = 'submit'; submit.className = 'small-button'; submit.textContent = 'Mark shipped';
      form.append(courier.label, awb.label, tracking.label, submit);
      form.addEventListener('submit', event => { event.preventDefault(); tracking.input.setCustomValidity(''); if (tracking.input.value && !tracking.input.value.startsWith('https://')) { tracking.input.setCustomValidity('Use an HTTPS link.'); tracking.input.reportValidity(); return; } updateOrder(order.id, { status: 'shipped', courier: courier.input.value.trim(), awb_number: awb.input.value.trim(), ...(tracking.input.value ? { tracking_url: tracking.input.value } : {}) }, 'Order marked as shipped.'); });
      details.append(form);
    }
    if (order.status === 'shipped') details.append(makeButton('Mark delivered', 'small-button', () => updateOrder(order.id, { status: 'delivered' }, 'Order marked as delivered.')));
    if (['pending', 'paid'].includes(order.status)) {
      const confirm = document.createElement('div'); confirm.className = 'order-confirm'; confirm.hidden = true;
      const cancel = makeButton('Cancel order', 'small-button danger', () => { confirm.hidden = false; });
      const prompt = document.createElement('span'); prompt.textContent = 'Cancel this order?';
      confirm.append(prompt, makeButton('Yes, cancel', 'small-button danger', () => updateOrder(order.id, { status: 'cancelled' }, 'Order cancelled.')), makeButton('Keep order', 'small-button', () => { confirm.hidden = true; }));
      details.append(cancel, confirm);
    }
    if (order.courier || order.awb_number || order.tracking_url) {
      const shipping = document.createElement('p'); shipping.textContent = `Courier: ${order.courier || '—'} · AWB: ${order.awb_number || '—'}`;
      if (order.tracking_url?.startsWith('https://')) { const link = document.createElement('a'); link.href = order.tracking_url; link.target = '_blank'; link.rel = 'noopener noreferrer'; link.textContent = 'Track shipment'; shipping.append(' · ', link); }
      details.append(shipping);
    }
    actions.append(details); row.append(actions); body.append(row);
  }
}async function loadOrders() {
  showMessage(byId('orders-message'), 'Loading ordersâ€¦');
  try { orders = await api('/api/admin/orders'); renderOrders(); showMessage(byId('orders-message')); }
  catch (error) { orders = []; renderOrders(); showMessage(byId('orders-message'), error.message); }
}

function couponStatus(coupon) {
  if (!coupon.active) return 'Off';
  if (coupon.expires_at && new Date(coupon.expires_at).getTime() <= Date.now()) return 'Expired';
  if (coupon.usage_limit && Number(coupon.used_count) >= Number(coupon.usage_limit)) return 'Used up';
  return 'Active';
}
function renderCoupons() {
  const body = byId('coupons-body'); body.replaceChildren();
  byId('coupons-empty').hidden = coupons.length > 0;
  for (const coupon of coupons) {
    const row = document.createElement('tr');
    const cells = [coupon.code, coupon.type === 'percent' ? `${Number(coupon.value)}% off` : `${money.format(Number(coupon.value))} off`, money.format(Number(coupon.min_order)), coupon.usage_limit ? `${Number(coupon.used_count)} / ${Number(coupon.usage_limit)}` : `${Number(coupon.used_count)} / unlimited`, coupon.expires_at ? new Date(coupon.expires_at).toLocaleString() : 'No expiry'];
    cells.forEach(text => { const cell = document.createElement('td'); cell.textContent = text; row.append(cell); });
    const statusCell = document.createElement('td'); const badge = document.createElement('span'); badge.className = `status${couponStatus(coupon) === 'Active' ? '' : ' hidden-status'}`; badge.textContent = couponStatus(coupon); statusCell.append(badge); row.append(statusCell);
    const actionsCell = document.createElement('td'); const actions = document.createElement('div'); actions.className = 'row-actions';
    actions.append(makeButton('Edit', 'small-button', () => openCouponForm(coupon)));
    actions.append(makeButton(coupon.active ? 'Turn off' : 'Turn on', 'small-button', async () => {
      try { await api(`/api/admin/coupons/${coupon.id}`, { method: 'PATCH', body: JSON.stringify({ active: !coupon.active }) }); await loadCoupons(); }
      catch (error) { showMessage(byId('coupons-message'), error.message); }
    }));
    if (pendingCouponDelete === String(coupon.id)) {
      const prompt = document.createElement('span'); prompt.className = 'rule-confirm'; prompt.textContent = `Delete ${coupon.code}?`;
      actions.append(prompt, makeButton('Yes, delete', 'small-button danger', async () => {
        try { await api(`/api/admin/coupons/${coupon.id}`, { method: 'DELETE' }); pendingCouponDelete = null; await loadCoupons(); }
        catch (error) { showMessage(byId('coupons-message'), error.message); }
      }), makeButton('Cancel', 'small-button', () => { pendingCouponDelete = null; renderCoupons(); }));
    } else actions.append(makeButton('Delete', 'small-button danger', () => { pendingCouponDelete = String(coupon.id); renderCoupons(); }));
    actionsCell.append(actions); row.append(actionsCell); body.append(row);
  }
}
async function loadCoupons() { coupons = await api('/api/admin/coupons'); renderCoupons(); }
function openCouponForm(coupon = null) {
  editingCoupon = coupon; const form = byId('coupon-form'); form.reset();
  byId('coupon-form-title').textContent = coupon ? 'Edit coupon' : 'Add coupon';
  form.elements.code.value = coupon?.code ?? ''; form.elements.type.value = coupon?.type ?? 'percent';
  form.elements.value.value = coupon?.value ?? ''; form.elements.min_order.value = coupon?.min_order ?? 0;
  form.elements.usage_limit.value = coupon?.usage_limit ?? ''; form.elements.expires_at.value = localDateTime(coupon?.expires_at);
  form.elements.active.checked = coupon ? Boolean(coupon.active) : true;
  showMessage(byId('coupon-form-message')); form.hidden = false; form.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
byId('add-coupon').addEventListener('click', () => openCouponForm());
byId('cancel-coupon').addEventListener('click', () => { byId('coupon-form').hidden = true; editingCoupon = null; });
byId('coupon-form').addEventListener('submit', async event => {
  event.preventDefault(); const form = event.currentTarget;
  const value = Number(form.elements.value.value); const minOrder = Number(form.elements.min_order.value);
  const usageText = form.elements.usage_limit.value.trim(); const usageLimit = usageText ? Number(usageText) : null;
  const type = form.elements.type.value;
  if (!form.elements.code.value.trim() || !/^[A-Za-z0-9_-]{3,40}$/.test(form.elements.code.value.trim())) { showMessage(byId('coupon-form-message'), 'Use 3 to 40 letters, numbers, hyphens or underscores for the code.'); return; }
  if (!Number.isFinite(value) || value <= 0 || value > 100000 || (type === 'percent' && value > 100) || Math.round(value * 100) !== value * 100) { showMessage(byId('coupon-form-message'), type === 'percent' ? 'Enter a percent from 0.01 to 100, with at most 2 decimals.' : 'Enter a rupee amount above 0 and no more than 100000, with at most 2 decimals.'); return; }
  if (!Number.isFinite(minOrder) || minOrder < 0 || Math.round(minOrder * 100) !== minOrder * 100) { showMessage(byId('coupon-form-message'), 'Minimum order must be zero or more, with at most 2 decimals.'); return; }
  if (usageLimit !== null && (!Number.isInteger(usageLimit) || usageLimit < 1)) { showMessage(byId('coupon-form-message'), 'Usage limit must be a whole number above 0.'); return; }
  const payload = { code: form.elements.code.value.trim().toUpperCase(), type, value, min_order: minOrder, usage_limit: usageLimit, expires_at: utcDateTime(form.elements.expires_at.value), active: form.elements.active.checked };
  const submit = form.querySelector('[type="submit"]'); submit.disabled = true;
  try { await api(`/api/admin/coupons${editingCoupon ? `/${editingCoupon.id}` : ''}`, { method: editingCoupon ? 'PUT' : 'POST', body: JSON.stringify(payload) }); form.hidden = true; editingCoupon = null; await loadCoupons(); showMessage(byId('coupons-message'), 'Coupon saved.'); }
  catch (error) { showMessage(byId('coupon-form-message'), error.message); }
  finally { submit.disabled = false; }
});
byId('refresh-orders').addEventListener('click', loadOrders);
document.querySelectorAll('.order-filter').forEach(button => button.addEventListener('click', () => {
  selectedOrderStatus = button.dataset.status;
  document.querySelectorAll('.order-filter').forEach(tab => tab.classList.toggle('active', tab === button));
  renderOrders();
}));

document.querySelectorAll('.tab').forEach((tab) => tab.addEventListener('click', () => {
  document.querySelectorAll('.tab').forEach((item) => item.classList.toggle('active', item === tab));
  byId('products-view').hidden = tab.dataset.view !== 'products';
  byId('categories-view').hidden = tab.dataset.view !== 'categories';
  byId('prices-view').hidden = tab.dataset.view !== 'prices';
  byId('orders-view').hidden = tab.dataset.view !== 'orders';
  byId('coupons-view').hidden = tab.dataset.view !== 'coupons';
  showMessage(byId('global-message'));
  if (tab.dataset.view === 'orders') loadOrders();
  if (tab.dataset.view === 'coupons') loadCoupons();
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
byId('admin-forgot-link').addEventListener('click', (event) => {
  event.preventDefault();
  byId('login-form').hidden = true;
  byId('admin-forgot-form').hidden = false;
  showMessage(byId('admin-forgot-message'));
});
byId('admin-forgot-back').addEventListener('click', () => {
  byId('admin-forgot-form').hidden = true;
  byId('login-form').hidden = false;
});
byId('admin-forgot-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  showMessage(byId('admin-forgot-message'));
  try {
    const result = await api('/api/auth/forgot', { method: 'POST', body: JSON.stringify({ email: form.elements.email.value.trim() }) });
    showMessage(byId('admin-forgot-message'), result.message || "If this email has an account, we've sent a reset link.");
  } catch (error) { showMessage(byId('admin-forgot-message'), error.message); }
});
byId('admin-password-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const currentPassword = form.elements.currentPassword.value;
  const newPassword = form.elements.newPassword.value;
  showMessage(byId('admin-password-message'));
  if (newPassword.length < 8) { showMessage(byId('admin-password-message'), 'New password must be at least 8 characters.'); return; }
  if (newPassword !== form.elements.confirmPassword.value) { showMessage(byId('admin-password-message'), 'The new passwords do not match.'); return; }
  try {
    await api('/api/auth/change-password', { method: 'POST', body: JSON.stringify({ currentPassword, newPassword }) });
    form.reset();
    showMessage(byId('admin-password-message'), 'Your password has been changed.');
  } catch (error) { showMessage(byId('admin-password-message'), error.message); }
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
    try { await Promise.all([loadCategories(), loadProducts(), loadRules(), loadOrders(), loadCoupons()]); renderRules(); }
    catch (error) { showMessage(byId('global-message'), error.message); }
  } catch (error) {
    if (error.message === 'Failed to fetch') showMessage(byId('login-message'), 'Cannot reach the API. Make sure the server is running at http://localhost:4000.');
    setAccessScreen('login');
  }
}

checkSession();
