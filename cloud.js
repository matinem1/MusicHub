(() => {
  const client = window.supabase && typeof window.supabase.createClient === 'function' && SUPABASE_URL && SUPABASE_KEY
    ? window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY)
    : null;
  const bucket = 'music';
  const localUrl = url;
  const localMediaInfo = mediaInfo;
  const localSaveOffline = saveOffline;

  function needClient() {
    if (!client) throw new Error('Supabase is not configured.');
    return client;
  }

  async function getBlob(source) {
    if (typeof source !== 'string') return source;
    const response = await fetch(source);
    if (!response.ok) throw new Error(`Could not download media: ${response.status}`);
    return response.blob();
  }

  url = source => typeof source === 'string' ? source : localUrl(source);
  mediaInfo = async (title, artist, cover) =>
    localMediaInfo(title, artist, await getBlob(cover).catch(() => null));
  saveOffline = async song => localSaveOffline({
    ...song,
    full: await getBlob(song.full),
    cover: await getBlob(song.cover).catch(() => null)
  });

  const publicFileUrl = path => path ? client.storage.from(bucket).getPublicUrl(path).data.publicUrl : null;
  const storedPath = value => {
    if (!value) return null;
    const marker = `/storage/v1/object/public/${bucket}/`;
    const index = value.indexOf(marker);
    return index < 0 ? null : decodeURIComponent(value.slice(index + marker.length));
  };
  const toSong = row => ({
    id: row.id,
    createdAt: Number(row.created_at),
    title: row.title,
    artist: row.artist,
    genre: row.genre || 'سایر',
    cover: row.cover_url || null,
    full: row.full_url,
    fullName: row.full_name || '',
    coverPath: storedPath(row.cover_url),
    fullPath: storedPath(row.full_url)
  });
  const showAuthError = message => {
    $('authError').textContent = message;
    $('authError').style.color = '#ff9bc5';
  };
  function authErrorMessage(error, registering) {
    const messages = {
      over_email_send_rate_limit: 'ارسال ایمیل موقتاً به سقف مجاز رسیده؛ بعداً دوباره تلاش کن یا در Supabase تأیید ایمیل را خاموش کن.',
      email_address_not_authorized: 'ارسال ایمیل از پروژهٔ Supabase تنظیم نشده؛ تأیید ایمیل را خاموش کن یا SMTP تنظیم کن.',
      user_already_exists: 'این ایمیل قبلاً ثبت شده؛ از بخش ورود استفاده کن.',
      email_not_confirmed: 'ایمیل تأیید نشده؛ لینک تأیید را باز کن.',
      invalid_credentials: 'ایمیل یا رمز عبور اشتباه است.',
      email_address_invalid: 'آدرس ایمیل معتبر نیست.',
      signup_disabled: 'ثبت‌نام در تنظیمات Supabase غیرفعال است.',
      weak_password: 'رمز عبور شرایط امنیتی Supabase را ندارد؛ رمز دیگری انتخاب کن.'
    };
    return messages[error.code] || `${registering ? 'ثبت‌نام' : 'ورود'} انجام نشد: ${error.message || 'خطای نامشخص'}`;
  }
  async function requireAdmin() {
    const { data, error } = await needClient().rpc('is_admin');
    if (error) throw error;
    if (!data) throw new Error('admin-required');
  }
  async function removeUploaded(paths) {
    const files = paths.filter(Boolean);
    if (!files.length) return;
    const { error } = await client.storage.from(bucket).remove(files);
    if (error) throw error;
  }

  loadSongs = async function () {
    let data;
    try {
      const result = await needClient().from('songs').select('*').order('created_at', { ascending: false });
      const { error } = result;
      if (error) throw error;
      data = result.data;
    } catch (error) {
      console.error('Could not load songs from Supabase:', error);
      const cached = localStorage.getItem('mh_songs');
      if (cached) {
        try {
          return JSON.parse(cached).map(toSong);
        } catch (cacheError) {
          console.error('Could not read the cached song list:', cacheError);
        }
      }
      throw error;
    }
    try {
      localStorage.setItem('mh_songs', JSON.stringify(data));
    } catch (cacheError) {
      console.warn('Could not cache the song list:', cacheError);
    }
    return data.map(toSong);
  };

  saveSong = async function (song) {
    await requireAdmin();
    const uploaded = [];
    const oldPaths = [song.fullPath, song.coverPath].filter(Boolean);
    const row = {
      id: song.id,
      title: song.title,
      artist: song.artist,
      genre: song.genre || 'سایر',
      created_at: Number(song.createdAt)
    };
    try {
      if (typeof File !== 'undefined' && song.full instanceof File) {
        const path = `${crypto.randomUUID()}-${song.full.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
        const { error } = await needClient().storage.from(bucket).upload(path, song.full, { contentType: song.full.type || 'application/octet-stream' });
        if (error) throw error;
        uploaded.push(path);
        row.full_url = publicFileUrl(path);
        row.full_name = song.full.name;
      } else if (song.full) {
        row.full_url = song.full;
        row.full_name = song.fullName || '';
      }

      if (typeof File !== 'undefined' && song.cover instanceof File) {
        const path = `${crypto.randomUUID()}-${song.cover.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
        const { error } = await needClient().storage.from(bucket).upload(path, song.cover, { contentType: song.cover.type || 'application/octet-stream' });
        if (error) throw error;
        uploaded.push(path);
        row.cover_url = publicFileUrl(path);
      } else if (song.cover) {
        row.cover_url = song.cover;
      }

      const { data, error } = await needClient().from('songs').upsert(row).select().single();
      if (error) throw error;

      const saved = toSong(data);
      Object.assign(song, saved);
      const previous = oldPaths.filter(path => path !== saved.fullPath && path !== saved.coverPath);
      if (previous.length) {
        const { error: removeError } = await needClient().storage.from(bucket).remove(previous);
        if (removeError) console.error('Could not remove replaced files:', removeError);
      }
      return saved;
    } catch (error) {
      if (uploaded.length) {
        const { error: cleanupError } = await needClient().storage.from(bucket).remove(uploaded);
        if (cleanupError) console.error('Could not clean up uploaded files:', cleanupError);
      }
      throw error;
    }
  };

  removeSong = async function (id) {
    await requireAdmin();
    const song = songs.find(item => item.id === id);
    const { data, error } = await needClient().from('songs').delete().eq('id', id).select('id');
    if (error) throw error;
    if (!data.length) throw new Error('song-not-deleted');
    const paths = [song?.fullPath, song?.coverPath].filter(Boolean);
    if (paths.length) {
      const { error: storageError } = await needClient().storage.from(bucket).remove(paths);
      if (storageError) console.error('Song row deleted, but its files could not be removed:', storageError);
    }

    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(['songs', 'library'], 'readwrite');
      tx.objectStore('songs').delete(id);
      const request = tx.objectStore('library').getAll();
      request.onsuccess = () => request.result
        .filter(entry => entry.songId === id)
        .forEach(entry => tx.objectStore('library').delete(entry.id));
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
  };

  submitAuth = async function () {
    const email = $('authUser').value.trim().toLowerCase();
    const password = $('authPass').value;
    const registering = authMode === 'register';
    if (!email.includes('@') || !password) return showAuthError('ایمیل و رمز عبور را وارد کن.');
    if (registering && password.length < 6) return showAuthError('رمز حداقل ۶ کاراکتر باشد.');

    try {
      const result = registering
        ? await needClient().auth.signUp({ email, password })
        : await needClient().auth.signInWithPassword({ email, password });
      if (result.error) {
        showAuthError(authErrorMessage(result.error, registering));
        return;
      }
      if (!result.data.session) {
        showAuthError('لینک تأیید را در ایمیلت باز کن و بعد وارد شو.');
        return;
      }

      localStorage.setItem('mh_session', 'supabase-auth');
      let admin = false;
      let adminCheckError = null;
      try {
        const result = await needClient().rpc('is_admin');
        if (result.error) throw result.error;
        admin = result.data === true;
      } catch (error) {
        adminCheckError = error;
        console.error('Could not check admin role:', error);
      }
      completeLogin(admin ? 'admin' : 'user', email.split('@')[0]);
      if (adminCheckError) {
        notify('حساب وارد شد', 'بررسی دسترسی مدیر انجام نشد؛ اجرای database.sql در Supabase را بررسی کن.', '!');
      }
      if (registering) setTimeout(startTour, 900);
    } catch (error) {
      showAuthError(authErrorMessage(error, registering));
      console.error('Authentication failed:', error);
    }
  };

  $('authSubmit').onclick = submitAuth;
  $('adminToggle').onclick = async () => {
    if (!localStorage.getItem('mh_role')) {
      openAuth();
      return;
    }
    if (!confirm('از حساب کاربری خارج می‌شوی. ادامه می‌دهی؟')) return;
    const { error } = await needClient().auth.signOut();
    if (error) {
      notify('خروج انجام نشد', 'ارتباط با سرور با خطا روبه‌رو شد.', '!');
      console.error('Sign-out failed:', error);
      return;
    }
    localStorage.removeItem('mh_role');
    localStorage.removeItem('mh_name');
    localStorage.removeItem('mh_session');
    closePages();
    $('menuAdmin').style.display = 'none';
    updateAccountButton();
    render();
    notify('خروج موفق', 'با موفقیت از حساب کاربری خارج شدی.', '↗');
  };

  (async () => {
    try {
      const { data: sessionData, error: sessionError } = await needClient().auth.getSession();
      if (sessionError) throw sessionError;
      if (sessionData.session) {
        let admin = false;
        try {
          const result = await needClient().rpc('is_admin');
          if (result.error) throw result.error;
          admin = result.data === true;
        } catch (error) {
          console.error('Could not check admin role during startup:', error);
        }
        const email = sessionData.session.user.email || '';
        localStorage.setItem('mh_session', 'supabase-auth');
        localStorage.setItem('mh_role', admin ? 'admin' : 'user');
        localStorage.setItem('mh_name', email.split('@')[0] || 'user');
      } else {
        localStorage.removeItem('mh_session');
        localStorage.removeItem('mh_role');
        localStorage.removeItem('mh_name');
      }
      updateAccountButton();
      $('menuAdmin').style.display = isAdmin() ? 'block' : 'none';
      songs = await loadSongs();
      songs.forEach(song => {
        if (song.genre === 'آر앤‌بی') song.genre = 'آراندبی';
      });
      render();
    } catch (error) {
      console.error('MusicHub startup failed:', error);
      $('tracks').innerHTML = '<div class="empty">اتصال به سرور برقرار نیست. تنظیمات Supabase و اجرای database.sql را بررسی کن.</div>';
    }
  })();
})();
