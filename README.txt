MusicHub
1) supabase.com: پروژه بساز، در SQL Editor محتوای database.sql را Run کن.
2) Authentication > Sign In / Providers > Email: برای تست، Confirm email را خاموش کن.
3) Project URL و کلید publishable (یا anon) را در config.js بگذار.
4) فایل‌ها را در GitHub آپلود کن؛ Settings > Pages > Deploy from a branch > main / root.
5) در سایت ثبت‌نام کن، بعد در SQL Editor (با ایمیل خودت):
   insert into public.admins select id from auth.users where email = 'YOUR@EMAIL';
6) خارج شو و دوباره وارد شو؛ «مدیریت آهنگ‌ها» در منو دیده می‌شود.
