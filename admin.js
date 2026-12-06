import {ready, auth, db, A, F, el, authError} from './fb.js';
const m = document.getElementById('m');
const CATS = {pesticides: 'المبيدات والأسمدة', networks: 'الشبكات', equipment: 'المعدات', seedlings: 'الشتلات'};
let stop = () => {}, seed = {products: [], subs: []};
const btn = (text, f) => el('button', {type: 'button', text, on: {click: () => Promise.resolve(f()).catch(e => alert('ماتمش الحفظ: ' + (e.code || e.message)))}});
const field = (t, i) => el('label', {}, [t, i]);
const input = (value = '', type = 'text') => { const i = el('input', {type}); if (type !== 'file') i.value = value; return i; };
const select = (opts, value) => { const s = el('select', {}, opts.map(([v, t]) => el('option', {value: v, text: t}))); s.value = value ?? opts[0][0]; return s; };
const when = d => d.createdAt?.toDate ? d.createdAt.toDate().toLocaleString('ar-EG') : '';

async function shrink(file) {
  const img = await createImageBitmap(file), k = Math.min(1, 700 / Math.max(img.width, img.height));
  const c = el('canvas'); c.width = img.width * k; c.height = img.height * k;
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', .8);
}

function productForm(id, p, all, back) {
  const title = input(p.title), desc = input(p.desc), price = input(p.price), file = input('', 'file');
  file.accept = 'image/*';
  const cat = select(Object.entries(CATS), p.cat);
  const sub = select([['', 'بدون'], ...seed.subs.map(s => [s.id, s.title])], p.sub || '');
  const stock = select([['in', 'متوفر'], ['out', 'غير متوفر']], p.stock === 'out' ? 'out' : 'in');
  m.replaceChildren(el('h2', {text: id ? 'تعديل منتج' : 'منتج جديد'}), field('الاسم', title), field('الوصف', desc), field('السعر بالجنيه', price),
    field('القسم', cat), field('القسم الفرعي', sub), field('الحالة', stock), field('الصورة', file),
    btn('حفظ', async () => {
      const t = title.value.trim();
      if (!t) return alert('اكتب اسم المنتج');
      if (all.some(d => d.id !== id && d.data().title === t)) return alert('فيه منتج بنفس الاسم');
      const data = {...p, title: t, desc: desc.value.trim(), price: price.value.trim(), cat: cat.value, sub: sub.value, stock: stock.value, order: p.order ?? Date.now()};
      // لو الاسم أو الوصف اتغير، الترجمة القديمة مش هتبقى صح
      if (t !== p.title) delete data.titleEn;
      if (data.desc !== p.desc) delete data.descEn;
      if (file.files[0]) { data.img = await shrink(file.files[0]); data.fit = true; }
      await F.setDoc(id ? F.doc(db, 'products', id) : F.doc(F.collection(db, 'products')), data);
      back();
    }), btn('إلغاء', back));
}

// تغيير حالة الطلب + ربطه بالمخزن: التأكيد بينقّص الكمية، والإلغاء بيرجّعها (مرة واحدة بس)
const HOLD = ['confirmed', 'processing', 'done'];
async function setStatus(ref, status) {
  const want = HOLD.includes(status), o = (await F.getDoc(ref)).data(), ids = {};
  if (want && !o.stockDeducted) {
    const ps = await F.getDocs(F.collection(db, 'products'));
    ps.docs.forEach(d => { ids[d.data().title] = d.id; });
    const items = o.items || [], lost = items.filter(i => !ids[i.title]).map(i => i.title);
    const short = items.filter(i => { const d = ps.docs.find(x => x.id === ids[i.title]); return d && (d.data().qty ?? 0) < i.qty; }).map(i => i.title);
    if (short.length && !confirm('الكمية في المخزن مش كفاية لـ: ' + short.join('، ') + '\nتكمل وتخصم المتاح بس؟')) return false;
    if (lost.length) alert('المنتجات دي مش لاقيها في المخزن فماتخصمتش: ' + lost.join('، '));
  }
  await F.runTransaction(db, async tx => {
    const od = (await tx.get(ref)).data();
    if (want && !od.stockDeducted) {
      const items = (od.items || []).filter(i => ids[i.title]);
      const snaps = await Promise.all(items.map(i => tx.get(F.doc(db, 'products', ids[i.title]))));
      const done = [];
      snaps.forEach((s, k) => {
        const have = s.data().qty ?? 0, take = Math.min(have, items[k].qty), left = have - take;
        tx.update(s.ref, {qty: left, stock: left > 0 ? 'in' : 'out'});
        done.push({id: ids[items[k].title], qty: take});
      });
      tx.update(ref, {status, stockDeducted: true, deducted: done});
    } else if (!want && od.stockDeducted) {
      const back = od.deducted || [];
      const snaps = await Promise.all(back.map(x => tx.get(F.doc(db, 'products', x.id))));
      snaps.forEach((s, k) => {
        if (!s.exists()) return;
        const n = (s.data().qty ?? 0) + back[k].qty;
        tx.update(s.ref, {qty: n, stock: n > 0 ? 'in' : 'out'});
      });
      tx.update(ref, {status, stockDeducted: false, deducted: []});
    } else tx.update(ref, {status});
  });
}

function open(tab) {
  stop();
  const nav = el('nav', {}, [['products', 'المنتجات'], ['orders', 'الطلبات'], ['messages', 'الشكاوى'], ['ratings', 'التقييمات'], ['offers', 'العروض']].map(([k, t]) => btn(t, () => open(k))).concat(btn('خروج', () => A.signOut(auth))));
  const list = el('div', {}, [el('p', {text: 'جاري التحميل...'})]);
  m.replaceChildren(nav, list);
  if (tab === 'offers') return offers(list);
  const q = F.query(F.collection(db, tab), F.orderBy(tab === 'products' ? 'order' : 'createdAt', tab === 'products' ? 'asc' : 'desc'));
  stop = F.onSnapshot(q, snap => {
    const items = snap.docs.map(d => {
      const x = d.data(), ref = F.doc(db, tab, d.id);
      const del = btn('حذف', () => confirm('متأكد من الحذف؟') && F.deleteDoc(ref));
      if (tab === 'products') return el('div', {class: 'card'}, [...(x.img ? [el('img', {src: String(x.img).replace(/^img\//, ''), alt: ''})] : []),
        el('div', {text: x.title + ' — ' + (x.price || 'بدون سعر') + (x.stock === 'out' ? ' (غير متوفر)' : '')}),
        btn('تعديل', () => { stop(); productForm(d.id, x, snap.docs, () => open('products')); }), del]);
      if (tab === 'orders') {
        const st = select([['new', 'جديد'], ['confirmed', 'مؤكد'], ['processing', 'جاري التجهيز'], ['done', 'تم التسليم'], ['cancelled', 'ملغي']], x.status);
        st.addEventListener('change', () => setStatus(ref, st.value).catch(e => alert('ماتمش الحفظ: ' + (e.code || e.message))));
        const no = '#' + d.id.slice(0, 6).toUpperCase(), ph = String(x.phone || '').replace(/\D/g, ''), intl = ph.startsWith('20') && ph.length >= 12 ? ph : '20' + ph.replace(/^0+/, '');
        const wa = btn('واتساب للعميل', () => window.open('https://wa.me/' + intl + '?text=' + encodeURIComponent(`أهلاً ${x.name}، تم تأكيد طلبك رقم ${no}:\n${x.items.map(i => i.title + ' × ' + i.qty).join('\n')}\nالإجمالي: ${x.total} جنيه\nشكرًا لثقتك في الشركة العربية للتوريدات الزراعية.`), '_blank', 'noopener'));
        const ok = x.status === 'new' ? [btn('✓ تأكيد الطلب', () => setStatus(ref, 'confirmed').catch(e => alert('ماتمش الحفظ: ' + (e.code || e.message))))] : [];
        const mp = (String(x.address || '').match(/https:\/\/maps\.google\.com\/\?q=-?[\d.]+,-?[\d.]+/) || [])[0];
        return el('div', {class: 'card'}, [el('div', {text: `رقم الطلب: ${no}\n${when(x)}\n${x.name} — ${x.phone}\n${x.address}\n${x.items.map(i => i.title + ' × ' + i.qty + ' (' + i.price + ')').join('\n')}\nالإجمالي: ${x.total} — ${x.pay}`}), ...ok, wa, ...(mp ? [btn('افتح الموقع على الخريطة', () => window.open(mp, '_blank', 'noopener'))] : []), st, del]);
      }
      const text = tab === 'messages' ? `${when(x)}\n${x.type}: ${x.name} ${x.phone}\n${x.message}` : `${when(x)}\n${x.product}: ${'★'.repeat(x.stars)}\n${x.comment}`;
      return el('div', {class: 'card'}, [el('div', {text}), del]);
    });
    const tools = tab !== 'products' ? [] : [btn('+ منتج جديد', () => { stop(); productForm(null, {}, snap.docs, () => open('products')); }),
      ...(snap.empty ? [btn(`استيراد ${seed.products.length} منتج من الموقع`, async () => {
        const batch = F.writeBatch(db);
        seed.products.forEach((p, i) => batch.set(F.doc(db, 'products', 'p' + String(i).padStart(3, '0')), {...p, order: i}));
        await batch.commit();
      })] : [])];
    list.replaceChildren(...tools, ...(items.length ? items : [el('p', {text: 'مفيش بيانات'})]));
  }, e => list.replaceChildren(el('p', {text: 'مقدرناش نحمل البيانات: ' + e.code})));
}

function offers(list) {
  const title = input(), pct = input('', 'number'), until = input('', 'date'), all = el('input', {type: 'checkbox'});
  const names = (seed.products || []).map(p => p.title);
  const boxes = names.map(t => { const c = el('input', {type: 'checkbox'}); return [t, c, el('label', {}, [c, ' ' + t])]; });
  const picks = el('div', {}, boxes.map(b => b[2]));
  all.addEventListener('change', () => { picks.hidden = all.checked; });
  const cur = el('div', {});
  list.replaceChildren(el('h3', {text: 'عرض جديد'}), field('اسم العرض (مثلًا: عرض العيد)', title), field('نسبة الخصم %', pct),
    field('ينتهي في (اختياري)', until), el('label', {}, [all, ' كل المنتجات']), picks,
    btn('حفظ العرض', async () => {
      const p = Math.round(+pct.value), sel = boxes.filter(b => b[1].checked).map(b => b[0]);
      if (!(p >= 1 && p <= 90)) return alert('اكتب نسبة خصم من 1 لـ 90');
      if (!all.checked && !sel.length) return alert('اختار منتج واحد على الأقل أو "كل المنتجات"');
      await F.addDoc(F.collection(db, 'offers'), {title: title.value.trim() || 'عرض', percent: p, all: all.checked, titles: all.checked ? [] : sel,
        until: until.value ? new Date(until.value + 'T23:59:59').getTime() : 0, active: true, createdAt: F.serverTimestamp()});
      title.value = pct.value = until.value = ''; all.checked = false; picks.hidden = false; boxes.forEach(b => { b[1].checked = false; });
    }), el('h3', {text: 'العروض الحالية'}), cur);
  stop = F.onSnapshot(F.collection(db, 'offers'), snap => {
    cur.replaceChildren(...(snap.empty ? [el('p', {text: 'مفيش عروض'})] : snap.docs.map(d => {
      const o = d.data(), ref = F.doc(db, 'offers', d.id);
      return el('div', {class: 'card'}, [el('div', {text: `${o.title} — خصم ${o.percent}% — ${o.all ? 'كل المنتجات' : o.titles.length + ' منتج'}${o.until ? ' — ينتهي ' + new Date(o.until).toLocaleDateString('ar-EG') : ''}${o.active === false ? ' (موقوف)' : ''}`}),
        btn(o.active === false ? 'تشغيل' : 'إيقاف', () => F.updateDoc(ref, {active: o.active === false})), btn('حذف', () => confirm('حذف العرض؟') && F.deleteDoc(ref))]);
    })));
  });
}

function login() {
  stop();
  const mail = input('', 'text'), pass = input('', 'password'), err = el('p', {role: 'alert'});
  const go = () => {
    const u = mail.value.trim().toLowerCase();
    if (!u.includes('@') && !/^[a-z0-9._-]{3,30}$/.test(u)) { err.textContent = 'اسم المستخدم حروف إنجليزي وأرقام بس (3 حروف على الأقل)'; return; }
    return A.signInWithEmailAndPassword(auth, u.includes('@') ? u : u + '@agri.local', pass.value).catch(e => { err.textContent = authError(e); });
  };
  pass.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
  m.replaceChildren(field('اسم المستخدم', mail), field('كلمة السر', pass), btn('دخول', go), err);
}

if (!ready) m.textContent = 'لسه ماحطيتش بيانات Firebase في ملف firebase-config.js';
else A.onAuthStateChanged(auth, async u => {
  if (!u) return login();
  const ok = await F.getDoc(F.doc(db, 'admins', u.uid)).then(d => d.exists()).catch(() => false);
  if (!ok) return m.replaceChildren(el('p', {text: 'الحساب ده مش أدمن. الـ UID بتاعه: ' + u.uid}), btn('خروج', () => A.signOut(auth)));
  const page = new DOMParser().parseFromString(await (await fetch('index.html')).text(), 'text/html');
  seed = JSON.parse(page.getElementById('site-data').textContent);
  open('products');
});
