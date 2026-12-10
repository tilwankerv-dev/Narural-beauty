const API='http://localhost:4000';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const FALLBACK_IMAGE='data:image/svg+xml;utf8,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800"><rect width="800" height="800" fill="#e9e4da"/></svg>');
let products=[];
async function loadProducts(){
  try{
    const [cats,items]=await Promise.all([
      fetch(API+'/api/categories').then(r=>r.json()),
      fetch(API+'/api/products').then(r=>r.json())
    ]);
    const names=new Map(cats.map(c=>[c.id,c.name]));
    products=items.map(p=>({
      id:p.id,
      name:esc(p.name),
      category:names.get(p.category_id)||'',
      price:p.price,
      tag:p.stock<=0?'SOLD OUT':(p.on_sale?'SALE':'NEW'),
      rating:'New',
      image:esc(p.image_url||FALLBACK_IMAGE),
      tone:esc(names.get(p.category_id)||'')
    }));
  }catch(e){
    products=[];
    showToast('Could not load products. Please try again.');
  }
  renderProducts();
}
const cart=new Map();let activeCategory='All';let toastTimer;
const grid=document.querySelector('#product-grid');const drawer=document.querySelector('.cart-drawer');const overlay=document.querySelector('#overlay');
const money=n=>'₹'+n.toLocaleString('en-IN');
function renderProducts(){let list=products.filter(p=>activeCategory==='All'||p.category===activeCategory);const sort=document.querySelector('#sort-select').value;if(sort==='price-low')list.sort((a,b)=>a.price-b.price);if(sort==='price-high')list.sort((a,b)=>b.price-a.price);grid.innerHTML=list.map(p=>`<article class="product-card"><div class="product-image-wrap"><img class="product-image" src="${p.image}" alt="${p.name}" loading="lazy"><span class="badge">${p.tag}</span><button class="quick-add" data-add="${p.id}">Add to bag <span>＋</span></button></div><div class="product-info"><div><div class="product-title">${p.name}</div><div class="product-category">${p.tone}</div><div class="product-rating"><span>★</span>${p.rating}</div></div><div class="product-price">${money(p.price)}</div></div></article>`).join('');}
function updateCart(){const entries=[...cart.entries()].map(([id,qty])=>({product:products.find(p=>p.id===id),qty}));const count=entries.reduce((n,e)=>n+e.qty,0);const total=entries.reduce((n,e)=>n+e.product.price*e.qty,0);document.querySelector('.cart-count').textContent=count;document.querySelector('.drawer-count').textContent=`(${count})`;document.querySelector('.subtotal strong').textContent=money(total);const remaining=Math.max(999-total,0);document.querySelector('.shipping-message').textContent=remaining?`You’re ${money(remaining)} away from free shipping`:'You’ve unlocked free shipping ✳';document.querySelector('.progress-track span').style.width=`${Math.min(total/999*100,100)}%`;document.querySelector('.cart-items').innerHTML=entries.map(({product:p,qty})=>`<div class="cart-item"><img src="${p.image}" alt=""><div><h3>${p.name}</h3><small>${p.tone}</small><div class="quantity"><button data-qty="${p.id}" data-delta="-1" aria-label="Remove one ${p.name}">−</button><span>${qty}</span><button data-qty="${p.id}" data-delta="1" aria-label="Add one ${p.name}">+</button></div></div><span class="cart-item-price">${money(p.price*qty)}</span></div>`).join('');document.querySelector('.cart-empty').style.display=count?'none':'flex';document.querySelector('.cart-footer').style.display=count?'block':'none';}
function showToast(message){const el=document.querySelector('.toast');el.innerHTML=message;el.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove('show'),2200)}
function openCart(){drawer.classList.add('open');overlay.classList.add('open');document.body.style.overflow='hidden'}function closeCart(){drawer.classList.remove('open');overlay.classList.remove('open');document.body.style.overflow=''}
grid.addEventListener('click',e=>{const button=e.target.closest('[data-add]');if(!button)return;const id=Number(button.dataset.add);cart.set(id,(cart.get(id)||0)+1);updateCart();showToast(`${products.find(p=>p.id===id).name} added to your bag`) });
document.querySelector('.cart-items').addEventListener('click',e=>{const b=e.target.closest('[data-qty]');if(!b)return;const id=Number(b.dataset.qty),next=(cart.get(id)||0)+Number(b.dataset.delta);if(next<=0)cart.delete(id);else cart.set(id,next);updateCart()});
document.querySelectorAll('.category-tab').forEach(b=>b.addEventListener('click',()=>{document.querySelector('.category-tab.active')?.classList.remove('active');b.classList.add('active');activeCategory=b.dataset.category;renderProducts()}));
document.querySelectorAll('[data-category-link]').forEach(a=>a.addEventListener('click',()=>{const category=a.dataset.categoryLink;document.querySelectorAll('.category-tab').forEach(b=>b.classList.toggle('active',b.dataset.category===category));activeCategory=category;renderProducts();document.querySelector('.main-nav').classList.remove('open')}));
document.querySelector('#sort-select').addEventListener('change',renderProducts);document.querySelector('.cart-button').addEventListener('click',openCart);document.querySelector('.close-drawer').addEventListener('click',closeCart);overlay.addEventListener('click',closeCart);document.querySelector('.continue-shopping').addEventListener('click',()=>{closeCart();document.querySelector('#shop').scrollIntoView({behavior:'smooth'})});document.addEventListener('keydown',e=>{if(e.key==='Escape')closeCart()});
document.querySelector('.checkout-button').addEventListener('click',()=>showToast('Checkout will be available soon.'));
document.querySelector('#newsletter-form').addEventListener('submit',e=>{e.preventDefault();document.querySelector('.newsletter-message').textContent='You’re on the list. Welcome to the ritual ✳';e.target.reset()});
document.querySelector('.menu-toggle').addEventListener('click',()=>document.querySelector('.main-nav').classList.toggle('open'));
document.querySelector('.search-toggle').addEventListener('click',()=>{const query=prompt('What are you looking for?');if(!query)return;activeCategory='All';document.querySelectorAll('.category-tab').forEach(b=>b.classList.toggle('active',b.dataset.category==='All'));const match=products.filter(p=>`${p.name} ${p.category} ${p.tone}`.toLowerCase().includes(query.toLowerCase()));grid.innerHTML=match.length?match.map(p=>`<article class="product-card"><div class="product-image-wrap"><img class="product-image" src="${p.image}" alt="${p.name}"><span class="badge">${p.tag}</span><button class="quick-add" data-add="${p.id}">Add to bag ＋</button></div><div class="product-info"><div><div class="product-title">${p.name}</div><div class="product-category">${p.tone}</div><div class="product-rating"><span>★</span>${p.rating}</div></div><div class="product-price">${money(p.price)}</div></div></article>`).join(''):'<p>No products found. Try another search.</p>';document.querySelector('#shop').scrollIntoView({behavior:'smooth'})});
document.querySelector('.account-button').addEventListener('click',()=>showToast('Account sign-in is coming soon.'));
loadProducts();updateCart();
