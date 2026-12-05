import {firebaseConfig} from './firebase-config.js';
import {initializeApp} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import * as A from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import * as F from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
export const ready = !firebaseConfig.apiKey.startsWith('PUT_');
export const app = ready ? initializeApp(firebaseConfig) : null;
export const auth = ready ? A.getAuth(app) : null;
export const db = ready ? F.getFirestore(app) : null;
export {A, F};
export const el = (tag, props = {}, kids = []) => {
  const e = document.createElement(tag);
  for (const k in props) k === 'text' ? e.textContent = props[k] : k === 'on' ? Object.entries(props.on).forEach(([n, f]) => e.addEventListener(n, f)) : e.setAttribute(k, props[k]);
  e.append(...kids); return e;
};
export const authError = x => ({
  'auth/invalid-credential': 'الإيميل أو كلمة السر غلط',
  'auth/email-already-in-use': 'الإيميل ده مسجل قبل كده',
  'auth/weak-password': 'كلمة السر لازم 6 حروف على الأقل',
  'auth/invalid-email': 'الإيميل مش صحيح'
}[x.code] || 'حصلت مشكلة، حاول تاني');
