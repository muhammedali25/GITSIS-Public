# GİTSİS 4.1.6

Gereksinimleri, test senaryolarını ve dokümanlar arasındaki izlenebilirliği aynı projede yönetin. Doküman haritasında ilişkileri tanımlayın, madde düzeyinde bağ kurun, yorumları çözün ve onaylanan kopyaları versiyonlar halinde karşılaştırın.

Bu depo bağımsız bir **yeni kurulum** için hazırlanmış kaynak kopyasıdır. Önceki veritabanına bağlamayın. Kurulum tanımları ve başlangıç verileri ayrıdır. Proje verisi, demo hesapları ve demo senaryosu yoktur. QDMS, CMS ve Nextcloud bağlantıları etkin değildir.

## Linux Üzerinde Kurulum

Docker Engine ve Docker Compose v2 kullanın. İlk derleme paket kaynaklarına ve imaj kayıt hizmetlerine erişim gerektirir. Kurulumu bu deponun kökünden yapın.

1. .env.example dosyasını .env adıyla kopyalayın. PostgreSQL ve ilk yönetici için güçlü ve birbirinden bağımsız parolalar belirleyin. İki oturum anahtarının her birini ayrı, rastgele ve en az 32 karakterlik değerlerle doldurun. .env dosyasını sürüm kontrolüne eklemeyin.
2. docker compose build komutunu çalıştırın. Ardından docker compose up -d ile hizmetleri başlatın. İlk açılışta migrate hizmeti veritabanı şemasını kurar ve yalnızca boş kullanıcı tablosunda ilk yönetici hesabını oluşturur.
3. docker compose ps -a ile hizmetlere bakın. Sorun olursa docker compose logs migrate backend çıktısını yerel olarak inceleyin ve sır içeren günlükleri paylaşmayın.
4. http://127.0.0.1:8080 adresinde admin hesabıyla ilk oturumu açın ve parolayı değiştirin. Dış erişim için kendi TLS sonlandırmanızı, güvenilen vekilleri ve uygulama adresini yapılandırın.

Veri depolarını ve veritabanını birlikte yedekleyin. Yedeklerinizi bağımsız bir ortamda geri yüklemeyi doğrulayın. Bu kaynak kopyası çevrimdışı kurulum imajı içermez.

## Bu Kopyanın Kapsamı

Bu sürümde doküman amacı seçimi, izlenebilirlik, arayüz yönetimi, gözden geçirme, sürüm karşılaştırması, doküman uyumluluğu, tablo aktarımı ve diyagram araçları yer alır. İlk açılışta Modern görünüm kullanılır. Hesabınızın görünüm ayarlarından Klasik, Eksen veya Modern paletini seçebilirsiniz. Açık, koyu ve sistem teması seçenekleri paletten bağımsızdır. Modern görünümde sekiz arka plan ve ayarlanabilir cam efektleri bulunur.

Kişilere yönetim konsolundan bir veya daha çok rol verilir. Hazır roller genel örneklerdir. Adlarını ve yetkilerini kendi kuruluşunuza göre düzenleyin. Yönetici rolündeki hesaplar dışında madde kimliği değiştirebilecek hesapları backend klasöründe `node scripts/text-id-editors.mjs add <kullanıcı adı>` komutuyla belirleyin.

Türkçe ve İngilizce Word çıktıları için bağımsız, logosuz sayfa düzenleri kullanılır. Bunlar kurum onaylı yayın formları değildir.

Aynı bağımsız kurulumu güncellerken önce mevcut sürümü, veri dosyalarını, veritabanını ve özel ayarlarınızı birlikte yedekleyin. Güncellemeyi yalıtılmış bir kopyada deneyin. Veritabanı şeması değiştiğinde geri dönmek için eski uygulamayla birlikte aynı tarihteki yedeği geri yükleyin.

## İsteğe Bağlı Ofis Editörü

Temel kurulumda gömülü ofis hizmeti kapalıdır. Etkinleştirmek için kendi HTTPS adresinizi ve /euro-office yolunu EURO_OFFICE_PUBLIC_URL değişkenine yazın. EURO_OFFICE_SECRET için en az 32 baytlık bağımsız, rastgele bir anahtar kullanın. Ayrı editör imajı için kayıt hizmetine erişim gerekir.

    docker compose -f compose.yaml -f compose.override.yaml -f compose.euro-office.yaml up -d --build

Kapatmadan önce açık düzenlemelerin kaydedildiğini doğrulayın. Aynı dosya listesiyle hizmetleri durdurun ve temel kurulumu yeniden başlatın. Veri birimlerini silmeyin.

## Üçüncü Taraf Bileşenleri

Türkçe sözcük verisinin kaynak bilgisi ve Apache 2.0 lisansı backend/src/qualityTurkishLexicon.js içinde korunmuştur. Diğer bağımlılıkların sürümleri kilit dosyasında listelenir. Bu depo için ayrıca bir açık kaynak lisansı seçilmemiştir.

