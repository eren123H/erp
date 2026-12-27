# ERP Tasarımı

Spor giyim ve ayakkabı satan bir e-ticaret firması için küçük ama uçtan uca çalışan ERP.

- Tarih: 26 Aralık 2026
- Durum: Eren onayladı (26 Aralık 2026). İlk altı aşamanın kodu yazıldı.
- 27 Aralık 2026: Eren projenin gerçek bir satıcının işine yaramasını istedi. Aşama 6-11 eklendi, 11. ve 17. kural değişti. Ayrıntı: [PLAN-GERCEK-KULLANIM.md](PLAN-GERCEK-KULLANIM.md)

"Benim kararım" yazan yerleri Eren tek tek onaylamadı; Claude seçti, istenirse değişir.

## 1. Amaç

ERP'nin mantığı şu: bir işlem tek yere girilir, ilgili her yere kendiliğinden yansır. Bir sipariş kargolanınca stok düşer, alacak doğar, muhasebe kaydı oluşur, kâr hesaplanır. Bu proje o zinciri çalışır halde gösterir.

**Kime gösterilecek?** ERP ve IT tarafında çalışanlara (varsayım). Bu yüzden iş süreci ve SQL raporları önde.

**Başardık demek için:** Linke tıklayan biri, üye olmadan, birkaç dakikada bir siparişi kargolar ve o siparişin stokta, muhasebede ve kârda ne değiştirdiğini tek ekranda görür.

**Aşama 6'dan sonraki ölçü:** Küçük bir spor giyim satıcısı bunu kendi verisiyle gerçekten kullanabilir mi? Yanıtlaması gereken üç soru: Hangi satış gerçekten kazandırdı? Pazaryeri parayı doğru yatırdı mı? Stok bütün kanallarda aynı mı?

**Neden bu sektör?** (Benim kararım)
- Aynı ürünün renk ve beden seçenekleri stok takibini gerçekten zorlaştırır.
- İade çoktur; iadenin maliyeti çoğu firmada görünmez.
- Aynı ürün birkaç kanalda birden satılır, son ürünün iki kişiye satılma riski vardır.

## 2. Kapsam

**Var:** Ürün ve stok, satın alma, satış ve iade, bekleyen müşteri listesi, otomatik muhasebe kaydı, pazaryeri ödeme kontrolü, raporlar, rol ile giriş.

**Aşama 6-11 ile gelecek:** Kendi verisiyle başlama, şifreli giriş, pazaryerinden sipariş ve ödeme dosyası, pazaryeri bağlantısı.

**Yok:** Üretim, bordro, İK, gerçek e-Fatura/e-Arşiv gönderimi, gerçek e-posta/SMS, mobil uygulama, çok firma, döviz.

**Olursa başarısız sayılır:**
- Yarım kalmış altı bölüm. Biten iki bölüm daha iyidir.
- Hazır yönetim paneli şablonuna benzemesi.
- Stok ile muhasebenin birbirini tutmaması.
- Linkin, bakan kişi açtığında çalışmaması.

## 3. Sözlük

Arayüz Türkçe, kod ve tablo adları İngilizce (benim kararım).

| Ekranda | Kodda | Anlamı |
|---|---|---|
| Ürün | `product` | "Çim saha kramponu" |
| Varyant | `variant` | O ürünün siyah, 42 numara hali. Stok burada tutulur. |
| Barkod | `barcode` | Ürünün üstündeki numara. Her varyantın kendi barkodu olur. |
| Stok kodu | `sku` | Satıcının varyanta kendi verdiği kod |
| Stok hareketi | `stock_movement` | Stoku artıran ya da azaltan her kayıt |
| Eldeki | `on_hand` | Depoda fiilen duran adet |
| Ayrılan | `reserved` | Onaylanmış ama kargolanmamış siparişlerin adedi |
| Satılabilir | `available` | Eldeki − ayrılan |
| Mal kabul | `goods_receipt` | Tedarikçiden gelen ürünün depoya girişi |
| Kanal | `channel` | Satışın geldiği yer: kendi sitemiz ya da bir pazaryeri |
| Bekleyen | `waitlist_entry` | Stokta olmayan ürünü isteyen müşteri |
| Hakediş | `payout` | Pazaryerinin kesintilerden sonra yatırdığı para |
| Fiş | `journal_entry` | Muhasebe kaydı. Borç toplamı alacak toplamına eşit olmak zorundadır. |
| Mizan | trial balance | Bütün hesapların borç/alacak toplamlarını gösteren kontrol tablosu |

## 4. Roller

Demo girişinde şifre yok; ziyaretçi rolünü seçer. Gerçek kurulumda herkes kendi kullanıcı adı ve şifresiyle girer, dışarıdan üye olunmaz. İzin kontrolü sunucuda yapılır, sadece düğmeyi gizlemek yetmez.

Bir kişinin birden çok rolü olabilir; rollerinden biri izin veriyorsa işi yapar. Kayda kişinin adı ve o işe izin veren rol yazılır.

| | Yönetici | Satış | Depo | Muhasebe |
|---|---|---|---|---|
| Ürün ve stok | düzenler | görür | hareket girer | görür |
| Satın alma | düzenler | – | mal kabul yapar | görür |
| Sipariş ve iade | düzenler | düzenler | kargolar, iade alır | görür |
| Bekleyen müşteri | düzenler | düzenler | görür | – |
| Muhasebe, hakediş | görür | – | – | düzenler |
| Maliyet ve kâr | görür | – | – | görür |
| Kanallar, tedarikçiler, ürün dosyası | düzenler | – | – | – |
| Sayım dosyası | yükler | – | yükler | – |
| Kullanıcılar (gerçek kurulumda) | düzenler | – | – | – |

Gerçek kurulumda müşteri adı tutulmaz; bekleyen müşteri satırı yalnızca demoda geçerlidir. Kullanıcı hesabı silinmez, kapatılır. Son yönetici kapatılamaz.

## 5. İş kuralları

### Stok
1. Stok rakamı elle yazılmaz. Eldeki adet her zaman hareketlerin toplamıdır.
2. Hareket silinmez, değiştirilmez. Hata ters hareketle düzeltilir.
3. Eldeki adet eksiye düşemez.
4. Hareket türleri: açılış, mal kabul, sevk, iade girişi, sayım farkı, hasar.

### Satın alma
5. Tedarikçi siparişi parça parça gelebilir. 20 sipariş edilip 12 geldiyse 8 açık kalır.
6. Maliyet **hareketli ağırlıklı ortalama** ile hesaplanır (benim kararım; anlatması ve kontrolü kolay). Örnek: elde 1.000 TL'den 10 adet varken 1.200 TL'den 10 adet gelirse yeni maliyet 1.100 TL olur.

### Sipariş
7. Yol: **Yeni → Onaylandı → Kargolandı → Tamamlandı.** Yan yollar: İptal (kargodan önce), İade (kargodan sonra). Tamamlandı, müşteriye teslim edildi demektir; ödeme ayrıca hakedişte izlenir.
8. Onaylama anında ürün ayrılır. Satılabilir adet yetmiyorsa onay reddedilir.
9. Son ürün için iki kanaldan aynı anda sipariş gelirse yalnızca biri onaylanır.
10. Stok kargolama anında düşer. Satış ve maliyet kaydı da o an oluşur.
11. KDV oranı ve liste fiyatı üründe durur, satış anında sipariş satırına kopyalanır. Sipariş kendi satış fiyatıyla gelirse (indirim, kampanya) o fiyat yazılır. Oran sonradan değişse de eski sipariş değişmez. Bu sektörde ayakkabı ve giyim %10, top gibi ekipman %20 olduğu için aynı siparişte iki oran bulunabilir.

### Bekleyen müşteri
12. Stokta olmayan varyant için müşteri, adet ve tarih kaydedilir.
13. Mal kabul yapılınca o varyantı bekleyenler tarih sırasıyla "haber verilecekler" listesine çıkar. Gerçek mesaj gönderilmez.
14. Durumlar: Bekliyor → Haber verildi → Siparişe döndü ya da Vazgeçti.

### Kâr
15. Sipariş kârı = net satış − ürün maliyeti − komisyon − kargo. Hepsi KDV hariç.
16. Stopaj kârdan düşülmez. Peşin ödenmiş vergidir, yalnızca bankaya gelen parayı azaltır.
17. Kesinti oranları kanalın ayarında durur: komisyon oranı, kargo bedeli, stopaj oranı. Kendi sitemizde stopaj 0'dır. Sipariş kendi komisyonu ya da kargo bedeliyle gelirse o kullanılır, gelmezse kanaldaki. Her durumda satış anında siparişe kopyalanır; ayar sonradan değişse de eski sipariş değişmez.
18. İade edilen siparişte komisyon geri alınır, gidiş ve dönüş kargosu gider olarak kalır (benim kararım). İade gelen ürün hasarlıysa önce iade girişi, sonra hasar hareketi yazılır.

### Muhasebe
19. Fişleri kullanıcı yazmaz; stoku ya da parayı değiştiren her işlem kendi fişini üretir.
20. Borcu alacağına eşit olmayan fiş veritabanına giremez.
21. Bir işlem ya bütün etkileriyle kaydolur ya hiç kaydolmaz. Stok düşüp fişin oluşmaması mümkün olmamalıdır.

## 6. Örnek sipariş

Bu rakamlar aynı zamanda ana testtir. Program bunları birebir üretmelidir.

Pazaryerinden 1 adet krampon, 2.200 TL (KDV %10 dahil). Komisyon %18, kargo 96 TL (ikisinin KDV'si %20 ve içinde), stopaj %1, ürün maliyeti 1.100 TL. Komisyon ve kargo rakamları örnektir.

| Kalem | KDV hariç | KDV | Toplam |
|---|---:|---:|---:|
| Satış | 2.000 | 200 | 2.200 |
| Komisyon | 330 | 66 | 396 |
| Kargo | 80 | 16 | 96 |
| Stopaj (2.000 × %1) | | | 20 |

- **Bankaya gelen:** 2.200 − 396 − 96 − 20 = **1.688 TL**
- **Kâr:** 2.000 − 1.100 − 330 − 80 = **490 TL**
- **Ürün iade edilirse:** gidiş ve dönüş kargosu kalır, sonuç **−160 TL**

| Fiş | Borç | Alacak |
|---|---|---|
| Satış | 120 Alıcılar 2.200 | 600 Yurt İçi Satışlar 2.000 · 391 Hesaplanan KDV 200 |
| Maliyet | 621 Satılan Ticari Mallar Maliyeti 1.100 | 153 Ticari Mallar 1.100 |
| Komisyon ve kargo faturası | 760 Pazarlama Satış Dağıtım Giderleri 410 · 191 İndirilecek KDV 82 | 320 Satıcılar 492 |
| Hakediş | 102 Bankalar 1.688 · 193 Peşin Ödenen Vergiler 20 · 320 Satıcılar 492 | 120 Alıcılar 2.200 |
| İade olursa | 610 Satıştan İadeler 2.000 · 191 İndirilecek KDV 200 | 120 Alıcılar 2.200 |
| İade stok girişi | 153 Ticari Mallar 1.100 | 621 Satılan Ticari Mallar Maliyeti 1.100 |
| İadede komisyonun geri alınması | 320 Satıcılar 396 | 760 Pazarlama Satış Dağıtım Giderleri 330 · 191 İndirilecek KDV 66 |
| Dönüş kargosu | 760 Pazarlama Satış Dağıtım Giderleri 80 · 191 İndirilecek KDV 16 | 320 Satıcılar 96 |

Satış dışındaki stok hareketlerinin fişleri (benim kararım, sadeleştirilmiş):

| Hareket | Borç | Alacak |
|---|---|---|
| Açılış stoku | 153 Ticari Mallar | 500 Sermaye |
| Mal kabul | 153 Ticari Mallar · 191 İndirilecek KDV | 320 Satıcılar |
| Sayım eksiği | 197 Sayım ve Tesellüm Noksanları | 153 Ticari Mallar |
| Sayım fazlası | 153 Ticari Mallar | 397 Sayım ve Tesellüm Fazlaları |
| Hasar | 689 Diğer Olağandışı Gider ve Zararlar | 153 Ticari Mallar |

Bu tablo olmazsa 153 hesabı depodaki malın değeriyle tutmaz.

Muhasebe kısmı portföy için sadeleştirildi, mali müşavir kontrolünden geçmedi. README'de de böyle yazılacak.

## 7. Ekranlar

1. **Giriş:** Demoda rol seçimi ve projenin iki cümlelik açıklaması. Gerçek kurulumda kullanıcı adı ve şifre.
2. **Ürünler:** Arama, filtre, satılabilir adet, kritik stok işareti.
3. **Ürün detayı:** Renk × beden tablosu, altında stok hareketleri.
4. **Satın alma:** Tedarikçi siparişleri, kısmi mal kabul.
5. **Siparişler:** Kanal ve duruma göre liste. "Örnek sipariş getir" düğmesi pazaryerinden sipariş gelmiş gibi yapar.
6. **İz:** Projenin yıldızı. Aşağıda.
7. **Bekleyenler:** Kim, neyi, ne zamandır bekliyor; stoku gelenler üstte. Yalnızca demoda.
8. **Muhasebe:** Fişler, mizan, hakediş kontrolü.
9. **Raporlar:** Bölüm 8.
10. **Ürünleri dosyadan yükle:** Excel'den kaydedilen CSV ile ürün, varyant, barkod ve açılış stoku. Önce önizleme; hatalı satır varsa hiçbir şey yazılmaz.
11. **Sayımı dosyadan yükle:** Barkod ve sayılan adet. Farkı program bulur.
12. **Ayarlar:** Kanallar ve kesinti oranları, tedarikçiler, kullanıcılar.

İz ekranının taslağı:

```
Sipariş 1042 · Pazaryeri A                KARGOLANDI
1 × Çim saha kramponu, siyah, 42           2.200 TL

STOK       Eldeki 6 → 5        Ayrılan 1 → 0
ALACAK     Pazaryeri A                 +2.200
MUHASEBE   120  Alıcılar        2.200 borç
           600  Yurt içi satış  2.000 alacak
           391  Hesaplanan KDV    200 alacak
KÂR        2.000 satış
          −1.100 maliyet
          −  330 komisyon
          −   80 kargo
          =  490 TL

12:04 Sipariş geldi · 12:06 Onaylandı · 15:30 Kargolandı
```

Her satır kendi kaydına götürür: stok satırı harekete, muhasebe satırı fişe.

## 8. Raporlar

Her rapor veritabanında okunabilir bir SQL görünümü (view) olur ve ekranda "SQL'i göster" ile açılır. ERP ilanlarında en çok sorulan beceri bu.

1. **Kanal kârlılığı:** Hangi kanal çok satıyor, hangisi gerçekten kazandırıyor?
2. **Beden ve renk satışı:** Hangi numara bitiyor, hangisi rafta bekliyor?
3. **İade:** Ürün ve nedene göre iade oranı, iadenin toplam maliyeti.
4. **Stok değeri ve kritik stok:** Depodaki malın değeri, sipariş verilmesi gerekenler.
5. **Hakediş kontrolü:** Pazaryerinin yatırması gereken ile yatırdığı arasındaki fark.

## 9. Yollar ve seçim

| Yol | Artısı | Eksisi |
|---|---|---|
| **Next.js + PostgreSQL + Vercel (seçildi)** | Canlı link, güçlü SQL, bilinen düzen | Python geri planda |
| Python + React | En güçlü dil öne çıkar | Kurulacak parça fazla |
| Odoo modülü | Gerçek bir ERP öğretir | "Benim yazılımım" demek zor |

**Supabase yerine Neon.** İlk plan Supabase'di. Ücretsiz planı en fazla 2 aktif projeye izin veriyor. Ayrıca bir hafta kullanılmayan projeyi durduruyor; linke sonradan bakan kişi kapalı site görebilirdi. Neon'un ücretsiz planı boştayken uyuyup istek gelince kendiliğinden uyanıyor. İkisi de PostgreSQL olduğu için SQL kodu değişmez, istenirse geri dönülebilir.

**Teknik kararlar (benim kararım)**
- Next.js, TypeScript, PostgreSQL. Sürümler kurulum günündeki güncel kararlı sürüm.
- Kritik işlemler (mal kabul, onay, kargolama, iade, hakediş) PostgreSQL fonksiyonu olur. Kural 9, 20 ve 21 böylece veritabanında garanti altına girer.
- Para `numeric` tutulur, hesap SQL'de yapılır. JavaScript'in ondalık sayıları kuruş kaçırır.
- Şema değişiklikleri numaralı SQL dosyalarıdır; veritabanı sıfırdan kurulabilir.
- Demo verisi her gece başlangıç haline döner. Herkese açık demoda ziyaretçinin yazdığı şey en fazla bir gün kalır.
- Demo ve gerçek kurulum ayrıdır: aynı kod, ayrı veritabanı. Veritabanındaki `is_demo` işareti kapalıyken gece sıfırlaması, demo sınırları, örnek sipariş ve şifresiz rol seçimi çalışmaz.
- Veriler tamamen uydurmadır. Gerçek marka, firma ve kişi adı kullanılmaz.

**Ana tablolar**
- Ayar: `app_settings` (demo işareti)
- Giriş: `users`, `user_sessions`, `user_devices`, `sign_in_attempts`; kim yaptı: `change_log`
- Ürün: `products`, `product_variants`, `stock_movements`
- Satın alma: `suppliers`, `purchase_orders`, `purchase_order_lines`, `goods_receipts`, `goods_receipt_lines`
- Satış: `channels`, `customers`, `sales_orders`, `sales_order_lines`, `returns`, `return_lines`, `waitlist_entries`
- Muhasebe: `accounts`, `journal_entries`, `journal_lines`, `payouts`, `payout_lines`

## 10. Aşamalar

Her aşama kendi başına çalışır ve canlıya çıkar. Bir aşama bitmeden sonrakine geçilmez.

### Aşama 1: Ürün ve stok
Ürünler, ürün detayı, stok hareketi, sayım farkı, rol ile giriş (Yönetici ve Depo), örnek veri, gece sıfırlama, canlı link.
- Başlamadan: firma adı ve ekran tasarımı için 2-3 seçenek gösterilir, Eren seçer.
- Biter: Her varyantta eldeki adet hareketlerin toplamına eşit. Eldekinden fazla çıkış reddediliyor. Link telefonda ve bilgisayarda açılıyor.

### Aşama 2: Satın alma
Tedarikçi, sipariş, kısmi mal kabul, ortalama maliyet.
- Biter: 20 adetlik siparişin 12'si gelince 8 açık kalıyor. 10 × 1.000 ve 10 × 1.200 sonrası maliyet 1.100 TL.

### Aşama 3: Satış ve İz
Kanallar, sipariş yolu, iade, bekleyenler, Satış rolü, İz ekranı (stok, alacak, kâr).
- Biter: Bölüm 6'daki sipariş 490 TL kâr, iadesi −160 TL veriyor. Son ürüne aynı anda gelen iki siparişten yalnızca biri onaylanıyor. Mal kabulde bekleyenler sırayla listeleniyor.
- **Buradan sonra portföye girebilir.**

### Aşama 4: Muhasebe
Otomatik fişler, mizan, hakediş kontrolü, Muhasebe rolü, İz ekranına muhasebe satırları.
- Biter: Bölüm 6'daki fişler birebir oluşuyor. Dengesiz fiş reddediliyor. Mizanda borç alacağa eşit. 153 hesabı stok değeriyle tutuyor. Eksik yatan hakediş farkı görünüyor.

### Aşama 5: Raporlar ve sunum
Beş rapor, "SQL'i göster", README, kısa tanıtım kaydı, portföy sitesine ekleme.
- Biter: Projeyi hiç bilmeyen biri README'yi okuyup demoyu yardımsız kullanabiliyor.

### Aşama 6: Kendi verisiyle başlama
Demo işareti, kanal ve tedarikçi ekranı, barkod ve stok kodu, CSV ile ürün, açılış stoku ve sayım, siparişte gerçek satış fiyatı ve kesinti.
- Biter: Boş veritabanıyla başlayan biri SQL yazmadan ürünlerini yükler, kanalını açar, gerçek fiyatla sipariş girip kargolar. İşaret kapalıyken sıfırlama reddedilir. Bölüm 6'daki 490 / 1.688 / −160 aynen çıkar.

### Aşama 7: Gerçek giriş
Kullanıcı adı ve şifre, kullanıcılar ekranı, bir kişiye birden çok rol, her işin kimin yaptığı. Kurallar ve "Biter" maddeleri [PLAN-GERCEK-KULLANIM.md](PLAN-GERCEK-KULLANIM.md) dosyasında.

### Aşama 8-11
Dosyayla sipariş ve kargo, ödeme kontrolü, otomatik bağlantı, gerçek işletmeyle deneme. İçerikleri ve "Biter" maddeleri [PLAN-GERCEK-KULLANIM.md](PLAN-GERCEK-KULLANIM.md) dosyasında.

## 11. Eren'in yapacakları

- Aşama 1'de Neon hesabı açmak ve bağlantı bilgisini kendi `.env.local` dosyasına koymak. Sohbete yazılmaz.
- Firma adını ve ekran tasarımını seçmek.
- Commit, push ve canlıya çıkarma için onay vermek.

## 12. Kaynaklar

26 Aralık 2026'da bakıldı. Oranlar ve plan sınırları değişebilir.

- Ayakkabı (spor ayakkabı dahil) indirimli KDV listesinde: https://www.muhasebenews.com/tekstil-ve-konfeksiyon-urunleri-ile-fason-islerde-uygulanacak-kdv-orani-nedir/
- KDV oranları: https://www.alomaliye.com/2022/02/14/guncel-kdv-oranlari-5189-sayili-cumhurbaskanligi-karari-islenmis/
- E-ticaret stopajı ve KDV hariç tutar: https://www.ideasoft.com.tr/e-ticaret-stopaj-vergisi/
- Stopajın 193 hesabına kaydı: https://www.parasut.com/blog/e-ticarette-stopaj-duzenlemesi
- Supabase plan sınırları: https://supabase.com/docs/pricing
- Neon ve Supabase karşılaştırması (Neon'un kendi sayfası): https://neon.com/guides/neon-vs-supabase-free-plan
