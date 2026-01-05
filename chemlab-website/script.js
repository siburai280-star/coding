// Enhanced front-end script: editing, export, search, cart, modal, mobile nav
(function(){
  // small helpers
  const q = (s, root=document) => root.querySelector(s);
  const qa = (s, root=document) => Array.from(root.querySelectorAll(s));

  function makeEditable(el){ el.contentEditable = true; el.classList.add('edit-inline'); el.focus(); }
  function disableEditable(el){ el.contentEditable = false; el.classList.remove('edit-inline'); }
  function exportHTML(filename){ const doc = document.documentElement.outerHTML; const blob = new Blob([doc], {type: 'text/html'}); const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = filename || (document.title.replace(/\s+/g,'_') + '.html'); document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url); }

  // Simple search across labs and store items
  function wireSearch(){
    const input = q('#site-search'); if(!input) return;
    input.addEventListener('input', ()=>{
      const value = input.value.trim().toLowerCase();
      // filter labs
      qa('.labs li').forEach(li => {
        const text = li.textContent.toLowerCase();
        li.style.display = text.includes(value) ? '' : 'none';
      });
      // filter store
      qa('.store-item').forEach(it => {
        const name = (it.dataset.name || '').toLowerCase();
        it.style.display = name.includes(value) ? '' : 'none';
      });
    });
  }

  // Simple modal for lab details
  function createModal(){
    let modal = q('.modal');
    if(!modal){
      modal = document.createElement('div'); modal.className = 'modal';
      modal.innerHTML = '<div class="panel" role="dialog"><button class="close">Close</button><div class="body"></div></div>';
      modal.setAttribute('aria-hidden','true');
      document.body.appendChild(modal);
      modal.addEventListener('click', (e)=>{ if(e.target === modal || e.target.classList.contains('close')){ modal.classList.remove('show'); const panel = modal.querySelector('.panel'); if(panel) panel.removeAttribute('aria-modal'); } });
      // ensure close toggles aria-hidden and set aria-modal when open; focus the close button
      const observer = new MutationObserver((m)=>{ const isShown = modal.classList.contains('show'); modal.setAttribute('aria-hidden', isShown ? 'false' : 'true'); const panel = modal.querySelector('.panel'); if(panel){ if(isShown){ panel.setAttribute('aria-modal','true'); const close = panel.querySelector('.close'); if(close) close.focus(); } else { panel.removeAttribute('aria-modal'); } } });
      observer.observe(modal, { attributes: true, attributeFilter: ['class'] });
    }
    return modal;
  }
  function openModal(html){ const m = createModal(); q('.modal .body').innerHTML = html; m.classList.add('show'); }

  // Cart implementation (client + server sync)
  const Cart = {
    items: {},
    async add(id, name, price){ const p = parseFloat(price); if(!this.items[id]) this.items[id] = {id,name,price:p,qty:0}; this.items[id].qty++; this.save(); await fetch('/api/cart/add', {method:'POST',headers:{'content-type':'application/json'},body: JSON.stringify({id,name,price:p,qty:1})}); this.render(); },
    remove(id){ delete this.items[id]; this.save(); fetch('/api/cart/clear', {method:'POST'}); this.render(); },
    qty(id, n){ if(this.items[id]) this.items[id].qty = n; if(this.items[id].qty<=0) this.remove(id); else { this.save(); this.render(); } },
    clear(){ this.items = {}; this.save(); fetch('/api/cart/clear', {method:'POST'}); this.render(); },
    save(){ localStorage.setItem('chemlab_cart', JSON.stringify(this.items)); },
    async load(){ const s = localStorage.getItem('chemlab_cart'); this.items = s ? JSON.parse(s) : {}; try{ const res = await fetch('/api/cart'); if(res.ok){ const server = await res.json(); Object.entries(server).forEach(([id,it])=>{ if(!this.items[id]) this.items[id] = it; else this.items[id].qty = (this.items[id].qty||0) + (it.qty||0); }); this.save(); } }catch(e){} }, 
    total(){ return Object.values(this.items).reduce((s,i)=>s + i.price * i.qty, 0); },
    count(){ return Object.values(this.items).reduce((s,i)=>s + i.qty, 0); },
    render(){ const fab = q('#cart-fab'); if(fab) fab.textContent = `Cart (${this.count()})`;
      const panel = q('#cart-panel'); if(!panel) return; panel.innerHTML = '';
      if(this.count()===0){ panel.innerHTML = '<div class="card">Cart is empty</div>'; return; }
      Object.values(this.items).forEach(i => {
        const div = document.createElement('div'); div.className = 'cart-item'; div.innerHTML = `<div><strong>${i.name}</strong> <div class="muted">$${i.price.toFixed(2)}</div></div><div><input type="number" min="0" value="${i.qty}" data-id="${i.id}" style="width:56px"> <button data-remove="${i.id}">Remove</button></div>`;
        panel.appendChild(div);
      });
      const footer = document.createElement('div'); footer.className='card'; footer.style.marginTop='8px'; footer.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center"><strong>Total</strong><div>$${this.total().toFixed(2)}</div></div><div style="margin-top:8px;text-align:right"><button id="clear-cart">Clear</button> <button id="checkout">Checkout</button></div>`;
      panel.appendChild(footer);
      // wire qty/change/remove
      qa('#cart-panel input[type=number]').forEach(inp => inp.addEventListener('change', (e)=>{ const id = e.target.dataset.id; Cart.qty(id, parseInt(e.target.value)||0); }));
      qa('#cart-panel button[data-remove]').forEach(b=> b.addEventListener('click', e=> Cart.remove(e.target.dataset.remove)));
      const clear = q('#clear-cart'); if(clear) clear.addEventListener('click', ()=> Cart.clear());
      const checkout = q('#checkout'); if(checkout) checkout.addEventListener('click', async ()=> {
        const items = Object.values(Cart.items).map(i => ({id:i.id,name:i.name,price:i.price,qty:i.qty}));
        try{
          const res = await fetch('/api/create-checkout-session', {method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({items})});
          const json = await res.json();
          if(json.url){ window.location = json.url; }
          else { alert('Checkout failed: ' + (json.error || 'Unknown')); }
        }catch(e){ alert('Checkout error: ' + e.message); }
      });
    }
  };

  // Wire store: load items from /api/items and render enhanced product grid
  async function wireStore(){
    const grid = q('#product-grid'); if(!grid) return; grid.setAttribute('role','list'); grid.setAttribute('aria-label','Products');
    // controls
    const search = q('#store-search'); const sort = q('#store-sort'); const count = q('#store-count');
    const facetCats = qa('.facet-cat'); const inStock = q('#filter-stock'); const priceFilter = q('#filter-price'); const priceVal = q('#filter-price-val'); const loadMore = q('#load-more');
    let page = 0; const pageSize = 12; let filteredItems = []; 

    let items = await fetch('/api/items').then(r => r.json()).catch(()=>[]);
    // enrich items with ratings (if missing)
    items = items.map(it => ({...it, rating: it.rating || (3 + Math.round(Math.random()*20)/10), reviews: it.reviews || []}));

    function renderList(list, append=false){
      if(!append) grid.innerHTML = '';
      const start = page * pageSize; const slice = list.slice(start, start + pageSize);
      slice.forEach(it => {
        const div = document.createElement('div'); div.className = 'product-card'; div.dataset.id = it.id; div.dataset.name = it.name; div.dataset.price = it.price; div.setAttribute('role','listitem'); div.tabIndex = 0; div.innerHTML = `
          <img class="thumb" src="${it.image}" loading="lazy" alt="${it.name}">
          <div class="title">${it.name}</div>
          <div class="muted">${it.description || ''}</div>
          <div style="display:flex;justify-content:space-between;align-items:center;gap:12px">
            <div class="price">$${parseFloat(it.price).toFixed(2)}</div>
            <div class="rating">${renderStars(it.rating)} <span class="muted">(${(it.reviews||[]).length})</span></div>
          </div>
          <div class="product-actions">
            <button class="buy" data-id="${it.id}" aria-label="Add ${it.name} to cart">Add to cart</button>
            <button class="quick-view" data-id="${it.id}" aria-label="Quick view ${it.name}">Quick view</button>
          </div>`;
        grid.appendChild(div);
      });
      count.textContent = list.length;
      if(loadMore) loadMore.style.display = ((start + pageSize) < list.length) ? '' : 'none';
      qa('.buy').forEach(b => b.addEventListener('click', async (e)=>{ const id = b.dataset.id; const parent = b.closest('.product-card'); const name = parent.dataset.name || 'Item'; const price = parent.dataset.price || '0'; await Cart.add(id,name,price); }));
      qa('.quick-view').forEach(b => b.addEventListener('click', (e)=>{ const id = b.dataset.id; const it = items.find(x=>x.id===id); openProductModal(it); }));
    }

    function applyFilters(){
      page = 0; let list = [...items];
      const qv = (search && search.value) ? search.value.trim().toLowerCase() : '';
      if(qv){ list = list.filter(i => (i.name+ ' ' + (i.description||'')).toLowerCase().includes(qv)); }
      if(inStock && inStock.checked){ list = list.filter(i => i.in_stock !== false); }
      const selectedCats = facetCats.filter(c => c.checked).map(c => c.dataset.cat.toLowerCase());
      if(selectedCats.length){ list = list.filter(i => selectedCats.includes((i.category||'').toLowerCase())); }
      if(priceFilter){ const maxp = parseFloat(priceFilter.value||'0') || 0; list = list.filter(i => parseFloat(i.price || 0) <= maxp); }
      const s = sort ? sort.value : 'popular';
      if(s === 'price_asc') list.sort((a,b)=>parseFloat(a.price)-parseFloat(b.price));
      else if(s === 'price_desc') list.sort((a,b)=>parseFloat(b.price)-parseFloat(a.price));
      else if(s === 'rating') list.sort((a,b)=>b.rating - a.rating);
      filteredItems = list; renderList(filteredItems, false);
    }

    // wire controls
    if(search) search.addEventListener('input', applyFilters);
    if(sort) sort.addEventListener('change', applyFilters);
    if(inStock) inStock.addEventListener('change', applyFilters);
    if(priceFilter){ priceVal.textContent = priceFilter.value; priceFilter.addEventListener('input', ()=>{ priceVal.textContent = priceFilter.value; applyFilters(); }); }

    // facets: compute counts and wire checkboxes
    const counts = items.reduce((m,i)=>{ const c=(i.category||'consumables').toLowerCase(); m[c] = (m[c]||0) + 1; return m; }, {});
    qa('.facet-count').forEach(span => { const c = span.dataset.cat; span.textContent = counts[c] || 0; span.closest('label').style.display = (counts[c]||0) ? '' : 'none'; });
    facetCats.forEach(cb => cb.addEventListener('change', applyFilters));

    // load-more
    if(loadMore) loadMore.addEventListener('click', (e)=>{ e.preventDefault(); page++; renderList(filteredItems, true); });

    // initial render
    applyFilters();
  }

  function renderStars(r){ const full = Math.floor(r); const half = (r-full)>=0.5; let s=''; for(let i=0;i<full;i++) s += '★'; if(half) s += '½'; while(s.length<5) s += '☆'; return `<span title="${r.toFixed(1)}">${s}</span>`; }

  function openProductModal(it){ const m = createModal(); m.classList.add('product-modal'); const reviews = (it.reviews||[]).map(rv=>`<div class="card"><strong>${rv.name}</strong><div class="muted">${rv.text}</div></div>`).join('') || '<div class="muted">No reviews yet</div>';
    m.querySelector('.panel').innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center"><h3>${it.name}</h3><button class="close">Close</button></div><div class="product-body"><div><img src="${it.image}" alt="${it.name}" style="width:100%;border-radius:8px;margin-bottom:8px"><div class="muted">${it.description||''}</div><div style="margin-top:8px"><strong>Price</strong><div class="price">$${parseFloat(it.price).toFixed(2)}</div></div><div style="margin-top:12px"><button id="pv-add" class="">Add to cart</button> <a class="quick-view" href="#" id="pv-checkout">Buy now</a></div></div><div><h4>Reviews</h4><div class="product-reviews">${reviews}</div></div></div>`;
    m.classList.add('show'); const add = m.querySelector('#pv-add'); if(add) add.addEventListener('click', async ()=>{ await Cart.add(it.id,it.name,it.price); m.classList.remove('show'); }); const buy = m.querySelector('#pv-checkout'); if(buy) buy.addEventListener('click', async (e)=>{ e.preventDefault(); const res = await fetch('/api/create-checkout-session', {method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({items:[{id:it.id,name:it.name,price:it.price,qty:1}]})}); const json = await res.json(); if(json.url) window.location = json.url; else alert('Checkout failed'); }); }

  // Homepage interactions: carousel and counters
  function wireHome(){
    // carousel
    const track = q('.carousel-track'); if(track){
      let pos = 0; const cards = qa('.carousel .card', track); const step = cards[0] ? cards[0].offsetWidth + 12 : 180;
      const prev = q('.carousel .prev'); const next = q('.carousel .next');
      const slide = (d)=>{ pos = Math.max(0, Math.min(pos + d, Math.max(0, (cards.length * step) - track.offsetWidth))); track.scrollTo({left: pos, behavior:'smooth'}); };
      if(prev) prev.addEventListener('click', ()=> slide(-step)); if(next) next.addEventListener('click', ()=> slide(step));
      // auto-advance
      let auto = setInterval(()=> slide(step), 4500);
      [prev,next, track].forEach(el => el && el.addEventListener('mouseenter', ()=> clearInterval(auto)));
      [prev,next, track].forEach(el => el && el.addEventListener('mouseleave', ()=> auto = setInterval(()=> slide(step), 4500)));
      window.addEventListener('resize', ()=> { pos = 0; track.scrollTo({left:0}); });
    }
    // counters
    qa('.stat .num').forEach(n => { const target = parseInt(n.dataset.target || '0'); let cur=0; const step = Math.max(1, Math.floor(target/40)); const iv = setInterval(()=>{ cur += step; if(cur>=target){ n.textContent = target; clearInterval(iv);} else n.textContent = cur; }, 30); });

    // newsletter
    const nl = q('#newsletter'); if(nl){ nl.addEventListener('submit', async (e)=>{ e.preventDefault(); const email = q('#nl-email').value.trim(); const msg = q('#nl-msg'); msg.textContent = 'Subscribing...'; try{ const res = await fetch('/api/newsletter', {method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({email})}); const json = await res.json(); if(json.ok) msg.textContent = 'Thanks — check your inbox!'; else msg.textContent = 'Subscription failed'; }catch(err){ msg.textContent = 'Subscription error'; } }); }
  }

  // Lab interactions: tabs, accordion, gallery
  function wireLabInteractions(){
    // Tabs
    qa('.tabs').forEach(tabs => {
      tabs.setAttribute('role','tablist');
      const buttons = qa('.tab', tabs);
      buttons.forEach(btn => {
        btn.setAttribute('role','tab');
        btn.tabIndex = 0;
        const tabId = btn.dataset.tab;
        btn.addEventListener('click', (e) => {
          buttons.forEach(b=> b.classList.remove('active'));
          buttons.forEach(b=> b.setAttribute('aria-selected','false'));
          btn.classList.add('active');
          btn.setAttribute('aria-selected','true');
          const container = tabs.parentElement;
          qa('.tab-content', container).forEach(tc => { const isOpen = tc.id === 'panel-' + tabId; tc.style.display = isOpen ? '' : 'none'; tc.setAttribute('aria-hidden', isOpen ? 'false' : 'true'); });
        });
        btn.addEventListener('keydown', (e)=>{ if(e.key === 'ArrowRight' || e.key === 'ArrowLeft' || e.key === 'Home' || e.key === 'End'){ e.preventDefault(); const idx = buttons.indexOf(btn); let next = idx; if(e.key === 'ArrowRight') next = (idx + 1) % buttons.length; if(e.key === 'ArrowLeft') next = (idx - 1 + buttons.length) % buttons.length; if(e.key === 'Home') next = 0; if(e.key === 'End') next = buttons.length - 1; buttons[next].focus(); } });
        btn.addEventListener('keypress', (e)=>{ if(e.key === 'Enter' || e.key === ' ') { e.preventDefault(); btn.click(); } });
      });
    });

    // Accordions
    qa('.accordion').forEach(acc => {
      qa('.item', acc).forEach(item => {
        const head = q('.head', item);
        const body = q('.body', item);
        if(!head || !body) return;
        head.setAttribute('role','button');
        head.tabIndex = 0;
        const toggle = ()=>{
          const open = item.classList.toggle('open');
          body.style.display = open ? '' : 'none';
          const sig = head.querySelector('div:last-child'); if(sig) sig.textContent = open ? '−' : '+';
          head.setAttribute('aria-expanded', open ? 'true' : 'false');
        };
        head.addEventListener('click', toggle);
        head.addEventListener('keypress', (e) => { if(e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
        if(!item.classList.contains('open')) body.style.display='none'; else head.setAttribute('aria-expanded','true');
      });
    });

    // Galleries
    qa('.gallery').forEach(g => {
      const imgs = qa('img', g);
      const parent = g.closest('.lab-hero');
      let main = q('.gallery-main img', parent) || q('.gallery-main', parent);
      imgs.forEach(img => {
        img.tabIndex = 0; img.loading = 'lazy';
        img.addEventListener('click', ()=>{
          if(!main) return;
          if(main.tagName === 'IMG') main.src = img.src;
          else main.style.backgroundImage = `url(${img.src})`;
          imgs.forEach(im => im.classList.remove('active'));
          img.classList.add('active');
        });
        img.addEventListener('keypress', (e)=>{ if(e.key === 'Enter') img.click(); });
      });
      if(imgs.length && !qa('.img.active', g).length) imgs[0].classList.add('active');
    });

    // Smooth scroll on tab change
    qa('.tab').forEach(t => t.addEventListener('click', ()=>{ t.closest('.lab-hero')?.scrollIntoView({behavior:'smooth', block:'start'}); }));
  }

  function wireBookings(){
    qa('[id^="book-lab"]').forEach(btn => {
      btn.addEventListener('click', (e)=>{
        e.preventDefault();
        const lab = btn.dataset.lab || btn.id.replace(/^book-lab-?/,'').replace(/-/g,' ');
        openModal(`<h3>Request booking — ${lab}</h3><form id="booking-form" class="card" style="display:flex;flex-direction:column;gap:8px"><label>Name<br><input name="name" required></label><label>Email<br><input name="email" type="email" required></label><label>Date<br><input name="date" type="date" required></label><label>Time<br><input name="time" type="time"></label><label>Notes<br><textarea name="notes" rows="3"></textarea></label><div style="text-align:right"><button type="submit">Request</button></div></form>`);
        const form = q('#booking-form');
        if(form){
          form.addEventListener('submit', async (ev)=>{
            ev.preventDefault();
            const fd = new FormData(form); const payload = Object.fromEntries(fd.entries()); payload.lab = lab;
            try{
              const res = await fetch('/api/bookings', {method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify(payload)});
              const json = await res.json();
              if(json.ok){ alert('Booking requested — we will contact you'); createModal().classList.remove('show'); }
              else alert('Booking failed: ' + (json.error||'Unknown'));
            }catch(e){ alert('Booking error: '+e.message); }
          });
        }
      });
    });
  }

  // Team modal wiring (placeholder bios)
  function wireTeam(){
    qa('.team-member').forEach(card => {
      card.addEventListener('click', (e)=>{
        const name = card.dataset.name || card.querySelector('h4')?.textContent || 'Team member';
        const title = card.dataset.title || card.querySelector('.muted')?.textContent || '';
        const bio = card.dataset.bio || 'Profile details coming soon.';
        openModal(`<h3>${name}</h3><p><em>${title}</em></p><p>${bio}</p>`);
      });
      const btn = card.querySelector('.view-profile');
      if(btn) btn.addEventListener('click', (e)=>{ e.stopPropagation(); card.click(); });
    });
  }

  function wireThemeToggle(){
    const t = q('#theme-toggle'); if(!t) return;
    const apply = (mode) => { document.body.classList.toggle('theme-light', mode === 'light'); t.textContent = mode === 'light' ? '🌙' : '☀️'; t.setAttribute('aria-pressed', mode === 'light'); localStorage.setItem('theme', mode); };
    const saved = localStorage.getItem('theme') || 'dark'; apply(saved);
    t.addEventListener('click', ()=>{ const cur = document.body.classList.contains('theme-light') ? 'light' : 'dark'; apply(cur === 'light' ? 'dark' : 'light'); });
  }

  function registerServiceWorker(){ if('serviceWorker' in navigator){ navigator.serviceWorker.register('/service-worker.js').then(()=>console.log('service worker registered')).catch(e=>console.warn('service worker failed', e)); } }

  // Mobile nav toggle
  function wireNavToggle(){ const t = q('#nav-toggle'); if(!t) return; t.addEventListener('click', ()=>{
    const nav = t.parentElement; qa('a', nav).forEach(a=> a.style.display = a.style.display === 'inline-block' ? 'none' : 'inline-block');
  }); }

  // Quick lab modal demo: clicking lab names opens modal with details
  function wireLabs(){ qa('.labs a').forEach(a => a.addEventListener('click', (e)=>{
    e.preventDefault(); const href = a.getAttribute('href'); openModal(`<h3>${a.textContent}</h3><p>Open <a href="${href}">the page</a> or edit inline.</p>`);
  })); }

  // Page editing and export glue
  function wireEditExport(){ qa('.edit').forEach(btn => btn.addEventListener('click', ()=>{
    const art = q('#content') || q('main'); if(!art) return; if(art.isContentEditable){ disableEditable(art); btn.textContent='Edit'; } else { makeEditable(art); btn.textContent='Save'; }
  })); qa('.export').forEach(btn => btn.addEventListener('click', ()=> exportHTML())); const ep = q('#edit-page'); if(ep) ep.addEventListener('click', ()=>{ const el = q('#intro'); if(!el) return; if(el.isContentEditable){ disableEditable(el); ep.textContent='Edit'; } else { makeEditable(el); ep.textContent='Save'; }}); const exportPage = q('#export-page'); if(exportPage) exportPage.addEventListener('click', ()=> exportHTML());
  }

  // Wire everything up
  function wirePage(){ wireEditExport(); wireSearch(); wireStore(); wireNavToggle(); wireLabs(); wireLabInteractions(); wireBookings(); wireThemeToggle(); registerServiceWorker(); (async ()=>{ await Cart.load(); Cart.render(); })(); wireTeam(); wireHome();
    const fab = q('#cart-fab'); if(fab) fab.addEventListener('click', ()=> { const panel = q('#cart-panel'); if(panel) panel.classList.toggle('open'); });
    // hero CTAs
    const ctaExplore = q('#cta-explore'); if(ctaExplore) ctaExplore.addEventListener('click', ()=> { location.href = 'lab1.html'; });
    const ctaStore = q('#cta-store'); if(ctaStore) ctaStore.addEventListener('click', ()=> { location.href = 'store.html'; });
    const saveServer = q('#save-server'); if(saveServer) saveServer.addEventListener('click', async ()=>{
      const html = document.documentElement.outerHTML;
      try{
        const res = await fetch('/api/save-page', {method:'POST',headers:{'content-type':'application/json'},body: JSON.stringify({path:'saved_index.html', html})});
        const json = await res.json(); if(json.ok) alert('Saved to server: '+json.saved); else alert('Save failed');
      }catch(e){ alert('Save failed (no backend running): '+e.message); }
    });
  }

  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wirePage);
  else wirePage();
})();
