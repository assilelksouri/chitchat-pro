# ChitChat Pro 💬

موقع دردشة احترافي مع تصميم واتساب ونظام Pattern Lock

## المميزات
- ✅ تسجيل + دخول مع Pattern Lock (رسم نمط سري)
- ✅ نظام أصدقاء (إرسال / قبول / رفض طلبات)
- ✅ دردشة خاصة فورية (Socket.io)
- ✅ حفظ الرسائل في قاعدة بيانات Supabase
- ✅ منع المراسلة بين غير الأصدقاء
- ✅ إشعارات فورية داخل الصفحة
- ✅ شريط إيموجي
- ✅ JWT حماية
- ✅ تصميم واتساب داكن متجاوب
- ✅ متوافق مع الأجهزة القديمة (iOS 7+)

## الإعداد

### 1. قاعدة البيانات (Supabase)
1. أنشئ حساب على https://supabase.com
2. أنشئ مشروع جديد
3. اذهب إلى SQL Editor
4. انسخ محتوى `database-setup.sql` وشغّله
5. اذهب إلى Settings → Database → Connect → Pooling
6. انسخ الرابط (Connection string)

### 2. ملف البيئة
1. داخل مجلد `server`، أنشئ ملف `.env`
2. ضع فيه:
```
DATABASE_URL=postgresql://postgres.XXX:PASSWORD@aws-0-eu-west-1.pooler.supabase.com:6543/postgres?pgbouncer=true
JWT_SECRET=SUPER_SECRET_KEY_2026
PORT=3000
```
⚠️ إذا كلمة المرور تحتوي @ استبدلها بـ %40

### 3. التشغيل
```bash
cd server
npm install
node server.js
```

### 4. فتح الموقع
```
http://localhost:3000
```

### 5. من الهاتف (نفس WiFi)
```
http://عنوان-IP-الكمبيوتر:3000
```
لمعرفة IP اكتب في CMD: `ipconfig`

## هيكل المشروع
```
ChitChat-Pro/
├── server/
│   ├── server.js          # السيرفر الكامل
│   ├── package.json
│   └── .env               # إعدادات البيئة (أنشئه أنت)
├── client/
│   ├── index.html          # الواجهة
│   ├── style.css           # التصميم
│   └── app.js              # المنطق
├── database-setup.sql      # SQL لإنشاء الجداول
└── README.md
```
