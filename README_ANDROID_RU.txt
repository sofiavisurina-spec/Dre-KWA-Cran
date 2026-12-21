Dre KWA Cra — Android Studio проект (оболочка APK)

Это Android-проект, который упаковывает текущий интерфейс Dre KWA Cra в приложение Android.
Это НЕ собранный APK: в среде подготовки нет Android SDK/Gradle, поэтому скомпилировать и проверить APK здесь нельзя.

Как собрать APK:
1. Установи Android Studio на компьютер.
2. Распакуй архив и открой папку DreKWA_Cra_Android через File → Open.
3. Дождись Gradle Sync и установки Android SDK Platform 35 (Android Studio предложит).
4. Сначала настрой Supabase в app/src/main/assets/app.js: замени SUPABASE_URL и SUPABASE_ANON_KEY.
   Используй только anon/public key, никогда не service_role.
5. Собери: Build → Build Bundle(s) / APK(s) → Build APK(s).
6. APK появится в app/build/outputs/apk/debug/app-debug.apk.

Важно:
- Для реального общения нужен настроенный Supabase и опубликованные политики/таблицы из schema.sql из предыдущего архива.
- Веб-часть загружает библиотеку Supabase с CDN, поэтому нужен интернет.
- Данный Android WebView wrapper запрашивает разрешения камеры и микрофона для WebRTC.
- Демонстрация экрана на Android WebView не гарантируется и в этой версии не реализована как нативная Android MediaProjection-функция.
- Сигналинг звонков в веб-версии требует дополнительной проверки/доработки перед реальным использованием; не считай звонки готовыми к эксплуатации.
- Перед распространением друзьям нужно отдельно проверить регистрацию, входящие звонки и безопасность RLS на двух реальных устройствах.
