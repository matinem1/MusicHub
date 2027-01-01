/* اتصال به دیتابیس Supabase */
const cloud = window.supabase && SUPABASE_URL && SUPABASE_KEY ? window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY) : null;
function need(){ if(!cloud) throw new Error('no-cloud'); return cloud }
const localUrl = url, localMedia = mediaInfo, localSaveOffline = saveOffline;
url = x => typeof x === 'string' ? x : localUrl(x);
const getBlob = async x => { if(typeof x !== 'string') return x; const r = await fetch(x); if(!r.ok) throw new Error('download'); return r.blob() };
mediaInfo = async (t,a,c) => localMedia(t,a, await getBlob(c).catch(()=>null));
saveOffline = async s => localSaveOffline({...s, full: await getBlob(s.full), cover: await getBlob(s.cover).catch(()=>null)});
loadSongs = async () => {
  try{
    const {data,error} = await need().from('songs').select('*').order('created_at',{ascending:false});
    if(error) throw error;
    const list = data.map(r=>({id:r.id,title:r.title,artist:r.artist,genre:r.genre,cover:r.cover_url,full:r.full_url,fullName:r.full_name,createdAt:r.created_at}));
    localStorage.setItem('mh_songs', JSON.stringify(list));
    return list;
  }catch(e){ return JSON.parse(localStorage.getItem('mh_songs')||'[]') }
};
async function upload(file, id, kind){
  if(!file || typeof file === 'string') return file || null;
  const ext = (file.name.split('.').pop()||'bin').toLowerCase().replace(/[^a-z0-9]/g,'');
  const path = `${id}/${kind}-${Date.now()}.${ext}`;
  const {error} = await need().storage.from('music').upload(path, file, {contentType:file.type});
  if(error) throw error;
  return cloud.storage.from('music').getPublicUrl(path).data.publicUrl;
}
saveSong = async s => {
  s.cover = await upload(s.cover, s.id, 'cover');
  s.full = await upload(s.full, s.id, 'audio');
  const {error} = await need().from('songs').upsert({id:s.id,title:s.title,artist:s.artist,genre:s.genre,cover_url:s.cover,full_url:s.full,full_name:s.fullName,created_at:s.createdAt||Number(s.id)});
  if(error) throw error;
};
removeSong = async id => {
  const {error} = await need().from('songs').delete().eq('id',id);
  if(error) throw error;
  const {data} = await cloud.storage.from('music').list(id);
  if(data && data.length) await cloud.storage.from('music').remove(data.map(f=>id+'/'+f.name));
};
submitAuth = async () => {
  const email = $('authUser').value.trim().toLowerCase();
  const pass = $('authPass').value;
  const err = message => { $('authError').textContent = message };
  if(!email || !pass) return err('ایمیل و رمز عبور را وارد کن.');
  if(!cloud) return err('اتصال Supabase تنظیم نشده است؛ config.js را بررسی کن.');
  const signUp = authMode === 'register';
  if(signUp && pass.length < 6) return err('رمز حداقل ۶ کاراکتر باشد.');
  $('authSubmit').disabled = true;
  try{
    const {data,error} = signUp
      ? await cloud.auth.signUp({email,password:pass})
      : await cloud.auth.signInWithPassword({email,password:pass});
    if(error){
      const why = {
        over_email_send_rate_limit:'سقف ارسال ایمیل پر شده. Confirm email را خاموش کن.',
        email_address_not_authorized:'ارسال ایمیل به این آدرس مجاز نیست. Confirm email را خاموش کن.',
        user_already_exists:'این ایمیل قبلاً ثبت شده. وارد شو.',
        email_not_confirmed:'ایمیل هنوز تأیید نشده است.',
        invalid_credentials:'ایمیل یا رمز عبور اشتباه است.',
        email_address_invalid:'این آدرس ایمیل پذیرفته نشد. ایمیل واقعی وارد کن.',
        signup_disabled:'ثبت‌نام در Supabase غیرفعال است.'
      }[error.code];
      return err(why || 'خطای Supabase: ' + error.message);
    }
    if(!data.session) return err('حساب ثبت شد؛ لینک تأیید را در ایمیلت باز کن و بعد وارد شو.');

    let admin = false;
    let adminError = null;
    try{
      const result = await cloud.rpc('is_admin');
      if(result.error) throw result.error;
      admin = result.data === true;
    }catch(e){
      adminError = e;
      console.error('Could not check admin role:', e);
    }
    completeLogin(admin ? 'admin' : 'user', email);
    if(adminError){
      notify('حساب ساخته شد', 'ورود انجام شد؛ برای دسترسی مدیر اجرای database.sql را در پروژهٔ Supabase بررسی کن.', '!');
    }
    if(signUp) setTimeout(startTour, 900);
  }catch(e){
    console.error('Supabase authentication request failed:', e);
    err('ارتباط با Supabase ناموفق بود. آدرس پروژه، کلید و دسترسی شبکه را بررسی کن.');
  }finally{
    $('authSubmit').disabled = false;
  }
};
$('authSubmit').onclick = () => submitAuth();
$('adminToggle').addEventListener('click', () => setTimeout(() => { if(cloud && !localStorage.getItem('mh_role')) cloud.auth.signOut({scope:'local'}) }, 0));
(async () => { songs = await loadSongs(); render(); if(!cloud && !songs.length) $('tracks').innerHTML = '<div class="empty">اتصال به سرور برقرار نیست.</div>' })();
