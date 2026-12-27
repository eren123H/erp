# Gerçek kullanım planı

27 Aralık 2026. **Durum: Aşama 6 ve 7 canlıda.** Sonraki aşamaların kural değişiklikleri kendi aşamasından önce ayrıca sorulur.

## Kim için, hangi ihtiyaç

1-5 kişilik, iki üç pazaryerinde ve kendi sitesinde satan bir spor giyim satıcısı. Bugün pazaryeri panelleri ve Excel kullanıyor. Program üç soruyu yanıtlamalı:

1. Hangi satış gerçekten kazandırdı?
2. Pazaryeri parayı doğru yatırdı mı?
3. Stok bütün kanallarda aynı mı?

İlk ikisi dosya yüklemeyle çözülür (Aşama 8 ve 9). Üçüncüsü ancak gerçek bağlantıyla çözülür (Aşama 10). Resmî muhasebe programı olmaya çalışmaz.

## Temel kararlar

1. **Demo ve gerçek kurulum ayrıdır.** Aynı kod, ayrı veritabanı, ayrı yayın. Veritabanında `is_demo` işareti durur, varsayılanı kapalıdır. Kapalıyken gece sıfırlaması, demo sınırları, örnek sipariş ve şifresiz rol seçimi çalışmaz.
2. **Müşterinin kişisel bilgisi içeri alınmaz.** Ad, adres, telefon ve kimlik no kayıttan önce atılır; yüklenen dosyanın aslı saklanmaz. Etiket ve adres, siparişin geldiği panelde kalır. Demoda dosya yükleme kapalıdır, yerine "Örnek dosyayı yükle" vardır.
3. **Fatura burada kesilmez.** Siparişe yalnızca fatura numarası yazılır.
4. **Bir sipariş = bir paket.** Bölünen ya da kısmen iptal edilen paket "Elle bak" listesine düşer.
5. **Önce dosya, sonra API.** İkisi de aynı kayıt fonksiyonunu kullanır.
6. **Stok ve kargolama çekirdeği değişmez.** Yeni katman var olan fonksiyonları çağırır. Hakediş ise genişletilir, çünkü bugünkü yapı kısmi ödemeyi taşıyamıyor.

## Aşama 6: Kendi verisiyle başlama

- `is_demo` işareti ve bağlı korumalar
- Kanal ve tedarikçi ekleme, oran değiştirme ekranı
- Varyanta barkod ve stok kodu
- CSV ile toplu yükleme: ürünler, açılış stoku, sayım. Önce önizleme gösterilir, hatalı satır nedeniyle işaretlenir.
- Siparişte gerçek satış fiyatı ve kesinti oranları
- **Biter:** Boş veritabanıyla başlayan biri SQL yazmadan ürünlerini yükler, kanalını açar, gerçek fiyatla sipariş girip kargolar. İşaret kapalıyken sıfırlama reddedilir. Bölüm 6'daki 490 / 1.688 / −160 aynen çıkar.

## Aşama 7: Gerçek giriş

**Eren onayladı, 27 Aralık 2026. Aynı gün bitti ve canlıya çıktı; "Biter" maddelerinin hepsi testle, akışlar ayrıca tarayıcıda denendi.**

Bugün rol seçmek yetiyor; bu yüzden gerçek veri yalnızca satıcının kendi bilgisayarında durabiliyor. Bu aşamadan sonra program internette de çalışır ve her işin kimin yaptığı bilinir. Demoda ziyaretçi için hiçbir şey değişmez.

### Ekranlar

- **Giriş:** kullanıcı adı ve şifre. Dışarıdan üye olunmaz.
- **Ayarlar, Kullanıcılar** (yalnızca yönetici): kişi ekle, rollerini değiştir, hesabı kapat, şifresini sıfırla. Hesap silinmez, kapatılır; yoksa geçmişteki adı kaybolur.
- **Menünün altında kendi adı:** şifremi değiştir, çıkış.
- **Kim yaptı:** siparişteki "Ne zaman ne oldu" satırlarında ve stok hareketlerinde ad yazar. Ürün ve kanal sayfasına "Değişiklikler" bölümü gelir: eski fiyat, yeni fiyat, kim, ne zaman.

### Kurallar

1. **Şifre saklanmaz, özeti saklanır.** Özet, şifreden hesaplanan ama şifreye geri çevrilemeyen bir koddur (scrypt). Şifre en az 15 karakterdir; "üç dört kelimelik cümle" önerilir, büyük harf ya da rakam zorunluluğu yoktur. Çok bilinen ya da kullanıcı adını içeren şifre reddedilir.
2. **Oturum veritabanındadır.** Çerezde yalnızca rastgele bir anahtar durur, veritabanında onun özeti. Rol her istekte veritabanından okunur; kapatılan hesap ya da değişen rol bir sonraki tıklamada geçerli olur. Oturum 7 gün kullanılmazsa, en geç 30 günde kapanır.
3. **Yanlış deneme yavaşlatılır.** Beş yanlıştan sonra bekleme başlar ve uzar, en çok 15 dakika. Ekranda "Çok deneme oldu, X dakika sonra deneyin" yazar; kayıtlı olmayan adda da aynısı çıkar. Daha önce giriş yapmış tarayıcı ayrı sayılır, yoksa kullanıcı adını bilen herkes o kişiyi dışarıda tutabilirdi. Şifre yenilenince eski denemeler silinir; şifresini unutan, yenisiyle hemen girer.
4. **İlk yönetici terminalden açılır** (`npm run user:admin`; kendi bilgisayarındaki kurulumda `-- --empty` ile, program açıkken). "Siteyi ilk açan yönetici olur" yolu seçilmedi, çünkü internette ilk açan başkası olabilir. Komut hangi veritabanına yazdığını söyler, şifreyi ekrana yazmadan sorar. Yöneticinin unuttuğu şifre de böyle yenilenir.
5. **Çalışanın şifresini yönetici sıfırlar.** Program 24 saat geçerli geçici bir şifre üretir. Kişi onu değiştirene kadar hiçbir ekran ve işlem açılmaz. Sıfırlanınca kişinin bütün oturumları, kendisi değiştirince öteki oturumları kapanır (çalınan telefon böyle dışarıda kalır). E-posta gönderilmez.
6. **Bir kişinin birden çok rolü olabilir.** Bugün hakedişi yalnızca Muhasebe girebiliyor; tek başına çalışan satıcı kendi parasını kaydedemezdi. Hem sipariş girip hem kargolayan çalışan da böyle çözülür, kârı yine görmez. Kayda, o işe izin veren rol yazılır (hakedişte Muhasebe).
7. **Son yönetici kapatılamaz**, yöneticiliği alınamaz, şifresi siteden sıfırlanamaz. Geçici şifresini henüz değiştirmemiş yönetici sayılmaz; süresi dolarsa içeride yönetici kalmazdı.
8. **Kim yaptı bilgisini veritabanı yazar.** Fiyat, oran, sipariş durumu ve kullanıcı değişiklikleri tetikleyiciyle (kayıt değişince veritabanının kendiliğinden çalıştırdığı kural) deftere işlenir. Ekran unutsa bile kayıt düşer; defter silinmez ve değiştirilmez. Gerçek kurulumda kişisi belli olmayan işlem reddedilir; terminal komutu deftere "terminal" diye yazılır. Şifre özeti deftere hiç girmez, yalnızca "şifre değişti" yazar.
9. **Eski kayıtlarda** varsa rol görünür. Onay, teslim, iptal, fiyat ve oran değişikliğinde bugün rol de tutulmuyor, geçmişi tamamlanamaz.
10. **Gerçek kurulumda müşteri adı sorulmaz**, Bekleyenler ekranı ve ona giden bağlantılar kapalıdır (karar 2). Aşama 6'daki boş kurulumda girilmiş adlar siparişten ayrılıp silinir; siparişler kalır.
11. **Demo ile kullanıcı bir arada olmaz.** Kullanıcı varken demo işareti açılamaz, demoda kullanıcı eklenemez ve şifreli giriş kapalıdır.

### Yöntem: hazır kütüphane yerine küçük kendi kodumuz

Planın ilk halinde Better Auth yazıyordu. Belgelerine bakınca öneri değişti:

| | Better Auth | Kendi kodumuz (seçilen) |
|---|---|---|
| Yeni bağımlılık | 1 paket, onun 17 bağımlılığı | Yok, Node.js içindeki `crypto` yeter |
| Kullanıcı adıyla giriş | Var, ama her kişiye e-posta da ister | İstemez |
| Güvenlik yaması | Başkaları bulur ve düzeltir, biz güncelleriz | Az kod, ama hatayı bulan da düzelten de biziz |
| Kim yaptı kaydı, roller | Yine kendimiz yazarız | Aynı |

Next.js belgesi genel olarak kütüphane önerir. Bizde üyelik, sosyal hesapla giriş ve e-postayla şifre yenileme olmadığı için geriye kalan iş küçük: özet, oturum, deneme sınırı. Bu karar ancak yukarıdaki kuralların hepsi yazılırsa savunulur; bu yüzden bu bölüm ayrı bir ajana yalnızca güvenlik için denetletilir. İleride e-postayla şifre yenileme ya da iki adımlı giriş istenirse kütüphane yeniden değerlendirilir.

### Sıra

Her adımda önce test yazılır.

1. Tablolar (`014`): kullanıcı, oturum, yanlış denemeler; demo ile kullanıcı ayrımı. İlk yönetici komutu.
2. Giriş, çıkış, şifre değiştirme, Kullanıcılar ekranı. `lib/session.ts` tek kapı olarak kalır.
3. Birden çok rol: `can()` kişinin bütün rollerine bakar. `run()` işe hem kişiyi hem o işe izin veren rolü verir. Menüde ve yetki ekranında rol yerine ad görünür.
4. Kim yaptı (`015`): kişi sütunları ve değişiklik defteri. Yazan bütün işlemler (bugün 29 çağrı) `lib/db.ts` içinde tek yoldan geçer: aynı bağlantıda ve aynı işlemde önce kişi, sonra iş. Stok ve kargolama fonksiyonlarına dokunulmaz.
5. Kim yaptı ekranları. Müşteri adının kalkması: `customer_id` boş olabilir, siparişi okuyan üç sorgu müşterisiz siparişi de gösterir. Bekleyenler'in kapanması: sayfa, dört işlem, menü, ürün, satın alma ve panel.
6. Güvenlik denetimi, tarayıcıda deneme, belgeler.

`npm run dev:local -- --empty` artık rol seçtirmez, gerçek kurulum gibi şifre sorar; `LOCAL_ROLE_LOGIN` kalkar.

### Biter

- Uydurma, süresi geçmiş ya da kapatılmış hesaba ait çerezle hiçbir ekran açılmaz, hiçbir işlem çalışmaz. Bütün ekranlar ve işlemler tek tek denenir.
- Demo olmayan kurulumda rol çerezi işe yaramaz.
- Veritabanında ne şifre ne de oturum anahtarı açık halde bulunur.
- Beş yanlıştan sonra bekleme başlar, ama daha önce giriş yapmış tarayıcı girebilir. Geçici şifreyle giren, şifresini değiştirmeden hiçbir şey açamaz.
- Aynı anda gelen iki istek son yöneticiyi kapatamaz.
- Bir kişi siparişi iptal eder, bir başkası fiyatı değiştirir; ikisi de ekranda adıyla görünür. Aynı bağlantıdan arka arkaya geçen iki kişinin işi karışmaz.
- Satış + Depo rolündeki kişiyle bütün ekranlar gezilir; maliyet ve kâr hiçbir yerde çıkmaz. Yalnızca Satış rolü yoldaki malı görmez.
- Tek kişi sipariş girer, kargolar ve hakedişi kaydeder. Bölüm 6'daki 490 / 1.688 / −160 yine çıkar.
- Demo bugünkü gibi çalışır.

### Bu aşamada yok

E-postayla şifre yenileme, iki adımlı giriş, gerçek bir işletme için ayrı yayın (Aşama 11; ücretli barındırma ister).

## Aşama 8: Sipariş ve kargo, dosyayla

- Panelden indirilen sipariş dosyası yüklenir. Tekillik kanal ve paket numarasıyla sağlanır, sipariş numarasıyla değil.
- Gelen sipariş hemen onaylanır ve stok ayırır. Stok yetmezse ya da ürün eşleşmezse "Elle bak" listesine düşer, kaybolmaz.
- Kargo firması, takip numarası, fatura numarası siparişte görünür
- Sipariş no, paket no, takip no ve barkodla arama; yazdırılabilir "Bugün toplanacaklar"
- **Biter:** Aynı dosya iki kez yüklenince hiçbir şey değişmez. Kargodan önceki iptal ayrılan ürünü serbest bırakır. Teslim bilgisi siparişi kapatır. İçinde ad ve adres olan deneme dosyasından veritabanına bu bilgiler geçmez.

Dışarıdan gelen durumun karşılığı:

| Gelen haber | Programda |
|---|---|
| Yeni, hazırlanıyor, faturalandı | Onaylandı, ürün ayrılır |
| Ödeme bekliyor | Ürün ayrılır, kargolamaya kapalı |
| Kargoda | Kargolandı: stok düşer, fişler yazılır |
| Teslim edildi | Tamamlandı (kargolama kaçmışsa önce o yazılır) |
| İptal, kargodan önce | İptal, ürün serbest kalır |
| İptal, kargodan sonra; teslim edilemedi; iade; bölünme | Elle bak. Stok ancak mal depoya gelince artar. |

## Aşama 9: Ödeme kontrolü, satır satır

- Ödeme dosyası siparişlerle eşleşir: eksik, fazla, ödenmemiş, bulunamayan ve program öncesine ait satırlar ayrı görünür
- Kısmi ödeme, ödeme tarihi, siparişe bağlı olmayan kesintiler (reklam, ceza)
- Karşılaştırma kalem kalem yapılır (komisyon, kargo, stopaj), kuruş farkı için pay bırakılır
- Sipariş kârında "tahminî" ve "kesinleşen" ayrılır
- Mali müşavire CSV döküm
- **Biter:** Bilerek bozulmuş dosyada eksik ödeme, unutulan sipariş ve fazla kesinti tek tek bulunur. Aynı dosya ikinci kez yüklenince hiçbir şey değişmez. 120 hesabının bakiyesi açık satırların toplamına eşittir.

## Aşama 10: Otomatik bağlantı

- Önce uydurma pazaryeriyle: sipariş çekme, stok gönderme (gönderildi, kabul edildi, hata), bağlantı kopması, "son başarılı eşitleme", "şu tarihleri yeniden çek"
- Sonra satıcının en çok sattığı **tek** gerçek pazaryeri, onun hesabı ve deneme ortamıyla
- Düzenli çekme kullanılır, dışarıya açık webhook ucu konmaz (herkese açık demoda kötüye kullanılabilir)
- **Biter:** Bağlantı kesilip dönünce sipariş eksik kalmaz. Son ürün satılınca diğer kanala 0 gider. İki kanal gecikme sırasında aynı son ürünü satarsa biri onaylanır, diğeri "karşılanamıyor" görünür.
- Gecikme sırasındaki çifte satış tamamen önlenemez, yalnızca azalır ve hemen fark edilir.

## Aşama 11: Gerçek işletmeyle deneme

- Ücretli barındırma, günlük yedek, KVKK ve fatura için uzman görüşü
- Giriş adresine barındırıcıda istek sınırı. Her istekte başka ad yazan biri deneme sınırına takılmaz; içeri giremez ama gerçek girişi saniyelerce bekletebilir (denetimde ölçüldü: 80 istekle 0,2 saniye yerine 3,9 saniye). Açık oturumlar etkilenmez.
- **Biter:** Bir işletme programı eski düzeniyle yan yana kullanır; stok ve geçmiş bir ayın ödeme rakamları tutar.

## Kod olmayan ön koşul

Aşama 8'den önce bir satıcıyla konuşmak ve kişisel bilgisi silinmiş birer sipariş, iade ve ödeme dosyası almak. Panel dosyalarının sütunlarını henüz görmedik; biçim tahminle yazılmaz.

## Onay isteyen değişiklikler

| Nerede | Değişiklik | Ne zaman |
|---|---|---|
| CLAUDE.md kural 7, TASARIM 11 ve 17 | Sipariş fiyat ve oranla gelirse o, gelmezse üründen ve kanaldan okunur. Her durumda satıra kopyalanır. | Aşama 6 |
| TASARIM 2 ve 10 | Pazaryeri bağlantısı kapsama girer, Aşama 6-11 eklenir | Aşama 6 |
| TASARIM bölüm 9 | Gece sıfırlaması yalnızca demoda | Aşama 6 |
| Aşama 5'in açığı | Tanıtım kaydı ertelenir, çünkü ekranlar değişecek | Aşama 6 |
| TASARIM 4 | Şifreli giriş, bir kişiye birden çok rol, Kullanıcılar ekranı. Yeni kütüphane yok (önceki öneri Better Auth'tu). | Aşama 7 |
| Boş kurulumdaki veriler | Aşama 6'da girilmiş müşteri adları silinir | Aşama 7 |
| TASARIM 7 ve 8 | Onayı ve teslimi sistem de yapabilir | Aşama 8 |
| TASARIM 15 | Kâra diğer pazaryeri kesintileri girer | Aşama 9 |
| CLAUDE.md "gerçek pazaryeri adı yok" | Yalnızca demo için geçerli olur | Aşama 10 |

Canlı veritabanı değişikliği, commit ve push her aşamada ayrıca sorulur.

## Kapsam dışı

e-Fatura gönderimi, kısmi sevk, bölünen paketin otomatik işlenmesi, otomatik iade, dönem kapama, kira ve maaş, kendi sitesi için kargo firması bağlantısı. Bekleyen müşteri listesi iletişim bilgisi gerektirdiği için gerçek kurulumda KVKK kararına kadar kapalıdır.

## Kodlarken dikkat

- 001-013 dosyaları canlıda uygulandı, düzenlenmez. Değişiklik 014 ve sonrasında yapılır. Sıra: önce veritabanı, sonra push.
- 009, yalnızca yazılışı farklı iki ürüne izin vermez ("Krampon" ile "KRAMPON"). Ziyaretçi canlı demoda böyle bir ikiz açtıysa dosya hata verir ve hiçbir şey değişmez. Uygulamadan önce bakılır, varsa önce demo sıfırlanır.
- 010 dosyası var olan demo veritabanını tanır ve işareti kendisi açar. Canlıya uygulandıktan sonra işaretin açık olduğu ve sıfırlamanın çalıştığı denenir.
- Yeni tablolar `reset_demo` içindeki ve `tests/dashboard.test.ts` içindeki truncate listelerine eklenir.
- `seed_demo` sabit numaralara ve sabit rastgele sıraya dayanır; yeni demo verisi döngüden sonra, `random()` kullanmadan eklenir.
- Satır bilgisi (fiyat, komisyon) `p_lines` içinde gider, tutarlar JSON'da metin olarak taşınır. Fonksiyonun parametreleri değişecekse önce `drop function` yazılır; yoksa PostgreSQL ikinci bir sürüm açar.
- Dış durum `order_status` türüne eklenmez, ayrı sütunda tutulur.
- Şifre özeti: scrypt N=2^15, r=8, p=3; `maxmem` elle verilir (varsayılan sınırla hata veriyor, denendi), eşzamansız sürüm kullanılır, ayar özetin yanında saklanır. Deneme önce tek SQL ile sayılır, sonra özet hesaplanır; kayıtlı olmayan adda da sahte özet hesaplanır, yoksa cevabın hızı adın kayıtlı olmadığını ele verir.
- Kişi bilgisi `set_config(..., true)` ile yalnızca o işlem boyunca geçerlidir. Bağlantıya kalıcı yazılırsa sıradaki kişinin işi öncekinin adına kaydolur.
- `movement_history` görünümü sonradan eklenen sütunu göstermez, yenilenir; yeni sütun sona eklenir.
- Bekleyenler izni kapanınca panelin son kutusu Satış rolüne yoldaki malı göstermeye başlar. O kutu `purchasing.view` iznine bağlanır.
- Test veritabanı demo değildir; test bağlantısı bir deneme kullanıcısıyla açılır.

## Doğrulanmamış olanlar

- Pazaryeri panellerinin sipariş ve ödeme dosyalarında hangi sütunların olduğu
- Dosyayla toplu stok yüklemenin panellerde nasıl çalıştığı
- Sipariş numarasının tek başına kişisel veri sayılıp sayılmayacağı (hukukçuya sorulmalı)
- Özel entegratörlerin (e-Fatura kesen izinli firmalar) API ve ücretleri

## Kaynaklar

27 Aralık 2026'da bakıldı.

- e-Fatura ve e-Arşiv sınırları, güncel tebliğ: https://ebelge.gib.gov.tr/dosyalar/tebligler/Dipnotlu_Guncel_Sekli_ile_509_Sira_No'lu_VUK_Genel_Tebligi.pdf
- Yurt dışına veri aktarımı: https://www.kvkk.gov.tr/Icerik/2053/Yurtdisina-Aktarim
- Yurt dışı bulut kararı: https://www.kvkk.gov.tr/Icerik/7558/2022-249
- Vercel şartları ve planları: https://vercel.com/legal/terms, https://vercel.com/docs/plans/pro-plan
- Neon fiyatları ve yedek: https://neon.com/pricing, https://neon.com/docs/manage/backups
- Pazaryeri belgeleri: https://developers.trendyol.com/docs/webhook-model, https://developer.n11.com/documentation/n11-siparis-entegrasyonu/siparis-listeleme-servisi/
- Giriş için Next.js önerisi: https://nextjs.org/docs/app/guides/authentication
- Better Auth: https://better-auth.com/docs/plugins/username, https://better-auth.com/docs/plugins/admin
- Şifre özeti ve uzunluğu: https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html, https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html
- Oturum ve deneme sınırı: https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html, https://community.owasp.org/Slow_Down_Online_Guessing_Attacks_with_Device_Cookies
