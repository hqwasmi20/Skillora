# تشغيل Skillora على Windows

النسخة المتصلة بقاعدة البيانات تبدأ من Skillora.Mvc. استخدم رابط الخادم لتجربة الحسابات.

## SQL Server وSSMS

ثبّت .NET 10 SDK وSQL Server Express LocalDB وSSMS. شغّل الأوامر التالية من مجلد المشروع في PowerShell.

```powershell
cd Skillora.Mvc
dotnet run --urls http://localhost:5019
```

افتح http://localhost:5019 ثم اتصل من SSMS بالخادم التالي باستخدام Windows Authentication.

```
(localdb)\MSSQLLocalDB
```

حدّث قائمة Databases وافتح Skillora. ينشئ Entity Framework الجداول والبيانات التجريبية تلقائيًا. ابدأ بقاعدة جديدة.

إذا كان اسم مثيل SQL Server لديك SQLEXPRESS، نفّذ الأمر التالي داخل Skillora.Mvc قبل التشغيل. تأكد من عدم تعيين ConnectionStrings__SupabaseDatabase لأنه يأخذ الأولوية.

```powershell
dotnet user-secrets set "ConnectionStrings:SkilloraDatabase" "Server=.\SQLEXPRESS;Database=Skillora;Trusted_Connection=True;TrustServerCertificate=True"
```

## دخول Google عبر Firebase

إعدادات الويب فارغة. لاستخدام مشروعك سجّل تطبيق Web في Firebase وفعّل Google ضمن Authentication وأضف localhost ونطاق النشر إلى Authorized domains. انسخ قيم إعدادات تطبيق الويب إلى المفاتيح التالية في Skillora.Mvc/appsettings.json.

- Firebase.ProjectId
- Firebase.ApiKey
- Firebase.AuthDomain
- Firebase.AppId

احذف متغير FIREBASE_PROJECT_ID القديم إن وجد أو طابقه مع معرّف المشروع. أعد تشغيل الخادم. يعيد المسار /api/auth/firebase-config إعدادات الويب العامة فقط. يتحقق الخادم من رمز Firebase قبل إنشاء جلسة المستخدم. لا تضع مفتاح حساب خدمة في ملفات الواجهة. تسجيل الدخول بالبريد وكلمة المرور محلي في ASP.NET Core.

## React

بطاقة تجربة التطابق موجودة في Client/match.jsx، وبقية الواجهة في Skillora.Mvc/wwwroot باستخدام HTML وCSS وJavaScript. ملف React المبني مرفق. بعد تعديل JSX شغّل من جذر المشروع باستخدام Node.js وnpm ثم أعد تشغيل الخادم.

```powershell
cd Client
npm ci
npm run build
```

## قبل النشر

استخدم قاعدة منفصلة للاختبار. الحسابات التجريبية مهيأة بكلمات مرور معروفة. أوقف إنشاء بيانات العرض وغيّر كلمات المرور قبل النشر وراجع تحذيرات الحزم عبر dotnet list package --vulnerable --include-transitive.

## النشر على Render

اختر New Blueprint واربط مستودع Skillora. يطلب render.yaml خطة مجانية لخدمة الويب وقاعدة PostgreSQL في فرانكفورت. يحقن Render رابط الاتصال الداخلي تلقائيًا في ConnectionStrings__SkilloraDatabase. تبقى إعدادات SQL Server للتشغيل المحلي. قاعدة العرض المجانية لها مدة محدودة. راجع موعد الانتهاء وخذ نسخة احتياطية قبل انتهاء المهلة. لا تُنشأ الحسابات التجريبية على Render.

اضبط Firebase__ProjectId وFirebase__ApiKey وFirebase__AuthDomain وFirebase__AppId لمشروعك عبر Environment وأضف نطاق الخدمة إلى Authorized domains في Firebase. تحقّق من استجابة /healthz برمز 200 ثم اختبر تسجيل الحساب.
