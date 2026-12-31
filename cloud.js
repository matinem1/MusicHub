(() => {
  const client = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
  const bucket = 'music';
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
  async function requireAdmin() {
    const { data, error } = await client.rpc('is_admin');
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
    const { data, error } = await client.from('songs').select('*').order('created_at', { ascending: false });
    if (error) throw error;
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
      if (song.full instanceof File) {
        const path = `${crypto.randomUUID()}-${song.full.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
        const { error } = await client.storage.from(bucket).upload(path, song.full, { contentType: song.full.type || 'application/octet-stream' });
        if (error) throw error;
        uploaded.push(path);
        row.full_url = publicFileUrl(path);
        row.full_name = song.full.name;
      } else if (song.full) {
        row.full_url = song.full;
        row.full_name = song.fullName || '';
      }

      if (song.cover instanceof File) {
        const path = `${crypto.randomUUID()}-${song.cover.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
        const { error } = await client.storage.from(bucket).upload(path, song.cover, { contentType: song.cover.type || 'application/octet-stream' });
        if (error) throw error;
        uploaded.push(path);
        row.cover_url = publicFileUrl(path);
      } else if (song.cover) {
        row.cover_url = song.cover;
      }

      const { data, error } = await client.from('songs').upsert(row).select().single();
      if (error) throw error;

      const saved = toSong(data);
      Object.assign(song, saved);
      const previous = oldPaths.filter(path => path !== saved.fullPath && path !== saved.coverPath);
      if (previous.length) {
        const { error: removeError } = await client.storage.from(bucket).remove(previous);
        if (removeError) console.error('Could not remove replaced files:', removeError);
      }
      return saved;
    } catch (error) {
      if (uploaded.length) {
        const { error: cleanupError } = await client.storage.from(bucket).remove(uploaded);
        if (cleanupError) console.error('Could not clean up uploaded files:', cleanupError);
      }
      throw error;
    }
  };

  removeSong = async function (id) {
    await requireAdmin();
    const song = songs.find(item => item.id === id);
    const { data, error } = await client.from('songs').delete().eq('id', id).select('id');
    if (error) throw error;
    if (!data.length) throw new Error('song-not-deleted');
    const paths = [song?.fullPath, song?.coverPath].filter(Boolean);
    if (paths.length) {
      const { error: storageError } = await client.storage.from(bucket).remove(paths);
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
        ? await client.auth.signUp({ email, password })
        : await client.auth.signInWithPassword({ email, password });
      if (result.error) throw result.error;
      if (!result.data.session) {
        showAuthError('لینک تأیید را در ایمیلت باز کن و بعد وارد شو.');
        return;
      }

      const { data: admin, error } = await client.rpc('is_admin');
      if (error) throw error;
      localStorage.setItem('mh_session', 'supabase-auth');
      completeLogin(admin ? 'admin' : 'user', email.split('@')[0]);
      if (registering) setTimeout(startTour, 900);
    } catch (error) {
      showAuthError(registering ? 'ثبت‌نام انجام نشد. ایمیل را بررسی کن.' : 'ایمیل یا رمز عبور اشتباه است.');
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
    const { error } = await client.auth.signOut();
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
      const { data: sessionData, error: sessionError } = await client.auth.getSession();
      if (sessionError) throw sessionError;
      if (sessionData.session) {
        const { data: admin, error } = await client.rpc('is_admin');
        if (error) throw error;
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
