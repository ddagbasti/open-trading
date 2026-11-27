# TradingDD — Gereksinim ve Mimari Analizi

> **Durum:** Tamamlandı (Faz 1–8 + Son İyileştirmeler)

---

## 1. Proje Özeti

TradingView görünümüne ve temel araçlarına yakın bir kullanıcı deneyimi sunan; yapılan tüm çizimleri, şablonları, indikatör yapılandırmalarını ve izleme listesini yerel **SQLite** veritabanında saklayan bağımsız bir **masaüstü teknik analiz uygulaması**.

---

## 2. Kararlaştırılan Mimari & Çalıştırma

| Katman | Seçilen Teknoloji | Notlar |
| :--- | :--- | :--- |
| **Masaüstü Kabuğu** | Electron | Sistemde Node.js ve npm hazır durumda |
| **Arayüz** | React + TypeScript | TradingView tarzı akıcı masaüstü arayüz |
| **Grafik Motoru** | TradingView Lightweight Charts + Özel Canvas Series Primitives | Çizim araçları ve FRVP/AVP üzerinde tam kontrol ve performans |
| **Yerel Veritabanı** | SQLite (`data/tradingdd.db`) | Çizimler, şablonlar, favori araçlar, indikatör ayarları, izleme listesi ve mum verisi önbelleği + menüden tek tıkla Export/Import yedekleme |

### Çalıştırma & Başlatma Tercihi
- **Hızlı Açılış (Derleme Beklemeden):** Kurulum/güncelleme sırasında tek seferlik build alınacak (`dist/`). Sonrasında `npm start` veya tek tıkla çalıştırılabilir `TradingDD.bat` kısayolu doğrudan hazır `dist/` çıktısını **1–2 saniyede** başlatacak; her açılışta yeniden derleme beklenmeyecek.
- Geliştirme yapmak istendiğinde ayrıca `npm run dev` komutu bulunacak.

---

## 3. Piyasa Verileri & Offline Önbellek

- **Kripto Paralar:** Binance public REST + WebSocket (canlı fiyat akışı ve geniş geçmiş veri).
- **ABD Hisseleri, BIST (`*.IS`), Altın/Emtia (`GC=F`, `XAUUSD=X`):** Yahoo Finance (ücretsiz, periyodik yenileme; BIST/ABD'de ~15 dakika gecikme ve alt zaman dilimlerinde geçmiş sınırı bulunur).
- **Desteklenen Zaman Dilimleri:** `15m`, `1h`, `2h`, `4h`, `1D`, `1W`, `1M`
  - *Teknik Not:* Binance tüm zaman dilimlerini doğrudan sağlar. Yahoo Finance doğrudan `2h` ve `4h` dönmediği için bu zaman dilimleri `1h` mumlarından istemci/lokal tarafta birleştirilerek (resample) üretilir. Yahoo `1W`/`1M` mumları gerçek hafta/ay başlangıcına (Pazartesi / Ayın 1'i) normalize edilir ve canlı tail tekilleştirilir; gün içi grafiklerde eksen ve crosshair saatleri **TRT (`UTC+3`)** olarak gösterilir.
- **Offline Veri Önbelleği (Cache):** Açılan sembollerin mum verileri (OHLCV) SQLite veritabanında önbelleğe alınacak. İnternet bağlantısı olmadığında bile daha önce açılmış grafikler ve çizimler görüntülenip düzenlenebilecek; bağlantı geldiğinde veriler otomatik güncellenecek.
- **Dolar Bazlı (USD) Grafik Dönüşümü (`<SYMBOL>/USDTRY`):** TRY bazlı (BIST `*.IS`) enstrümanlarda kullanıcı `USD` görünümüne geçerek dolar bazlı grafiği inceleyebilecek *(örn. `THYAO.IS/USDTRY`, `XU100.IS/USDTRY`)*. Hesaplama, baz enstrümanın mumları ile Yahoo Finance `TRY=X` (USD/TRY) kur mumlarının zaman damgasına göre eşleştirilip bölünmesiyle yapılacak; Watchlist `Last / Chg %` değerleri de aynı şekilde USD bazlı hesaplanacak ve sentetik mumlar `candles_cache` tablosunda kendi anahtarıyla önbelleklenecek.

---

## 4. Çizim Araçları (İlk Sürüm — Toplam 12 Araç)

1. **Fixed Range Volume Profile (FRVP):** TradingView benzeri yapı (satır sayısı ayarı, Value Area %70, POC / VAH / VAL çizgileri, Up/Down hacim renk ayrımı, **POC / VAH / VAL çizgilerini sağa uzatma (`Extend Right`)**, **Developing POC**; aktif zaman diliminin mumlarından hesaplanır).
2. **Anchored Volume Profile (AVP):** TradingView benzeri sabitlenmiş başlangıç noktalı hacim profili (**Extend POC / Value Area Right** ve **Developing POC** desteği dahil).
3. **Trend Çizgisi (Trend Line):** Sola/sağa sonsuz uzatma (`Extend Left / Extend Right`) destekli.
4. **Yatay Çizgi (Horizontal Line):** Fiyat ekseni etiketine ek olarak çizgi üzerinde kısa başlık/etiket (`Label`, örn. *"Weekly Resistance"*) desteği.
5. **Dikey Çizgi (Vertical Line)**
6. **Paralel Kanal (Parallel Channel):** Sola/sağa sonsuz uzatma (`Extend Left / Extend Right`), kanal **orta çizgisi (`Middle Line`)** ve her iki kenarın orta tutamacıyla çift yönlü yükseklik ayarı (4 tutamaç) destekli.
7. **Fibonacci Düzeltmesi (Fibonacci Retracement):** Standart TradingView seviyeleri (`0`, `0.236`, `0.382`, `0.5`, `0.618`, `0.786`, `1` ve uzantılar `1.272`, `1.618` vb.) kullanıcı tarafından tek tek açılıp kapatılabilecek ve değer/renk olarak özelleştirilebilecek.
8. **Kutu / Dikdörtgen (Rectangle):** Order block, destek/direnç bölgesi ve fiyat aralığı çizimleri için.
9. **Cetvel (Measure / Ruler):** Fiyat farkı, yüzdesel (%) değişim ve bar/süre ölçümü.
10. **Metin / Not (Text):** Grafik üzerinde kalıcı açıklama ve teknik not ekleme (`Enter`, `Save` butonu veya grafikte dışarı tıklamayla anında kayıt).
11. **Long Pozisyon (Long Position - R:R):** Alış yönlü Entry, Stop-Loss ve Target ile % değişim, Risk/Ödül oranı ve **Account Size / Risk %** girişiyle pozisyon boyutu (Qty) + tahmini kâr/zarar hesabı.
12. **Short Pozisyon (Short Position - R:R):** Satış yönlü Entry, Stop-Loss ve Target ile % değişim, Risk/Ödül oranı ve **Account Size / Risk %** girişiyle pozisyon boyutu (Qty) + tahmini kâr/zarar hesabı.

> *Kapsam Dışı (İlk Sürüm):* PNG ekran görüntüsü / snapshot alma, çizimlerde zaman dilimine göre görünürlük gizleme (visibility by timeframe), "Stay in Drawing Mode" butonu ve fiyat ekseninde mum kapanış geri sayımı (Countdown to Bar Close) ilk sürümde bulunmayacak.

### Çizim Deneyimi, Şablonlar & Etkileşim
- **Çizim Sonrası Akış:** Bir çizim tamamlandığında otomatik olarak seçim imlecine (cursor) dönülür *(TradingView varsayılanı)*.
- **Floating Favorites Toolbar:** Kullanıcı sık kullandığı çizim araçlarını yıldızlayabilecek ve grafik üzerinde istediği konuma sürüklenebilen Favori Araç Çubuğu kullanabilecek *(yıldızlı araçlar ve konum SQLite'ta saklanır)*.
- **Magnet (Mıknatıs):** Mum OHLC (açılış, yüksek, düşük, kapanış) noktalarına yapışma.
- **Varsayılan Ayar Kalıcılığı:** Bir çizimin stili/rengi/kalınlığı, Fibonacci seviyeleri veya FRVP/AVP ayarları değiştirildiğinde son ayar otomatik olarak SQLite'a kaydedilecek ve yeni çizimler bu ayarla açılacak.
- **Çizim Şablonları (Templates):** Kullanıcı çizim ayarlarını isimlendirerek şablon olarak kaydedebilecek, uygulayabilecek ve yönetebilecek (SQLite'ta saklanır).
- **Çift Tık & Sağ Tık Menüsü:** Çizime çift tıklayınca ayarlar modalı açılacak; sağ tıklayınca hızlı menü *(Settings, Apply/Save Template, Clone, Lock, Hide, Delete)* görüntülenecek.
- **Klavye Kısayolları & Klonlama:** **`Ctrl+Z`** (Geri Al), **`Ctrl+Y`** / **`Ctrl+Shift+Z`** (İleri Al), **`Ctrl+C` / `Ctrl+V`** (tüm 12 araç için Log-ölçek ve bar-uzayı duyarlı, açı ve yüksekliği koruyan kademeli klonlama), `Esc` (aktif çizimden çık) ve `Delete` (seçili çizimi sil).
- **Zaman Dilimi Senkronizasyonu:** Sembol bazlı çizimlerin tüm zaman dilimlerinde senkron görünmesi ve SQLite'tan otomatik yüklenmesi; hacim profillerinde (`FRVP`/`AVP`) başlangıç noktası açılan timeframe verisinden eskiyse (veya `FRVP` genişliği 1 bardan küçükse) otomatik gizlenmesi.
- **TRY / USD Çizim İzolasyonu:** Aynı enstrümanın TRY grafiği (`THYAO.IS`) ile USD grafiği (`THYAO.IS/USDTRY`) veritabanında tamamen ayrı sembol anahtarlarıyla saklanacak; bu iki grafikteki çizimler birbirine kesinlikle karışmayacak.

---

## 5. İndikatörler (İlk Sürüm)

- **Çoklu EMA Desteği:** Varsayılan hazır set **EMA 20 / 50 / 80 / 200** *(periyot, renk ve görünürlük kullanıcı tarafından düzenlenebilir)*.
- **RSI:** Ayrı alt panelde görüntüleme; standart 14 periyot + 70/30 bantları + **RSI-based MA (sarı hareketli ortalama çizgisi)** ve ayar penceresi (periyot, MA periyodu, renk/seviye ayarları).
- **Hacim (Volume):** Ana fiyat grafiğinin alt kısmında **yarı saydam overlay** histogram olarak görüntüleme *(TradingView varsayılanı, açıp kapatılabilir)*.

---

## 6. Arayüz Düzeni, Grafik Tipi, Tema, Watchlist & Session Restore

- **Arayüz Dili:** **İngilizce (English)** — TradingView terminolojisiyle birebir uyumlu (*Fixed Range Volume Profile, Anchored Volume Profile, Object Tree, Watchlist, Indicators, Templates, Log, Auto* vb.).
- **Tek Grafik Ekranı:** İlk sürümde çoklu ekran / split view bulunmayacak.
- **Grafik Tipleri:** **Candles (Mum)** *(varsayılan)* ve **Line (Çizgi)** grafiği geçişi.
- **Fiyat Ölçeği & Yükleme Göstergesi:** Sağ alt köşede **Logaritmik (Log)** ve **Otomatik (Auto)** ölçek geçişi *(Log ölçek tercihi sembol bazlı SQLite'ta kalıcı saklanır)*; sembol/timeframe değişimlerinde grafik üzerinde yumuşak (soft) yükleme göstergesi.
- **Tema:** Standart TradingView **Koyu (Dark)** *(varsayılan)* ve **Açık (Light)** tema renk paleti geçişi.
- **Üst Çubuk:** Sembol arama, zaman dilimi seçici, grafik tipi seçici (`Candles` / `Line`), TRY bazlı (BIST) enstrüman açıkken hızlı **`TRY` / `USD`** para birimi geçiş düğmesi, indikatör yönetimi, tema/yedekleme/ayarlar.
- **Sol Çubuk:** Çizim araçları, magnet modu, çizim kilitleme, tümünü gizle/sil. Çizim araçları için genel amaçlı ikon kütüphanesi yerine **TradingView tarzı özel SVG ikonlar** (`Custom SVG Drawing Icons`) kullanılacak; her ikon kendi aracının geometrisini birebir yansıtacak (iki noktalı diyagonal Trend Line, ortası noktalı H-Line/V-Line, paralel çizgili Parallel Channel, katmanlı Fibonacci, hacim histogramlı + POC çizgili FRVP, çapa+histogramlı AVP, yeşil/kırmızı kutulu Long/Short Position, köşe noktalı Rectangle, cetvel, `T` metin vb.).
- **Sağ Panel:**
  - **Watchlist (İzleme Listesi):** Piyasa bazlı kategoriler/gruplar *(örn. BIST, Kripto, ABD, Emtia)*; ilk açılışta **`XU100` (`XU100.IS`)** dahil temel piyasa sembolleri hazır gelecek; aynı BIST hissesinin hem TRY (`THYAO`) hem de USD bazlı (`THYAO/USDTRY`) versiyonu ayrı iki satır olarak izleme listesine eklenebilecek; her satırda canlı/periyodik **son fiyat ve günlük % değişim (`Last / Chg %`)** gösterilecek; semboller **sürükle-bırak (`drag & drop`)** ile sıralanabilecek ve gruplar arası taşınabilecek.
  - **Nesne Ağacı (Object Tree):** Grafikteki tüm çizimlerin listelendiği katman paneli; tek tıkla seçme, gizleme, kilitleme veya silme.
- **Session Restore:** Uygulama kapatılıp açıldığında son sembol, zaman dilimi, grafik tipi, tema, Log/Auto ölçek durumu, pencere boyutu/konumu ve açık paneller otomatik olarak kaldığı yerden açılacak.

---

## 7. SQLite Veritabanı Şeması (Taslak — `data/tradingdd.db`)

| Tablo | Alanlar | Amaç |
| :--- | :--- | :--- |
| `drawings` | `id`, `symbol`, `tool_type`, `points_json`, `style_json`, `locked`, `visible`, `z_index`, `created_at`, `updated_at` | Sembol bazlı tüm çizimler ve geometrileri |
| `drawing_defaults` | `tool_type`, `style_json`, `updated_at` | Araç bazlı son kullanılan varsayılan stiller |
| `drawing_templates` | `id`, `tool_type`, `name`, `style_json`, `created_at` | Kullanıcı tarafından kaydedilen isimlendirilmiş şablonlar |
| `watchlist_groups` | `id`, `name`, `sort_order` | İzleme listesi piyasa kategorileri |
| `watchlist_items` | `id`, `group_id`, `symbol`, `display_name`, `market_type`, `sort_order` | Grup içindeki semboller ve sıralamaları |
| `indicator_settings` | `id`, `indicator_type`, `config_json`, `visible` | EMA, RSI (+MA) ve Volume yapılandırmaları |
| `candles_cache` | `symbol`, `timeframe`, `time`, `open`, `high`, `low`, `close`, `volume` *(PK: `(symbol, timeframe, time)`)* | Offline çalışma ve hızlı açılış için OHLCV önbelleği |
| `app_state` | `key`, `value_json` | Session restore, tema, Log/Auto, pencere durumu, favori araç çubuğu ve konumu |

---

## 8. Planlanan Klasör Yapısı (Özet)

- `electron/` — Main process, preload bridge, SQLite veritabanı katmanı, piyasa veri adaptörleri (Binance REST/WS + Yahoo Finance & `2h`/`4h` resample), IPC handler'lar
- `src/` — React + TypeScript arayüzü:
  - `TopBar`, `LeftToolbar`, `FloatingFavoritesBar`
  - `ChartCanvas` + Lightweight Charts eklentileri / özel Canvas primitives (12 çizim aracı, FRVP/AVP motoru, magnet, undo/redo)
  - İndikatör panelleri (EMA 20/50/80/200, RSI + RSI-based MA, Volume overlay)
  - `RightSidebar` (Watchlist + Object Tree)
  - Modallar (`Settings`, `Templates`, `Symbol Search`, `Backup/Restore`)
- `data/` — Yerel SQLite veritabanı (`tradingdd.db`)
- `TradingDD.bat` — Derleme beklemeden hazır `dist/` çıktısını doğrudan başlatan Windows kısayolu
