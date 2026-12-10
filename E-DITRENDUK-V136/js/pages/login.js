(() => {
'use strict';
const loginForm=document.getElementById('loginForm'),button=loginForm?.querySelector('button[type="submit"]'),user=document.getElementById('loginUser'),pass=document.getElementById('loginPass'),status=document.getElementById('loginStatus');
if(!loginForm||!button||!user||!pass||!status)return;
const show=(m,e=false)=>{status.textContent=m;status.style.color=e?'#b42318':''};
const toggle=document.getElementById('passwordToggle');
toggle?.addEventListener('click',()=>{const visible=pass.type==='text';pass.type=visible?'password':'text';toggle.setAttribute('aria-pressed',String(!visible));toggle.setAttribute('aria-label',visible?'Tampilkan kata sandi':'Sembunyikan kata sandi');toggle.classList.toggle('is-visible',!visible);});
const originalButtonText=button.textContent;
let cooldownTimer=null;
let cooldownUntil=0;
const stopCooldown=()=>{
  if(cooldownTimer!==null)clearInterval(cooldownTimer);
  cooldownTimer=null;
  cooldownUntil=0;
  button.disabled=false;
  button.textContent=originalButtonText;
};
const updateCooldown=()=>{
  const remaining=Math.max(0,Math.ceil((cooldownUntil-Date.now())/1000));
  if(!remaining){stopCooldown();show('Waktu tunggu selesai. Silakan mencoba login kembali.');return;}
  const minutes=Math.floor(remaining/60);
  const seconds=String(remaining%60).padStart(2,'0');
  const clock=new Date(cooldownUntil).toLocaleTimeString('id-ID',{hour:'2-digit',minute:'2-digit'});
  show(`Terlalu banyak percobaan login. Coba lagi dalam ${minutes} menit ${seconds} detik (sekitar pukul ${clock}).`,true);
  button.disabled=true;
  button.textContent=`Coba lagi (${minutes}:${seconds})`;
};
const startCooldown=(seconds)=>{
  cooldownUntil=Date.now()+Math.ceil(seconds)*1000;
  if(cooldownTimer!==null)clearInterval(cooldownTimer);
  cooldownTimer=setInterval(updateCooldown,1000);
  updateCooldown();
};
loginForm.addEventListener('submit',async e=>{
  e.preventDefault();
  if(cooldownUntil>Date.now()){updateCooldown();return;}
  const username=user.value.trim(),password=pass.value;
  if(!username||!password)return show('Username/email dan kata sandi wajib diisi.',true);
  button.disabled=true;
  button.textContent='Memeriksa akun...';
  show('Memeriksa akun...');
  try{
    await API.login(username,password);
    const session=await API.me();
    if(!session?.user)throw new Error('Sesi login tidak dapat diverifikasi.');
    show(session.user.mustChangePassword?'Login berhasil. Aktifkan kata sandi pribadi…':'Login berhasil. Membuka Beranda…');
    location.assign(session.user.mustChangePassword?'ganti-password.html':'index.html');
  }catch(err){
    if(err?.status===429&&Number.isFinite(err.retryAfterSeconds)&&err.retryAfterSeconds>0){
      startCooldown(err.retryAfterSeconds);
    }else{
      show(`${err?.message||'Login gagal.'}${err?.requestId?` (Request ID: ${err.requestId})`:''}`,true);
    }
    pass.type='password';
    toggle?.setAttribute('aria-pressed','false');
    toggle?.setAttribute('aria-label','Tampilkan kata sandi');
    toggle?.classList.remove('is-visible');
  }finally{
    if(cooldownTimer===null){button.disabled=false;button.textContent=originalButtonText;}
  }
});
const forgot=document.getElementById('forgot'),modal=document.getElementById('forgotModal'),identity=document.getElementById('forgotIdentity'),forgotStatus=document.getElementById('forgotStatus');
const close=()=>modal?.classList.remove('open');forgot?.addEventListener('click',e=>{e.preventDefault();identity.value=user.value.trim();forgotStatus.textContent='';modal.classList.add('open');setTimeout(()=>identity.focus(),0)});modal?.querySelectorAll('[data-close]').forEach(x=>x.addEventListener('click',close));
document.getElementById('sendForgot')?.addEventListener('click',async()=>{const value=identity.value.trim();if(!value){forgotStatus.textContent='Username atau email wajib diisi.';return}try{const r=await API.forgotPassword(value);forgotStatus.textContent=r.message;setTimeout(close,1800)}catch(e){forgotStatus.textContent=e.message}});
})();
