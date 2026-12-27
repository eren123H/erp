# Gerçek kullanım planı

27 Aralık 2026. **Durum: Eren planı ve Aşama 6'yı onayladı; Aşama 6 canlıda.** Sonraki aşamaların kural değişiklikleri kendi aşamasından önce ayrıca sorulur.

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

- Kullanıcı adı ve şifre; hesabı yönetici açar, dışarıdan üye olunmaz. Demoda rol seçimi kalır.
- Kimin yaptığı kaydı: stok, sipariş durumu, fiyat ve oran değişiklikleri. Eski kayıtlarda yalnızca rol görünür.
- Gerçek kurulumda sipariş girerken müşteri adı istenmez, bekleyenler ekranı kapalıdır (karar 2)
- **Biter:** Çerezi elle değiştiren giremez. "Bu siparişi kim iptal etti, bu fiyatı kim değiştirdi" yanıtlanır. Bu aşama bitmeden gerçek veri internete konmaz.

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
| TASARIM 4 | Şifreli giriş ve yeni izin satırları. Yeni kütüphane: Better Auth | Aşama 7 |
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
