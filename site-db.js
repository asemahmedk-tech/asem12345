import {ready, auth, db, A, F, el, authError} from './fb.js';
const S = window.SITE, $ = s => document.querySelector(s), val = s => $(s).value.trim();
if (ready && S) {
  const uid = () => auth.currentUser ? auth.currentUser.uid : null;
  const note = (after, text) => {
    let p = $('#db-note-' + after.id);
    if (!p) { p = el('p', {id: 'db-note-' + after.id, role: 'status'}); after.after(p); }
    p.textContent = text;
  };
  const save = (name, data) => F.addDoc(F.collection(db, name), {...data, uid: uid(), createdAt: F.serverTimestamp()});

  // المنتجات من قاعدة البيانات (لو فاضية بتفضل المنتجات الأصلية)
  F.onSnapshot(F.query(F.collection(db, 'products'), F.orderBy('order')), snap => {
    if (snap.empty) return;
    S.D.products.splice(0, S.D.products.length, ...snap.docs.map(d => { const p = d.data(); if (typeof p.img === 'string') p.img = p.img.replace(/^img\//, ''); return p; }));
    S.D.products.forEach(p => { p._off = offOf(p); });
    S.render(); S.route();
  }, e => console.warn(e));

  // العروض: خصم على منتجات محددة أو على الكل
  let OFF = [];
  const offOf = p => { const now = Date.now(); let best = 0;
    for (const o of OFF) { if (o.active === false || (o.until && o.until < now)) continue;
      if (o.all || (o.titles || []).includes(p.title)) best = Math.max(best, o.percent || 0); }
    return best; };
  F.onSnapshot(F.collection(db, 'offers'), snap => {
    OFF = snap.docs.map(d => d.data());
    S.D.products.forEach(p => { p._off = offOf(p); });
    S.render(); S.route();
  }, e => console.warn(e));

  // رسالة تأكيد استلام الطلب للعميل
  const showOk = id => {
    const en = document.documentElement.lang === 'en', mk = (tag, text, css) => { const e = document.createElement(tag); e.textContent = text; if (css) e.style.cssText = css; return e; };
    let b = $('#o-ok'); if (!b) { b = document.createElement('div'); b.id = 'o-ok'; b.setAttribute('role', 'status'); $('#cart-send').before(b); }
    b.style.cssText = 'background:#e8f5e0;border:2px solid #2f6b1a;border-radius:12px;padding:14px;margin:12px 0;text-align:center;color:#1f2a17';
    const again = mk('button', en ? 'New order' : 'طلب جديد', 'margin-top:8px;padding:8px 16px;border-radius:999px;border:2px solid #2f6b1a;background:#fff;color:#2f6b1a;font:inherit;font-weight:700;cursor:pointer');
    again.type = 'button';
    again.addEventListener('click', () => { try { localStorage.removeItem('cart'); } catch (e) {} location.hash = '#products'; location.reload(); });
    b.replaceChildren(mk('div', en ? '✓ Your order was received' : '✓ تم استلام طلبك', 'font-weight:700;font-size:1.15em'),
      mk('div', (en ? 'Order number: #' : 'رقم الطلب: #') + id.slice(0, 6).toUpperCase(), 'margin:6px 0;font-weight:700'),
      mk('div', en ? 'We will call you on your phone number to confirm the price and delivery.' : 'هنكلمك على رقم الهاتف لتأكيد السعر والتوصيل.'), again);
    b.scrollIntoView({behavior: 'smooth', block: 'center'});
  };

  // الطلبات
  $('#cart-send').addEventListener('click', () => {
    const name = val('#o-name'), phone = val('#o-phone'), address = val('#o-addr'), list = S.cartList();
    if (!list.length || !name || !phone || !address) return;
    const items = list.map(({p, q}) => ({title: p.title, qty: q, price: S.pr(p)}));
    save('orders', {name, phone, address: address + (window.__loc ? '\n📍 https://maps.google.com/?q=' + window.__loc.lat.toFixed(6) + ',' + window.__loc.lng.toFixed(6) : ''), email: val('#o-mail'), items, status: 'new',
      total: items.reduce((a, i) => a + i.price * i.qty, 0), pay: $('input[name="o-pay"]:checked').value})
      .then(ref => { note($('#cart-send'), 'طلبك اتسجل ✓'); showOk(ref.id); })
      .catch(() => note($('#cart-send'), 'الطلب ماتسجلش، ابعته على واتساب'));
  });

  // الشكاوى والاقتراحات
  $('#fb-form').addEventListener('submit', () => {
    const name = val('#f-name'), message = val('#f-msg');
    if (name && message) save('messages', {name, message, phone: val('#f-phone'), type: $('#f-type').value}).catch(console.warn);
  });

  // التقييمات (capture علشان نقرأ قبل ما الصفحة تترسم من جديد)
  document.addEventListener('click', e => {
    const b = e.target.closest('.rate .btn'); if (!b) return;
    const box = b.closest('.rate'), stars = box.querySelectorAll('.stars .on').length;
    const m = /^#item-(\d+)$/.exec(location.hash), p = m && S.D.products[+m[1]];
    if (p && stars) save('ratings', {product: p.title, stars, comment: box.querySelector('textarea').value.trim()}).catch(console.warn);
  }, true);

  // حسابات العملاء
  const dlg = $('#login-dlg'), old = $('#login'), btn = old.cloneNode(true);
  old.replaceWith(btn);
  const label = () => { btn.textContent = auth.currentUser ? 'حسابي' : 'تسجيل الدخول'; };
  const field = (t, type, ac) => { const i = el('input', {type, autocomplete: ac}); return [el('label', {}, [t, i]), i]; };
  const close = el('button', {type: 'button', text: 'إغلاق', on: {click: () => dlg.close()}});
  async function view() {
    const u = auth.currentUser, box = $('#ld-c');
    $('#ld-title').textContent = u ? 'حسابي' : 'تسجيل الدخول';
    if (!u) {
      const [le, mail] = field('الإيميل', 'email', 'email'), [lp, pass] = field('كلمة السر', 'password', 'current-password');
      const err = el('p', {class: 'lerr', role: 'alert'});
      const run = f => f().then(() => dlg.close()).catch(x => { err.textContent = authError(x); });
      box.replaceChildren(le, lp, err, el('div', {class: 'dact'}, [
        el('button', {type: 'button', class: 'go', text: 'دخول', on: {click: () => run(() => A.signInWithEmailAndPassword(auth, mail.value.trim(), pass.value))}}),
        el('button', {type: 'button', text: 'حساب جديد', on: {click: () => run(() => A.createUserWithEmailAndPassword(auth, mail.value.trim(), pass.value))}}),
        el('button', {type: 'button', text: 'نسيت كلمة السر', on: {click: () => A.sendPasswordResetEmail(auth, mail.value.trim()).then(() => { err.textContent = 'بعتنالك رابط على الإيميل'; }).catch(x => { err.textContent = authError(x); })}}),
        close]));
      return;
    }
    const list = el('div', {}, [el('p', {text: 'جاري تحميل طلباتك...'})]);
    box.replaceChildren(el('p', {text: u.email}), el('h4', {text: 'طلباتي'}), list, el('div', {class: 'dact'}, [
      el('button', {type: 'button', text: 'تسجيل الخروج', on: {click: () => A.signOut(auth).then(() => dlg.close())}}), close]));
    try {
      const snap = await F.getDocs(F.query(F.collection(db, 'orders'), F.where('uid', '==', u.uid)));
      const st = {new: 'جديد', confirmed: 'مؤكد', processing: 'جاري التجهيز', done: 'تم التسليم', cancelled: 'ملغي'};
      const rows = snap.docs.map(d => d.data()).sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
      list.replaceChildren(...(rows.length ? rows.map(o => el('p', {text: o.items.map(i => i.title + ' × ' + i.qty).join('، ') + ' — ' + (st[o.status] || o.status)})) : [el('p', {text: 'مفيش طلبات لسه'})]));
    } catch (e) { list.replaceChildren(el('p', {text: 'مقدرناش نحمل الطلبات'})); }
  }
  btn.addEventListener('click', () => { view(); dlg.showModal(); });
  A.onAuthStateChanged(auth, u => { label(); if (u && !val('#o-mail')) $('#o-mail').value = u.email; });
  $('#lang').addEventListener('click', label);
}
