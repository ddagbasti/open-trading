# TradingDD — Geliştirme Planı (Development Plan)

> **Durum:** Faz 1–8 Tamamlandı — Doğrulama & Final Build Hazır  
> **Mimari Referans:** [ANALYSIS.md](./ANALYSIS.md)

---

## Teknik Kararlar Özeti (Uygulama Standartları)

- **Masaüstü & Hızlı Açılış:** Electron + Vite + React + TypeScript. Kurulum/güncelleme sırasında tek seferlik `dist/` derlemesi alınır; normal kullanımda `npm start` veya `TradingDD.bat` doğrudan hazır çıktıyı **1–2 saniyede** başlatır. Geliştirme için `npm run dev` bulunur.
- **Yerel SQLite (`data/tradingdd.db`):** Windows ortamında C++ derleme / `node-gyp` bağımlılık sorunu yaşamamak için standart SQLite3 ikili dosyası üreten `sql.js` (WASM) + atomik diske yazma ve uygulama kapanışında kesin flush uygulanır. Export/Import ile doğrudan `.db` dosyası dışa/içe aktarılır.
- **Grafik & Çizim Motoru:** `lightweight-charts` v5 (tek senkron zaman ekseninde ana grafik + Volume overlay + RSI alt paneli) + özel `ISeriesPrimitive` Canvas çizim motoru.
- **Zaman Dilimi Senkronizasyonu:** Tüm çizim kontrol noktaları `{ time (unix sec), price }` biçiminde tutulur; farklı zaman dilimlerine geçildiğinde en yakın/enterpole zaman-koordinat eşlemesiyle otomatik konumlanır.
- **Test Disiplini:** Saf hesaplama ve geometri modülleri (FRVP/AVP, EMA/RSI, `2h`/`4h` resample, hit-testing) için **Vitest** birim testleri yazılır.

---

## Faz 1 — Proje İskeleti, Electron Kabuğu & Hızlı Başlatma

- [x] **T1.1 — Paket Yapılandırması & Araç Zinciri:** `package.json`, `tsconfig.json`, Vite + React + TypeScript, Electron, `lightweight-charts`, `sql.js` ve Vitest kurulumu; `dev`, `build`, `start`, `test`, `typecheck` script'lerinin tanımlanması.
- [x] **T1.2 — Electron Main & Güvenli Preload Köprüsü:** `electron/main.ts` pencere yönetimi (`BrowserWindow`, özel menü/başlık barı uyumu) ve `contextIsolation: true` ile tipli `window.tradingAPI` köprüsü (`electron/preload.ts`).
- [x] **T1.3 — Hızlı Başlatma Hattı (`dist/` + `TradingDD.bat`):** `dist/renderer` ve `dist/electron` üretim derleme hattı; her açılışta derleme beklemeden 1–2 saniyede açılan `TradingDD.bat` başlatıcısı.
- [x] **T1.4 — TradingView Tema & Ana Arayüz İskeleti:** Dark (varsayılan) ve Light tema CSS değişkenleri, İngilizce UI terminolojisiyle 4 bölgeli temel layout (`TopBar`, `LeftToolbar`, `ChartArea`, `RightSidebar`).
- [x] **T1.5 — TradingView Tarzı Özel SVG Çizim Araç İkonları:** Sol araç çubuğundaki (ve ileride Floating Favorites Toolbar'daki) alakasız genel ikonlar kaldırılıp `src/components/icons/DrawingToolIcons.tsx` altında her araca özel, TradingView görünümüne birebir yakın 18x18/20x20 özel SVG ikon seti yazılması (Crosshair, Trend Line, Horizontal/Vertical Line, Parallel Channel, Fibonacci, FRVP, AVP, Rectangle, Long/Short Position, Measure, Text).

---

## Faz 2 — SQLite Veritabanı Katmanı, IPC API & Yedekleme

- [x] **T2.1 — SQLite Veritabanı Yöneticisi:** `data/tradingdd.db` dosyasını yükleyen/oluşturan, şema migrasyonlarını yürüten, yazma işlemlerini debounce + atomik temp-rename ile diske yazan ve kapanışta (`before-quit`) kesin flush eden veritabanı servisi.
- [x] **T2.2 — Tablolar & Başlangıç Verileri (Seed):**
  - Tablolar: `drawings`, `drawing_defaults`, `drawing_templates`, `watchlist_groups`, `watchlist_items`, `indicator_settings`, `candles_cache`, `app_state`.
  - Seed verileri: **BIST** (`XU100.IS`, `THYAO.IS`, `AKBNK.IS`), **Crypto** (`BTCUSDT`, `ETHUSDT`, `SOLUSDT`), **US** (`AAPL`, `NVDA`, `SPY`), **Commodities** (`GC=F`, `XAUUSD=X`); varsayılan **EMA 20/50/80/200**, **RSI (14 + MA)** ve **Volume**.
- [x] **T2.3 — Tipli Electron IPC Handler'ları:** `drawings`, `drawingDefaults`, `templates`, `watchlist`, `indicators`, `candlesCache`, `appState` için tam CRUD IPC kanalları.
- [x] **T2.4 — Tek Tıkla Export / Import Yedekleme:** Üst menüden `.db` yedeği dışa aktarma, mevcut yedeği seçip doğrulayarak geri yükleme (`Import`) ve arayüzü otomatik tazeleme.

---

## Faz 3 — Piyasa Veri Servisleri (Binance + Yahoo), Resample & Offline Cache

- [x] **T3.1 — Ortak Veri Modelleri & Yönlendirici:** `Candle`, `SymbolInfo`, `Quote`, `Timeframe` (`15m`, `1h`, `2h`, `4h`, `1D`, `1W`, `1M`) tipleri ve sembolü Binance / Yahoo sağlayıcısına yönlendiren router.
- [x] **T3.2 — Binance Adaptörü:** Public REST geçmiş mum çekme, WebSocket canlı mum akışı, `exchangeInfo` üzerinden sembol arama ve Watchlist için anlık `Last / Chg %` ticker akışı.
- [x] **T3.3 — Yahoo Finance Adaptörü:** BIST (`*.IS`), ABD hisseleri ve Altın/Emtia (`GC=F`, `XAUUSD=X`) geçmiş mum çekme, sembol arama ve Watchlist için periyodik `Last / Chg %` güncellemesi.
- [x] **T3.4 — `2h` ve `4h` Mum Birleştirme (Resample):** Yahoo Finance `1h` mumlarından lokal/deterministik olarak `2h` ve `4h` mum üreten `resampleCandles.ts` modülü ve Vitest birim testleri.
- [x] **T3.5 — Cache-First & Offline Akış:** Sembol açıldığında önce `candles_cache` tablosundan anında grafik çizimi, arka planda güncel mumların çekilip önbelleğe yazılması; internet kesildiğinde offline durum göstergesiyle önbellekten kesintisiz çalışma.
- [x] **T3.6 — TRY Enstrümanlarda Dolar Bazlı (`USDTRY`) Grafik & İzole Çizim Desteği:** Sentetik `<SYMBOL>/USDTRY` sembol desteği (örn. `THYAO.IS/USDTRY`, `XU100.IS/USDTRY`); Yahoo `TRY=X` kur mumlarıyla zaman-hizalı OHLCV bölme motoru (`usdConversion.ts` + Vitest testleri), USD bazlı `Last / Chg %` quote hesabı, `TopBar` üzerinde BIST enstrümanları için hızlı `TRY / USD` geçişi, `SymbolSearchModal` ve `Watchlist`'e aynı hissenin hem TRY (`THYAO`) hem USD (`THYAO/USDTRY`) olarak ayrı ayrı eklenebilmesi ve SQLite `drawings` / `candles_cache` tablolarında ayrı `symbol` anahtarlarıyla çizimlerin birbirine karışmaması.

---

## Faz 4 — Ana Grafik, Ölçekler (Log/Auto), Grafik Tipi & İndikatörler

- [x] **T4.1 — Grafik Motoru & Tip Geçişi:** `lightweight-charts` v5 entegrasyonu, `Candles` / `Line` grafik tipi geçişi, Dark & Light tema renk senkronizasyonu ve pencere boyutlandırmaya tam uyum.
- [x] **T4.2 — Logaritmik & Otomatik Ölçek Kontrolleri:** Sağ alt köşede TradingView tarzı **Log** (Logaritmik) ve **Auto** (Otomatik) fiyat ölçeği geçiş butonları ve durum kalıcılığı.
- [x] **T4.3 — İndikatör Hesaplama Motoru:** `indicators.ts` içinde çoklu EMA ve RSI + RSI-based MA (SMA/EMA) hesaplamaları ve Vitest birim testleri.
- [x] **T4.4 — Grafik İndikatör Panelleri:**
  - Ana grafikte çoklu EMA çizgileri (varsayılan hazır set: **EMA 20 / 50 / 80 / 200**).
  - Ana grafik altında yarı saydam **Volume** overlay histogramı.
  - Ayrı alt panelde **RSI** (14 periyot, 70/30 referans bantları ve sarı **RSI-based MA** çizgisi).
- [x] **T4.5 — `Indicators` Yönetim Modalı:** Üst çubuktan açılan modal ile EMA ekleme/silme/periyot/renk/görünürlük düzenleme, RSI periyot/MA/bant ayarları ve Volume aç/kapa kontrolü (SQLite'a kalıcı kayıt).

---

## Faz 5 — Çizim Motoru Çekirdeği, Magnet, Undo/Redo & Standart 10 Araç

- [x] **T5.1 — Çizim Veri Modeli, Enterpolasyon & Hit-Testing:** Zaman-piksel dönüşüm/enterpolasyon yardımcıları (zaman dilimleri arası senkronizasyon), `ISeriesPrimitive` Canvas render altyapısı ve çizgi/kutu/nokta mesafe hit-test fonksiyonları + Vitest testleri.
- [x] **T5.2 — Etkileşim Denetleyicisi & Magnet:** Tıkla-çiz akışı, çizim tamamlanınca otomatik seçim imlecine (cursor) dönüş, kontrol tutamaçlarını (handles) sürükleme, tüm şekli taşıma ve mum OHLC noktalarına yapışan **Magnet** modu.
- [x] **T5.3 — Undo / Redo & Otomatik SQLite Kaydı:** **`Ctrl+Z`** (Geri Al), `Ctrl+Y` (İleri Al), `Esc` (aktif çizimi iptal et / seçimden çık), `Delete` (seçili çizimi sil) ve her çizim değişikliğinde SQLite'a otomatik kayıt.
- [x] **T5.4 — Çizgi & Kanal Araçları:**
  - **Trend Line:** `Extend Left / Extend Right` desteği.
  - **Horizontal Line:** Fiyat ekseni etiketi + çizgi üzerinde özel başlık (`Label`, örn. *"Weekly Resistance"*).
  - **Vertical Line:** Zaman ekseni işaretli dikey çizgi.
  - **Parallel Channel:** Sürüklenebilir paralel kenarlar, `Extend Left / Extend Right` ve **Middle Line**.
- [x] **T5.5 — Bölge, Ölçüm & Metin Araçları:**
  - **Fibonacci Retracement:** Standart seviyeler (`0`–`1` ve uzantılar), her seviyenin tek tek açılıp kapatılması, değer ve renk düzenleme.
  - **Rectangle:** Dolgu/kenarlık renk & opaklık ayarlı bölge kutusu.
  - **Measure / Ruler:** Başlangıç-bitiş arası fiyat farkı, % değişim, bar sayısı ve süre etiketi.
  - **Text / Note:** Grafik üzerinde kalıcı teknik not etiketi.
- [x] **T5.6 — Pozisyon Araçları (`Long Position` & `Short Position` — R:R):** Sürüklenebilir Entry / Stop-Loss / Target seviyeleri; % değişim, R:R oranı ve **Account Size + Risk %** girişiyle otomatik pozisyon boyutu (`Qty`) ve tahmini kâr/zarar gösterimi.

---

## Faz 6 — FRVP & AVP Hacim Profili Motoru ve Renderer

- [x] **T6.1 — Volume Profile Hesaplama Motoru (`volumeProfile.ts`):** Seçilen mum aralığında satır sayısına (`rowSize`) göre Up/Down hacim dağılımı, **POC**, **Value Area %70 (`VAH` / `VAL`)** ve kümülatif **Developing POC** serisi hesaplaması + Vitest birim testleri.
- [x] **T6.2 — Fixed Range Volume Profile (`FRVP`):** İki zaman noktası arası aralık seçimi; Up/Down yatay hacim histogramı, VA içi/dışı kontrastı, POC/VAH/VAL çizgileri, **Extend POC / Value Area Right**, **Developing POC** çizgisi ve sürüklenebilir sol/sağ sınır tutamaçları.
- [x] **T6.3 — Anchored Volume Profile (`AVP`):** Başlangıç mumu seçimiyle son muma kadar dinamik uzayan hacim profili; canlı mum güncellendikçe otomatik yeniden hesaplama; FRVP ile aynı özelleştirme seçenekleri.

---

## Faz 7 — Ayarlar, Şablonlar, Sağ Tık Menüsü, Floating Bar, Watchlist & Object Tree

- [x] **T7.1 — Çift Tıkla Açılan Settings Modalı & Varsayılan Kalıcılık:** Seçili çizim tipine göre dinamik ayar modalı (renk/kalınlık/stil, Fibo seviyeleri, FRVP/AVP satır/VA/extend/developing POC, Long/Short Account Size & Risk %, Horizontal Line label); her değişiklikte aracın son ayarının `drawing_defaults` tablosuna otomatik kaydedilmesi.
- [x] **T7.2 — Çizim Şablonları (`Templates`):** Ayar modalı ve sağ tık menüsünden şablonu isimlendirerek kaydetme, mevcut şablonu uygulama ve şablon silme.
- [x] **T7.3 — Sağ Tık Hızlı Menüsü:** Grafikte seçili/tıklanan çizim üzerinde `Settings`, `Apply / Save Template`, `Clone`, `Lock / Unlock`, `Hide / Show`, `Delete` aksiyonları.
- [x] **T7.4 — Floating Favorites Toolbar:** Sol çubuktaki her aracın yanında yıldız ikonu; yıldızlı araçların grafik üzerinde istenilen konuma sürüklenebilen küçük araç çubuğunda gösterilmesi (araç listesi ve X/Y konumu SQLite'ta kalıcı).
- [x] **T7.5 — Sağ Panel: `Watchlist`:**
  - Piyasa kategorileri/grupları ekleme, yeniden adlandırma, silme.
  - Üst/sağ `Symbol Search` modalıyla Binance & Yahoo sembolü ekleme.
  - Her satırda canlı/periyodik `Last` ve `Chg %` gösterimi.
  - Sembolleri **sürükle-bırak (`drag & drop`)** ile sıralama ve gruplar arası taşıma.
- [x] **T7.6 — Sağ Panel: `Object Tree`:** Aktif semboldeki tüm çizimlerin listesi; tek tıkla grafikte seçme, kilitleme, gizleme, silme ve sol çubukta tümünü gizle / kilitle / temizle kontrolleri.

---

## Faz 8 — Session Restore, Testler, Doğrulama & Final Build

- [x] **T8.1 — Session Restore:** Pencere boyutu/konumu, son açık sembol, zaman dilimi, grafik tipi (`Candles`/`Line`), tema (`Dark`/`Light`), `Log`/`Auto` ölçek durumu ve sağ panel açık/aktif sekme durumunun SQLite'ta saklanıp açılışta geri yüklenmesi.
- [x] **T8.2 — Otomatik Test & Tip Kontrolü:** Tüm Vitest birim testlerinin (`npm test`) ve `tsc --noEmit` tip kontrolünün sıfır hatayla geçmesi.
- [x] **T8.3 — Uçtan Uca Doğrulama Kontrol Listesi:**
  - Binance canlı mum akışı + Yahoo Finance BIST (`XU100.IS`) ve `2h`/`4h` resample doğrulanması.
  - 12 çizim aracının tamamında çizim, `Ctrl+Z`, şablon uygulama, ayar kalıcılığı ve uygulama yeniden başlatıldığında SQLite'tan geri yüklenme.
  - İnternet bağlantısı kesildiğinde cache üzerinden grafik & çizim açma.
  - `.db` Export / Import yedekleme akışının doğrulanması.
- [x] **T8.4 — Final Build & Başlatıcı Testi:** `npm run build` sonrası `TradingDD.bat` / `npm start` ile uygulamanın derleme beklemeden 1–2 saniyede açıldığının doğrulanması.

---

## Doğrulama & Teslim Kriterleri (Definition of Done)

1. `npm run typecheck` ve `npm test` komutları hatasız tamamlanır.
2. `npm run build` temiz bir `dist/` çıktısı üretir.
3. `TradingDD.bat` veya `npm start` çalıştırıldığında yeniden derleme beklemeden masaüstü penceresi açılır.
4. Kapatıp açmada sembol çizimleri (FRVP/AVP dahil), şablonlar, indikatörler, Watchlist grupları ve oturum durumu `data/tradingdd.db` üzerinden kayıpsız geri yüklenir.
