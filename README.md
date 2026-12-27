# Dokuzuncu Kulvar ERP

Spor giyim ve ayakkabı satan bir e-ticaret firması için küçük ama uçtan uca çalışan bir ERP. ERP, firmanın stok, satış, satın alma ve muhasebesini tek veritabanında birleştiren programdır.

Asıl fikir **İz ekranı**: Bir siparişi kargoladığında o siparişin stokta, müşteri alacağında, muhasebede ve kârda neyi değiştirdiğini tek sayfada görürsün. Stok ve alacak önceki ve sonraki haliyle, kâr ve muhasebe fişleri kalem kalem görünür. Stok, alacak ve fiş satırları kendi kaydına götürür.

Portföy projesidir. Firma, müşteri, kanal ve bütün rakamlar uydurmadır.

**Canlı demo: https://dokuzuncu-kulvar-erp.vercel.app**

## İki dakikada dene

1. [Siteyi aç](https://dokuzuncu-kulvar-erp.vercel.app), giriş ekranında **Yönetici** rolünü seç. Şifre yok.
2. Açılan **Panel** ekranında **Örnek sipariş getir**'e bas. Pazaryerinden sipariş gelmiş gibi olur.
3. **Onayla**: ürün bu müşteriye ayrılır, stok henüz düşmez.
4. **Kargola**: stok düşer, üç muhasebe fişi yazılır, siparişin kârı ortaya çıkar. Hepsi aynı ekranda.
5. **İade al** ile geri dönüşü dene; komisyonun geri geldiğini, iki kargonun gider kaldığını gör.

Menünün altındaki **Değiştir** ile başka bir role geçebilirsin. Depo maliyeti görmez, Satış kargolayamaz, bankaya yatan parayı yalnızca Muhasebe girer. Denediklerin her gece 03.00 ile 04.00 arasında silinir, demo başlangıç haline döner.

## Örnek sipariş

Sipariş 1042, 1 adet krampon, 2.200 TL (KDV dahil):

| | TL |
|---|---:|
| Net satış | 2.000 |
| Ürün maliyeti | −1.100 |
| Komisyon (%18) | −330 |
| Kargo | −80 |
| **Kâr** | **490** |

Bankaya gelen para 1.688 TL'dir. Kârla aynı değildir, çünkü banka tarafında KDV ve stopaj (devlete peşin kesilen vergi) da vardır. Ürün iade edilirse sonuç −160 TL olur. Bu üç rakam projenin ana testidir.

## Nasıl çalışıyor

Önemli kurallar arayüzde değil, veritabanının içindedir. Ekranda bir hata olsa bile kural bozulmaz.

- **Stok elle yazılmaz.** Eldeki adet, stok hareketlerinin toplamıdır. Hareket silinmez; hata ters kayıtla düzeltilir. ([003_stock.sql](db/migrations/003_stock.sql))
- **Son ürün iki kişiye satılmaz.** Onay sırasında ürün satırı kilitlenir. Aynı anda gelen iki siparişten ikincisi bekler, sonra reddedilir. ([005_sales.sql](db/migrations/005_sales.sql))
- **Ya hep ya hiç.** Kargolamada stok, satış, maliyet ve komisyon kayıtları tek veritabanı işleminde yazılır. Biri olmazsa hiçbiri olmaz.
- **Dengesiz fiş giremez.** Borcu alacağına eşit olmayan muhasebe kaydını veritabanı reddeder. ([002_guards.sql](db/migrations/002_guards.sql))
- **Kuruş kaçmaz.** Para `numeric` tutulur, hesap SQL'de yapılır; JavaScript tutarı yalnızca metin olarak gösterir.
- **Satış satıldığı fiyatla yazılır.** İndirimli fiyat ya da farklı kesinti siparişle gelirse o kullanılır, gelmezse üründen ve kanaldan okunur. Her durumda siparişe kopyalanır; oran sonradan değişince eski siparişin kârı değişmez. ([011_order_terms.sql](db/migrations/011_order_terms.sql))
- **Rol izni sunucuda bakılır.** Düğmeyi gizlemek yetmez; isteği elle gönderen de reddedilir. ([permissions.ts](lib/permissions.ts))

Ürün maliyeti hareketli ağırlıklı ortalamadır: elde 1.000 TL'den 10 adet varken 1.200 TL'den 10 adet gelirse maliyet 1.100 TL olur.

Beş rapor da okunabilir SQL görünümüdür ([007_reports.sql](db/migrations/007_reports.sql)). Ekranda **SQL'i göster** ile sorgu açılır.

## Kurulum

Node.js 20.19, 22.13, 24 ya da daha yenisi gerekir.

```bash
npm install
```

```bash
npm run dev:local
```

Bu komut proje klasöründe küçük bir PostgreSQL açar, tabloları ve demo verisini kurar, siteyi http://localhost:3000 adresinde başlatır. Hesap ya da ayar gerekmez.

Neon'daki bir veritabanına bağlanmak için `.env.example` dosyasını `.env.local` adıyla kopyalayıp doldur, sonra:

```bash
npm run db:migrate
```

```bash
npm run db:demo
```

```bash
npm run dev
```

`db:demo` veritabanındaki her şeyi silip demo verisini baştan kurar. Yalnızca boş ya da zaten demo olan veritabanında çalışır; içinde başka kayıt varsa reddedilir.

Canlıya çıkarken önce tablolar ve demo verisi kurulur, sonra site yayınlanır. Vercel'de iki ortam değişkeni gerekir: `DATABASE_URL` ve gece sıfırlamasını koruyan `CRON_SECRET`.

## Kendi verinle başlamak

Demo ile gerçek kurulum aynı koddur, veritabanları ayrıdır. Veritabanındaki `is_demo` işareti kapalıyken gece sıfırlaması, demo sınırları, örnek sipariş ve şifresiz rol seçimi çalışmaz. Boş bir kurulumu kendi bilgisayarında açmak için:

```bash
npm run dev:local -- --empty
```

Panel üç adım gösterir:

1. **Kanalını ekle:** komisyon, kargo bedeli, stopaj.
2. **Ürünlerini yükle:** Excel'den kaydettiğin CSV ile ürünler, barkodlar, raftaki adetler ve maliyetleri. Örnek dosya ekrandan iner.
3. **İlk siparişi gir:** satıldığı fiyatla.

Yüklemeden önce her satır önizlenir. Tek satır bile hatalıysa hiçbir şey yazılmaz, hata satırın altında yazar. Aynı dosya ikinci kez yüklenince hiçbir şey değişmez. "SİYAH" ile "siyah" ya da "42.5" ile "42,5" aynı sayılır ve yalnızca yazılışı farklı ikinci ürün açılamaz; satır hep doğru ürünü bulur. ([009_variant_codes.sql](db/migrations/009_variant_codes.sql)) Maliyeti yanlış yazılan açılış, ürün sayfasında **Geri al** ile ters çevrilir ve doğrusu yeniden girilir. Sayım da aynı yolla girilir: listeyi indir, raftaki adetleri yaz, geri yükle. ([012_import.sql](db/migrations/012_import.sql), [013_reverse_opening.sql](db/migrations/013_reverse_opening.sql), [lib/import](lib/import))

Şifreli giriş henüz yok. Bu yüzden boş kurulum yalnızca kendi bilgisayarında açılır, aynı ağdaki başka biri bağlanamaz; yayınlanırsa giriş ekranı kapalı kalır. Sonraki adımlar [gerçek kullanım planında](docs/PLAN-GERCEK-KULLANIM.md).

## Testler

```bash
npm test
```

Testler geçici bir PostgreSQL'de çalışır. İş kuralları, aynı anda gelen siparişler, muhasebe fişleri, raporlar ve her rolün her işlem için izni denenir.

## Klasörler

| Klasör | İçinde |
|---|---|
| `db/migrations` | Tablolar, kurallar, iş fonksiyonları, raporlar, demo verisi |
| `lib/actions` | Formlardan gelen istekler: izin kontrolü, girdi kontrolü, veritabanı çağrısı |
| `lib/queries` | Ekranların okuduğu sorgular |
| `lib/import` | CSV okuma ve önizleme |
| `app`, `components` | Ekranlar |
| `tests` | Testler |
| `docs/TASARIM.md` | Projenin tasarımı ve verilen kararlar |

Next.js, TypeScript, PostgreSQL (Neon), Tailwind CSS ve shadcn/ui kullanıldı.

## Bilerek sade bırakılanlar

- Muhasebe kısmı portföy için sadeleştirildi, mali müşavir kontrolünden geçmedi. Gerçek defter tutmak için kullanılmaz.
- Tedarikçiye ödeme yok; borç 320 Satıcılar hesabında birikir.
- Kendi sitemizden satışlar da hakediş ekranından kapanır, ayrı bir sanal pos akışı yok.
- Bekleyen müşteriye gerçek mesaj gitmez, "haber verildi" işaretlenir. **Siparişe çevir** siparişi açar ve ürünü hemen o müşteriye ayırır.
- Demo herkese açık olduğu için sınırları var: en fazla 500 varyant, 200 bekleyen kayıt, 10 kanal ve 50 tedarikçi. İlk üç kanal sabittir, ziyaretçi kendi eklediğini değiştirir. Dosya yüklenmez, aynı adımlar örnek dosyayla denenir. Ürün hareketleri, satın alma ve hakediş listelerinde son 100 kayıt görünür.
- Giriş demo içindir. Şifreli kullanıcı hesabı sıradaki aşamadır.
