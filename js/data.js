'use strict';

/*************************************************************************
 * 1. PARTİ TANIMLARI, ŞABLONLAR VE SABİTLER
 *************************************************************************/
const PARTIES = [
  // Varsayılan aktif (2023 bazlı) partiler
  { id: 'akp', name: 'Adalet ve Kalkınma Partisi', short: 'AKP', color: '#F59E0B', base: 35.62, defaultActive: true, isPlaceholder: false },
  { id: 'chp', name: 'YEP', short: 'YEP', color: '#E11D48', base: 25.35, defaultActive: true, isPlaceholder: false },
  { id: 'mhp', name: 'Milliyetçi Hareket Partisi', short: 'MHP', color: '#B91C1C', base: 10.07, defaultActive: true, isPlaceholder: false },
  { id: 'iyi', name: 'İYİ Parti', short: 'İYİ', color: '#0284C7', base: 9.69, defaultActive: true, isPlaceholder: false },
  { id: 'dem', name: 'DEM Parti (Yeşil Sol)', short: 'DEM', color: '#7E22CE', base: 8.82, defaultActive: true, isPlaceholder: false },
  { id: 'yrp', name: 'Yeniden Refah Partisi', short: 'YRP', color: '#059669', base: 2.80, defaultActive: true, isPlaceholder: false },
  { id: 'zp',  name: 'Zafer Partisi', short: 'ZP', color: '#334155', base: 2.23, defaultActive: true, isPlaceholder: false },
  { id: 'tip', name: 'Türkiye İşçi Partisi', short: 'TİP', color: '#DC2626', base: 1.76, defaultActive: true, isPlaceholder: false },
  { id: 'bbp', name: 'Büyük Birlik Partisi', short: 'BBP', color: '#991B1B', base: 0.97, defaultActive: true, isPlaceholder: false },

  // Eklenebilir partiler (2023 sonucu varsa gerçek baz, yoksa her il/ilçede 0,01; başlangıçta pasif / Diğer içinde)
  { id: 'chp_yeni', name: 'Cumhuriyet Halk Partisi', short: 'CHP', color: '#C8102E', base: 0.10, defaultActive: false, isPlaceholder: true },
  { id: 'hudap', name: 'HÜDA PAR', short: 'HÜDAP', color: '#15803D', base: 0.10, defaultActive: false, isPlaceholder: true },
  { id: 'dsp', name: 'Demokratik Sol Parti', short: 'DSP', color: '#0369A1', base: 0.10, defaultActive: false, isPlaceholder: true },
  { id: 'emep', name: 'Emek Partisi', short: 'EMEP', color: '#9F1239', base: 0.10, defaultActive: false, isPlaceholder: true },
  { id: 'sp', name: 'Saadet Partisi', short: 'SP', color: '#16A34A', base: 0.10, defaultActive: false, isPlaceholder: true },
  { id: 'btp', name: 'Bağımsız Türkiye Partisi', short: 'BTP', color: '#0EA5E9', base: 0.10, defaultActive: false, isPlaceholder: true },
  { id: 'sol', name: 'SOL Parti', short: 'SOL', color: '#EF4444', base: 0.10, defaultActive: false, isPlaceholder: true },
  { id: 'hkp', name: 'Halkın Kurtuluş Partisi', short: 'HKP', color: '#7F1D1D', base: 0.10, defaultActive: false, isPlaceholder: true },
  { id: 'tkp', name: 'Türkiye Komünist Partisi', short: 'TKP', color: '#BE123C', base: 0.10, defaultActive: false, isPlaceholder: true },
  { id: 'genc', name: 'Genç Parti', short: 'GENÇ', color: '#EA580C', base: 0.10, defaultActive: false, isPlaceholder: true },
  { id: 'mp', name: 'Memleket Partisi', short: 'MP', color: '#2563EB', base: 0.10, defaultActive: false, isPlaceholder: true },
  { id: 'ap', name: 'Adalet Partisi', short: 'AP', color: '#1D4ED8', base: 0.10, defaultActive: false, isPlaceholder: true },
  { id: 'deva', name: 'DEVA Partisi', short: 'DEVA', color: '#0891B2', base: 0.10, defaultActive: false, isPlaceholder: true },
  { id: 'gp', name: 'Gelecek Partisi', short: 'GP', color: '#10B981', base: 0.10, defaultActive: false, isPlaceholder: true },
  { id: 'dp', name: 'Demokrat Parti', short: 'DP', color: '#D97706', base: 0.10, defaultActive: false, isPlaceholder: true },
  { id: 'ldp', name: 'Liberal Demokrat Parti', short: 'LDP', color: '#06B6D4', base: 0.10, defaultActive: false, isPlaceholder: true },
  { id: 'hakpar', name: 'Hak ve Özgürlükler Partisi', short: 'HAKPAR', color: '#65A30D', base: 0.10, defaultActive: false, isPlaceholder: true },
  { id: 'anap', name: 'Anavatan Partisi', short: 'ANAP', color: '#CA8A04', base: 0.10, defaultActive: false, isPlaceholder: true },
  { id: 'dyp', name: 'Doğru Yol Partisi', short: 'DYP', color: '#92400E', base: 0.10, defaultActive: false, isPlaceholder: true },
  { id: 'ab', name: 'Adalet Birlik Partisi', short: 'AB', color: '#0D9488', base: 0.10, defaultActive: false, isPlaceholder: true },
  { id: 'millet', name: 'Millet Partisi', short: 'MİLLET', color: '#1E3A8A', base: 0.10, defaultActive: false, isPlaceholder: true },
  { id: 'my', name: 'Milli Yol Partisi', short: 'MY', color: '#B45309', base: 0.10, defaultActive: false, isPlaceholder: true },
  { id: 'vp', name: 'Vatan Partisi', short: 'VP', color: '#881337', base: 0.10, defaultActive: false, isPlaceholder: true },
  { id: 'tdp', name: 'Türkiye Değişim Partisi', short: 'TDP', color: '#3B82F6', base: 0.10, defaultActive: false, isPlaceholder: true },
  { id: 'b', name: 'B', short: 'B', color: '#6D28D9', base: 0.10, defaultActive: false, isPlaceholder: true },
  { id: 'a', name: 'A', short: 'A', color: '#4338CA', base: 0.10, defaultActive: false, isPlaceholder: true },
  { id: 'hdp', name: 'Halkların Demokratik Partisi', short: 'HDP', color: '#9333EA', base: 0.10, defaultActive: false, isPlaceholder: true },
  { id: 'kedi', name: 'KEDİ', short: 'KEDİ', color: '#F97316', base: 0.10, defaultActive: false, isPlaceholder: true },

  // Diğer / Bağımsızlar (her zaman aktif; pasif partiler bu havuzda sayılır)
  { id: 'diger', name: 'Diğer / Bağımsızlar', short: 'Diğer', color: '#94A3B8', base: 2.69, defaultActive: true, isPlaceholder: false, isDiger: true },
];

const PARTY_MAP = Object.fromEntries(PARTIES.map((p) => [p.id, p]));
const CORE_PARTIES = PARTIES.filter((p) => !p.isPlaceholder && p.id !== 'diger');
const PLACEHOLDER_PARTIES = PARTIES.filter((p) => p.isPlaceholder);
// Katılım ayarı ayrı yapılan partiler (diğer tüm partiler 'diger' katılım ayarını kullanır)
const TURNOUT_PARTY_IDS = ['akp', 'chp', 'mhp', 'iyi', 'dem', 'yrp', 'zp', 'tip', 'bbp'];
const DEFAULT_ACTIVE_PARTY_IDS = PARTIES.filter((p) => p.defaultActive).map((p) => p.id);

const SEAT_DOT_RADII = { sm: 2.8, md: 3.55, lg: 4.4 };

// İttifak renk paleti ve hazır 2023 ittifak şablonu
const ALLIANCE_COLORS = ['#D97706', '#E11D48', '#7E22CE', '#0284C7', '#059669', '#4F46E5', '#BE185D', '#334155'];

const ALLIANCE_PRESET_2023 = [
  { id: 'all_cumhur', name: 'Cumhur İttifakı', color: '#D97706', members: ['akp', 'mhp', 'yrp', 'bbp'] },
  { id: 'all_millet', name: 'Millet İttifakı', color: '#E11D48', members: ['chp', 'iyi'] },
  { id: 'all_emek', name: 'Emek ve Özgürlük', color: '#7E22CE', members: ['dem', 'tip'] },
];

// Oy Dağıtım Grupları (Bloklar) renk paleti ve hazır şablon
const VOTE_GROUP_COLORS = ['#0D9488', '#0284C7', '#7C3AED', '#059669', '#DB2777', '#EA580C', '#4F46E5', '#475569'];

const VOTE_GROUP_PRESET_BLOCKS = [
  { id: 'vg_muhafazakar', name: 'Muhafazakar Blok', color: '#0D9488', members: ['akp', 'yrp', 'bbp'] },
  { id: 'vg_milliyetci', name: 'Milliyetçi Blok', color: '#0284C7', members: ['mhp', 'iyi', 'zp'] },
  { id: 'vg_sol', name: 'Sol / Sosyal Demokrat', color: '#DB2777', members: ['chp', 'tip'] },
];


// Yoğun ve küçük komşu illerde daire kümelerinin üst üste binmesini azaltan hafif merkez kaydırmaları
const DOT_CENTROID_OFFSETS = {
  34: [0, -8],   // İstanbul
  41: [10, 3],   // Kocaeli
  77: [-8, 8],   // Yalova
  54: [8, 0],    // Sakarya
  81: [7, -5],   // Düzce
  79: [0, 8],    // Kilis
  80: [6, 3],    // Osmaniye
  69: [0, 4],    // Bayburt
  74: [-4, -4],  // Bartın
};

/*************************************************************************
 * 2. 81 İLİN VERİ SETİ
 * Format: [id, name, region, mv, gecerliOy, lat, lon]
 * - mv: YSK 27/2/2026 tarihli ve 2026/109 sayılı karar (31/12/2025 ADNKS, Resmî Gazete
 *   3/3/2026, sayı 33185), toplam 600 MV.
 * - gecerliOy ve PROVINCE_BASE_2023: 14 Mayıs 2023 milletvekili seçimi yurt içi sonuçları
 *   (YSK açık veri ilçe agregesinin il toplamı; Türkiye Seçim Tarihi Atlası, CC BY-SA 4.0).
 *   Yalnız ittifak oyları üyelere oransal dağıtıldı. 2023'te kendi adıyla giren tüm partiler
 *   gerçek oyunu taşır; o ilde sonucu olmayan partiler 0,01. TKH, YP, GBP, bağımsızlar: diger.
 *   Millet İttifakı ortak liste illerinde CHP/İYİ oyları, ilçe bazında 2018 oranlarıyla ayrıştırıldı
 *   (ayrıntı: turkey-districts-data.js başlığı); il değerleri ilçe toplamıdır.
 *************************************************************************/
const RAW_PROVINCES = [
  [1, 'Adana', 'Akdeniz', 15, 1378331, 37.00, 35.32],
  [2, 'Adıyaman', 'Güneydoğu Anadolu', 5, 314939, 37.76, 38.28],
  [3, 'Afyonkarahisar', 'Ege', 6, 471248, 38.76, 30.54],
  [4, 'Ağrı', 'Doğu Anadolu', 4, 212257, 39.72, 43.05],
  [5, 'Amasya', 'Karadeniz', 3, 230956, 40.65, 35.83],
  [6, 'Ankara', 'İç Anadolu', 37, 3841560, 39.93, 32.86],
  [7, 'Antalya', 'Akdeniz', 18, 1661284, 36.88, 30.70],
  [8, 'Artvin', 'Karadeniz', 2, 114073, 41.18, 41.82],
  [9, 'Aydın', 'Ege', 8, 768239, 37.84, 27.84],
  [10, 'Balıkesir', 'Marmara', 9, 881676, 39.65, 27.89],
  [11, 'Bilecik', 'Marmara', 2, 149866, 40.14, 29.98],
  [12, 'Bingöl', 'Doğu Anadolu', 3, 144717, 38.88, 40.50],
  [13, 'Bitlis', 'Doğu Anadolu', 3, 173436, 38.40, 42.11],
  [14, 'Bolu', 'Karadeniz', 3, 210825, 40.73, 31.61],
  [15, 'Burdur', 'Akdeniz', 3, 178884, 37.72, 30.29],
  [16, 'Bursa', 'Marmara', 21, 2105687, 40.19, 29.06],
  [17, 'Çanakkale', 'Marmara', 4, 390896, 40.15, 26.41],
  [18, 'Çankırı', 'İç Anadolu', 2, 123191, 40.60, 33.61],
  [19, 'Çorum', 'Karadeniz', 4, 354060, 40.55, 34.95],
  [20, 'Denizli', 'Ege', 7, 709052, 37.77, 29.09],
  [21, 'Diyarbakır', 'Güneydoğu Anadolu', 12, 896596, 37.91, 40.24],
  [22, 'Edirne', 'Marmara', 4, 281477, 41.68, 26.56],
  [23, 'Elazığ', 'Doğu Anadolu', 5, 356398, 38.67, 39.22],
  [24, 'Erzincan', 'Doğu Anadolu', 2, 151143, 39.75, 39.49],
  [25, 'Erzurum', 'Doğu Anadolu', 5, 429394, 39.90, 41.27],
  [26, 'Eskişehir', 'İç Anadolu', 7, 614299, 39.78, 30.52],
  [27, 'Gaziantep', 'Güneydoğu Anadolu', 14, 1133176, 37.07, 37.38],
  [28, 'Giresun', 'Karadeniz', 4, 299850, 40.91, 38.39],
  [29, 'Gümüşhane', 'Karadeniz', 2, 78192, 40.46, 39.48],
  [30, 'Hakkari', 'Doğu Anadolu', 3, 148685, 37.57, 43.74],
  [31, 'Hatay', 'Akdeniz', 10, 864726, 36.20, 36.16],
  [32, 'Isparta', 'Akdeniz', 4, 285725, 37.76, 30.55],
  [33, 'Mersin', 'Akdeniz', 13, 1206319, 36.81, 34.64],
  [34, 'İstanbul', 'Marmara', 96, 10075874, 41.01, 28.98],
  [35, 'İzmir', 'Ege', 28, 3039270, 38.42, 27.14],
  [36, 'Kars', 'Doğu Anadolu', 3, 141217, 40.60, 43.10],
  [37, 'Kastamonu', 'Karadeniz', 3, 251359, 41.38, 33.78],
  [38, 'Kayseri', 'İç Anadolu', 10, 915750, 38.73, 35.49],
  [39, 'Kırklareli', 'Marmara', 3, 260359, 41.73, 27.22],
  [40, 'Kırşehir', 'İç Anadolu', 2, 148589, 39.15, 34.16],
  [41, 'Kocaeli', 'Marmara', 14, 1359568, 40.77, 29.92],
  [42, 'Konya', 'İç Anadolu', 15, 1415892, 37.87, 32.48],
  [43, 'Kütahya', 'Ege', 4, 385562, 39.42, 29.98],
  [44, 'Malatya', 'Doğu Anadolu', 6, 425215, 38.35, 38.31],
  [45, 'Manisa', 'Ege', 10, 987647, 38.61, 27.43],
  [46, 'Kahramanmaraş', 'Akdeniz', 8, 627604, 37.58, 36.94],
  [47, 'Mardin', 'Güneydoğu Anadolu', 6, 432253, 37.31, 40.73],
  [48, 'Muğla', 'Ege', 8, 708773, 37.21, 28.36],
  [49, 'Muş', 'Doğu Anadolu', 3, 183792, 38.73, 41.49],
  [50, 'Nevşehir', 'İç Anadolu', 3, 199220, 38.62, 34.71],
  [51, 'Niğde', 'İç Anadolu', 3, 222259, 37.97, 34.68],
  [52, 'Ordu', 'Karadeniz', 6, 500069, 40.98, 37.88],
  [53, 'Rize', 'Karadeniz', 3, 231469, 41.02, 40.52],
  [54, 'Sakarya', 'Marmara', 8, 704094, 40.78, 30.40],
  [55, 'Samsun', 'Karadeniz', 9, 891297, 41.29, 36.33],
  [56, 'Siirt', 'Güneydoğu Anadolu', 3, 160199, 37.93, 41.94],
  [57, 'Sinop', 'Karadeniz', 2, 144801, 42.03, 35.15],
  [58, 'Sivas', 'İç Anadolu', 5, 403906, 39.75, 37.02],
  [59, 'Tekirdağ', 'Marmara', 8, 758560, 40.98, 27.51],
  [60, 'Tokat', 'Karadeniz', 5, 390636, 40.31, 36.55],
  [61, 'Trabzon', 'Karadeniz', 6, 533167, 41.00, 39.72],
  [62, 'Tunceli', 'Doğu Anadolu', 2, 56010, 39.11, 39.55],
  [63, 'Şanlıurfa', 'Güneydoğu Anadolu', 15, 956187, 37.16, 38.79],
  [64, 'Uşak', 'Ege', 3, 247618, 38.68, 29.41],
  [65, 'Van', 'Doğu Anadolu', 8, 529624, 38.50, 43.38],
  [66, 'Yozgat', 'İç Anadolu', 3, 255131, 39.82, 34.81],
  [67, 'Zonguldak', 'Karadeniz', 5, 392013, 41.45, 31.79],
  [68, 'Aksaray', 'İç Anadolu', 4, 250917, 38.37, 34.03],
  [69, 'Bayburt', 'Karadeniz', 1, 49046, 40.26, 40.22],
  [70, 'Karaman', 'İç Anadolu', 3, 163674, 37.18, 33.22],
  [71, 'Kırıkkale', 'İç Anadolu', 3, 176696, 39.85, 33.51],
  [72, 'Batman', 'Güneydoğu Anadolu', 5, 325582, 37.89, 41.13],
  [73, 'Şırnak', 'Güneydoğu Anadolu', 4, 264922, 37.52, 42.46],
  [74, 'Bartın', 'Karadeniz', 2, 131686, 41.63, 32.34],
  [75, 'Ardahan', 'Doğu Anadolu', 2, 53898, 41.11, 42.70],
  [76, 'Iğdır', 'Doğu Anadolu', 2, 101639, 39.92, 44.04],
  [77, 'Yalova', 'Marmara', 3, 174301, 40.66, 29.28],
  [78, 'Karabük', 'Karadeniz', 2, 158127, 41.20, 32.63],
  [79, 'Kilis', 'Güneydoğu Anadolu', 2, 84073, 36.72, 37.12],
  [80, 'Osmaniye', 'Akdeniz', 4, 331910, 37.07, 36.25],
  [81, 'Düzce', 'Karadeniz', 3, 265570, 40.84, 31.16],
];

const PROVINCE_BASE_2023 = {"1":{"akp":30.39,"chp":28.81,"mhp":11.03,"iyi":10.99,"dem":9.72,"yrp":1.81,"zp":2.14,"tip":2.28,"bbp":0.93,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.17,"hkp":0.06,"tkp":0.1,"genc":0.3,"mp":0.78,"ap":0.01,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.06,"anap":0.01,"dyp":0.01,"ab":0.1,"millet":0.1,"my":0.01,"vp":0.13,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.01},"2":{"akp":52.49,"chp":13.4,"mhp":4.08,"iyi":5.14,"dem":12.08,"yrp":4.85,"zp":0.62,"tip":0.01,"bbp":1,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.29,"hkp":0.1,"tkp":0.14,"genc":0.11,"mp":0.44,"ap":0.01,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.12,"anap":0.01,"dyp":0.01,"ab":0.01,"millet":0.16,"my":0.01,"vp":0.1,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":4.67},"3":{"akp":44.15,"chp":18.62,"mhp":16.23,"iyi":12.65,"dem":0.32,"yrp":3.01,"zp":2.25,"tip":0.22,"bbp":1.1,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.03,"hkp":0.08,"tkp":0.07,"genc":0.01,"mp":0.79,"ap":0.01,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.09,"anap":0.01,"dyp":0.01,"ab":0.01,"millet":0.18,"my":0.01,"vp":0.09,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.01},"4":{"akp":24.68,"chp":10.72,"mhp":2.29,"iyi":1.64,"dem":55.92,"yrp":1.99,"zp":0.01,"tip":0.01,"bbp":0.29,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.64,"hkp":0.09,"tkp":0.13,"genc":0.09,"mp":0.73,"ap":0.22,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.13,"anap":0.01,"dyp":0.01,"ab":0.01,"millet":0.06,"my":0.01,"vp":0.11,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.06},"5":{"akp":39.41,"chp":29.81,"mhp":16.95,"iyi":7.24,"dem":0.34,"yrp":1.81,"zp":1.52,"tip":0.37,"bbp":0.84,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.06,"hkp":0.07,"tkp":0.06,"genc":0.1,"mp":0.56,"ap":0.32,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.11,"anap":0.18,"dyp":0.01,"ab":0.01,"millet":0.07,"my":0.01,"vp":0.07,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.01},"6":{"akp":32.11,"chp":30.79,"mhp":10.22,"iyi":13.12,"dem":2.91,"yrp":2.72,"zp":3.41,"tip":1.19,"bbp":1.29,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.08,"hkp":0.03,"tkp":0.15,"genc":0.17,"mp":0.99,"ap":0.22,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.03,"anap":0.14,"dyp":0.01,"ab":0.09,"millet":0.09,"my":0.05,"vp":0.08,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.01},"7":{"akp":28.54,"chp":32.61,"mhp":9.99,"iyi":11.58,"dem":4.73,"yrp":1.26,"zp":2.86,"tip":4.61,"bbp":0.67,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.11,"hkp":0.06,"tkp":0.16,"genc":0.34,"mp":1.34,"ap":0.3,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.06,"anap":0.14,"dyp":0.01,"ab":0.1,"millet":0.12,"my":0.05,"vp":0.1,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.11},"8":{"akp":36.92,"chp":30.09,"mhp":9.61,"iyi":13.37,"dem":0.86,"yrp":2.39,"zp":1.18,"tip":1.5,"bbp":0.39,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.4,"hkp":0.13,"tkp":0.36,"genc":0.14,"mp":1.16,"ap":0.39,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.13,"anap":0.39,"dyp":0.01,"ab":0.01,"millet":0.1,"my":0.01,"vp":0.08,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.23},"9":{"akp":28.14,"chp":35.97,"mhp":8.56,"iyi":13.26,"dem":7.22,"yrp":0.73,"zp":2.26,"tip":0.01,"bbp":0.86,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.15,"hkp":0.07,"tkp":0.16,"genc":0.32,"mp":1.15,"ap":0.27,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.09,"anap":0.21,"dyp":0.01,"ab":0.01,"millet":0.1,"my":0.01,"vp":0.19,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.1},"10":{"akp":34.34,"chp":31.75,"mhp":8.1,"iyi":14.98,"dem":2,"yrp":2.11,"zp":2.09,"tip":1.21,"bbp":0.7,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.08,"hkp":0.07,"tkp":0.1,"genc":0.28,"mp":1.22,"ap":0.37,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.13,"anap":0.01,"dyp":0.01,"ab":0.11,"millet":0.12,"my":0.01,"vp":0.19,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.01},"11":{"akp":37.05,"chp":26.83,"mhp":10.27,"iyi":12.46,"dem":2.64,"yrp":3.31,"zp":2.27,"tip":0.83,"bbp":0.87,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.07,"hkp":0.06,"tkp":0.08,"genc":0.37,"mp":1.24,"ap":0.35,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.06,"anap":0.26,"dyp":0.01,"ab":0.12,"millet":0.13,"my":0.01,"vp":0.11,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.45},"12":{"akp":38.98,"chp":5.2,"mhp":13.67,"iyi":1.96,"dem":24.41,"yrp":10.26,"zp":0.01,"tip":0.01,"bbp":0.55,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.47,"hkp":0.08,"tkp":0.09,"genc":0.08,"mp":0.36,"ap":0.23,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.14,"anap":0.13,"dyp":0.01,"ab":0.16,"millet":0.09,"my":0.01,"vp":0.06,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":2.89},"13":{"akp":37.12,"chp":2.25,"mhp":3.58,"iyi":10.96,"dem":40.84,"yrp":2.11,"zp":0.01,"tip":0.01,"bbp":0.33,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.58,"hkp":0.09,"tkp":0.17,"genc":0.13,"mp":0.6,"ap":0.18,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.18,"anap":0.17,"dyp":0.01,"ab":0.27,"millet":0.1,"my":0.01,"vp":0.08,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.07},"14":{"akp":36.76,"chp":21.82,"mhp":23.68,"iyi":7.56,"dem":0.82,"yrp":3.29,"zp":1.94,"tip":0.54,"bbp":0.77,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.07,"hkp":0.07,"tkp":0.09,"genc":0.26,"mp":1,"ap":0.39,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.09,"anap":0.33,"dyp":0.01,"ab":0.17,"millet":0.1,"my":0.05,"vp":0.09,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.01},"15":{"akp":36.31,"chp":31.3,"mhp":14.11,"iyi":11.64,"dem":0.62,"yrp":1.22,"zp":1.45,"tip":0.01,"bbp":0.7,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.06,"hkp":0.09,"tkp":0.1,"genc":0.2,"mp":0.76,"ap":0.44,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.13,"anap":0.2,"dyp":0.01,"ab":0.25,"millet":0.13,"my":0.01,"vp":0.14,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.01},"16":{"akp":38.86,"chp":24.4,"mhp":8.53,"iyi":12.19,"dem":4.28,"yrp":3.62,"zp":3.72,"tip":0.69,"bbp":0.77,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.09,"hkp":0.06,"tkp":0.1,"genc":0.34,"mp":1.34,"ap":0.29,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.06,"anap":0.17,"dyp":0.01,"ab":0.12,"millet":0.12,"my":0.01,"vp":0.13,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.01},"17":{"akp":31.64,"chp":35.65,"mhp":6.47,"iyi":16.74,"dem":1.92,"yrp":0.97,"zp":2.02,"tip":1.24,"bbp":0.44,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.06,"hkp":0.08,"tkp":0.14,"genc":0.3,"mp":1.05,"ap":0.33,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.11,"anap":0.23,"dyp":0.01,"ab":0.16,"millet":0.1,"my":0.03,"vp":0.12,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.04},"18":{"akp":42.32,"chp":6.41,"mhp":31.59,"iyi":11.64,"dem":0.3,"yrp":3.05,"zp":1.54,"tip":0.24,"bbp":1.03,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.1,"hkp":0.07,"tkp":0.06,"genc":0.13,"mp":0.46,"ap":0.28,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.14,"anap":0.22,"dyp":0.01,"ab":0.01,"millet":0.12,"my":0.06,"vp":0.12,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.01},"19":{"akp":40.12,"chp":22.45,"mhp":20.44,"iyi":8.53,"dem":0.41,"yrp":3.34,"zp":1.54,"tip":0.36,"bbp":0.79,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.04,"hkp":0.07,"tkp":0.08,"genc":0.13,"mp":0.55,"ap":0.39,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.14,"anap":0.2,"dyp":0.01,"ab":0.01,"millet":0.12,"my":0.05,"vp":0.19,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.01},"20":{"akp":33.62,"chp":32.19,"mhp":8.37,"iyi":14.42,"dem":2.36,"yrp":1.36,"zp":2.61,"tip":1.01,"bbp":1.46,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.09,"hkp":0.07,"tkp":0.07,"genc":0.4,"mp":1.4,"ap":0.01,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.09,"anap":0.01,"dyp":0.01,"ab":0.01,"millet":0.14,"my":0.01,"vp":0.15,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.01},"21":{"akp":22.46,"chp":7.7,"mhp":1.15,"iyi":2.23,"dem":62.6,"yrp":1.56,"zp":0.01,"tip":0.01,"bbp":0.22,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.58,"hkp":0.07,"tkp":0.11,"genc":0.1,"mp":0.43,"ap":0.01,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.2,"anap":0.01,"dyp":0.01,"ab":0.01,"millet":0.06,"my":0.04,"vp":0.07,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.21},"22":{"akp":23.12,"chp":39.92,"mhp":7.62,"iyi":21.05,"dem":1.78,"yrp":0.67,"zp":1.51,"tip":1.05,"bbp":0.24,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.15,"hkp":0.12,"tkp":0.09,"genc":0.57,"mp":0.89,"ap":0.26,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.13,"anap":0.19,"dyp":0.01,"ab":0.11,"millet":0.13,"my":0.1,"vp":0.18,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.01},"23":{"akp":40.25,"chp":20.61,"mhp":11.48,"iyi":2.37,"dem":7.03,"yrp":3.7,"zp":0.55,"tip":0.01,"bbp":0.4,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.14,"hkp":0.06,"tkp":0.06,"genc":0.05,"mp":0.22,"ap":0.01,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.09,"anap":0.2,"dyp":0.01,"ab":0.01,"millet":0.04,"my":0.03,"vp":0.13,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":12.4},"24":{"akp":38.42,"chp":32.09,"mhp":19.91,"iyi":4.22,"dem":1.03,"yrp":1.46,"zp":0.98,"tip":0.24,"bbp":0.37,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.05,"hkp":0.04,"tkp":0.03,"genc":0.05,"mp":0.28,"ap":0.21,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.05,"anap":0.2,"dyp":0.01,"ab":0.01,"millet":0.04,"my":0.01,"vp":0.05,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.1},"25":{"akp":43.24,"chp":6.46,"mhp":16.84,"iyi":9.69,"dem":9.89,"yrp":5.04,"zp":2.4,"tip":0.01,"bbp":1.77,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.19,"hkp":0.07,"tkp":0.09,"genc":0.01,"mp":0.5,"ap":0.23,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.09,"anap":0.01,"dyp":0.01,"ab":0.16,"millet":0.07,"my":0.06,"vp":0.07,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":2.95},"26":{"akp":32.76,"chp":34.42,"mhp":7.18,"iyi":14.16,"dem":1.96,"yrp":1.43,"zp":3.03,"tip":1.62,"bbp":1.12,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.07,"hkp":0.05,"tkp":0.12,"genc":0.32,"mp":1.28,"ap":0.01,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.06,"anap":0.01,"dyp":0.01,"ab":0.01,"millet":0.14,"my":0.03,"vp":0.09,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.01},"27":{"akp":44.88,"chp":20.23,"mhp":9.66,"iyi":5.47,"dem":9.09,"yrp":4.18,"zp":3.32,"tip":0.01,"bbp":0.7,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.16,"hkp":0.05,"tkp":0.12,"genc":0.01,"mp":0.75,"ap":0.22,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.07,"anap":0.18,"dyp":0.01,"ab":0.14,"millet":0.14,"my":0.07,"vp":0.06,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.33},"28":{"akp":43.08,"chp":20.57,"mhp":15.77,"iyi":13.03,"dem":0.24,"yrp":2.5,"zp":1.55,"tip":0.44,"bbp":0.59,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.06,"hkp":0.11,"tkp":0.1,"genc":0.01,"mp":0.8,"ap":0.48,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.19,"anap":0.01,"dyp":0.01,"ab":0.01,"millet":0.11,"my":0.05,"vp":0.1,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.04},"29":{"akp":47.51,"chp":7.19,"mhp":26.76,"iyi":11.49,"dem":0.3,"yrp":2.71,"zp":1.11,"tip":0.27,"bbp":0.84,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.07,"hkp":0.07,"tkp":0.06,"genc":0.01,"mp":0.52,"ap":0.18,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.09,"anap":0.25,"dyp":0.01,"ab":0.14,"millet":0.14,"my":0.09,"vp":0.05,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.01},"30":{"akp":19.75,"chp":5.54,"mhp":2.71,"iyi":1.13,"dem":64.1,"yrp":1.99,"zp":0.01,"tip":0.01,"bbp":0.3,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.63,"hkp":0.1,"tkp":0.08,"genc":0.01,"mp":0.76,"ap":0.24,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.14,"anap":0.22,"dyp":0.01,"ab":0.01,"millet":0.1,"my":0.01,"vp":0.09,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":1.91},"31":{"akp":33.54,"chp":28.55,"mhp":12.24,"iyi":8.17,"dem":3.02,"yrp":1.85,"zp":1.33,"tip":8.76,"bbp":0.91,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.14,"hkp":0.05,"tkp":0.29,"genc":0.15,"mp":0.5,"ap":0.01,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.05,"anap":0.01,"dyp":0.01,"ab":0.01,"millet":0.07,"my":0.01,"vp":0.06,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.12},"32":{"akp":32.29,"chp":22.21,"mhp":20.71,"iyi":16.77,"dem":0.69,"yrp":1.84,"zp":1.96,"tip":0.32,"bbp":0.54,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.03,"hkp":0.07,"tkp":0.07,"genc":0.17,"mp":0.87,"ap":0.39,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.09,"anap":0.17,"dyp":0.01,"ab":0.01,"millet":0.12,"my":0.05,"vp":0.13,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.34},"33":{"akp":24.29,"chp":31.15,"mhp":12.03,"iyi":12.12,"dem":13.34,"yrp":0.9,"zp":1.83,"tip":1.99,"bbp":0.45,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.16,"hkp":0.04,"tkp":0.1,"genc":0.22,"mp":0.71,"ap":0.21,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.07,"anap":0.01,"dyp":0.01,"ab":0.1,"millet":0.08,"my":0.01,"vp":0.07,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.01},"34":{"akp":35.78,"chp":28.5,"mhp":6.08,"iyi":8.22,"dem":8.13,"yrp":3.32,"zp":2.84,"tip":4.08,"bbp":0.82,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.12,"hkp":0.03,"tkp":0.11,"genc":0.22,"mp":1,"ap":0.14,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.04,"anap":0.13,"dyp":0.01,"ab":0.08,"millet":0.07,"my":0.03,"vp":0.07,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.03},"35":{"akp":24.6,"chp":41.49,"mhp":5.17,"iyi":11.66,"dem":7.46,"yrp":0.88,"zp":2.37,"tip":2.8,"bbp":0.46,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.14,"hkp":0.05,"tkp":0.24,"genc":0.42,"mp":1.19,"ap":0.26,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.05,"anap":0.13,"dyp":0.01,"ab":0.1,"millet":0.1,"my":0.03,"vp":0.11,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.13},"36":{"akp":25.14,"chp":16.25,"mhp":9.68,"iyi":15.26,"dem":28.49,"yrp":1.98,"zp":0.01,"tip":0.01,"bbp":0.61,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.53,"hkp":0.13,"tkp":0.15,"genc":0.12,"mp":0.53,"ap":0.28,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.09,"anap":0.01,"dyp":0.01,"ab":0.26,"millet":0.08,"my":0.08,"vp":0.11,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.04},"37":{"akp":45.48,"chp":21.69,"mhp":15.15,"iyi":7.75,"dem":0.22,"yrp":4.14,"zp":1.77,"tip":0.01,"bbp":0.92,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.05,"hkp":0.14,"tkp":0.1,"genc":0.19,"mp":0.77,"ap":0.54,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.16,"anap":0.45,"dyp":0.01,"ab":0.01,"millet":0.14,"my":0.06,"vp":0.11,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.01},"38":{"akp":40.6,"chp":17.02,"mhp":19.28,"iyi":10.2,"dem":0.84,"yrp":3.57,"zp":3.26,"tip":0.39,"bbp":1.93,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.04,"hkp":0.05,"tkp":0.05,"genc":0.14,"mp":0.91,"ap":0.01,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.05,"anap":0.01,"dyp":0.01,"ab":0.01,"millet":0.1,"my":0.07,"vp":0.11,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":1.2},"39":{"akp":24.61,"chp":46.19,"mhp":4.65,"iyi":15.62,"dem":1.7,"yrp":0.66,"zp":1.57,"tip":1.75,"bbp":0.5,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.13,"hkp":0.09,"tkp":0.1,"genc":0.42,"mp":0.91,"ap":0.27,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.09,"anap":0.19,"dyp":0.01,"ab":0.09,"millet":0.11,"my":0.05,"vp":0.09,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.05},"40":{"akp":38.65,"chp":29.39,"mhp":14.98,"iyi":7.33,"dem":2.48,"yrp":1.61,"zp":1.96,"tip":0.4,"bbp":1,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.09,"hkp":0.06,"tkp":0.09,"genc":0.08,"mp":0.75,"ap":0.36,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.07,"anap":0.27,"dyp":0.01,"ab":0.01,"millet":0.08,"my":0.14,"vp":0.06,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.01},"41":{"akp":39.49,"chp":23.96,"mhp":8.33,"iyi":9.7,"dem":5.67,"yrp":5.89,"zp":3.18,"tip":0.01,"bbp":1.14,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.11,"hkp":0.05,"tkp":0.16,"genc":0.29,"mp":1.24,"ap":0.29,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.06,"anap":0.01,"dyp":0.01,"ab":0.1,"millet":0.11,"my":0.07,"vp":0.12,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.01},"42":{"akp":48.07,"chp":13.34,"mhp":14.42,"iyi":8.84,"dem":2.56,"yrp":5.2,"zp":3,"tip":0.32,"bbp":2.06,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.07,"hkp":0.07,"tkp":0.06,"genc":0.01,"mp":0.89,"ap":0.36,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.07,"anap":0.18,"dyp":0.01,"ab":0.01,"millet":0.11,"my":0.01,"vp":0.06,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.13},"43":{"akp":46.71,"chp":16.58,"mhp":13.09,"iyi":10.71,"dem":0.27,"yrp":7.24,"zp":1.73,"tip":0.25,"bbp":1.2,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.03,"hkp":0.09,"tkp":0.06,"genc":0.17,"mp":0.76,"ap":0.38,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.12,"anap":0.26,"dyp":0.01,"ab":0.01,"millet":0.18,"my":0.01,"vp":0.12,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.01},"44":{"akp":45.16,"chp":21.51,"mhp":12.97,"iyi":3.94,"dem":2.99,"yrp":9.47,"zp":1.13,"tip":0.01,"bbp":1.36,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.13,"hkp":0.06,"tkp":0.09,"genc":0.01,"mp":0.45,"ap":0.01,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.06,"anap":0.26,"dyp":0.01,"ab":0.01,"millet":0.06,"my":0.03,"vp":0.07,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.06},"45":{"akp":31.32,"chp":29.63,"mhp":14.21,"iyi":11.31,"dem":5.64,"yrp":1.57,"zp":2.25,"tip":0.01,"bbp":1.35,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.11,"hkp":0.09,"tkp":0.16,"genc":0.32,"mp":1,"ap":0.38,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.11,"anap":0.01,"dyp":0.01,"ab":0.01,"millet":0.13,"my":0.08,"vp":0.16,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.01},"46":{"akp":47.79,"chp":16.04,"mhp":16.32,"iyi":7.16,"dem":1.16,"yrp":5.56,"zp":1.73,"tip":0.01,"bbp":1.59,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.05,"hkp":0.07,"tkp":0.08,"genc":0.11,"mp":0.72,"ap":0.26,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.1,"anap":0.16,"dyp":0.01,"ab":0.01,"millet":0.08,"my":0.25,"vp":0.07,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.52},"47":{"akp":24.51,"chp":6.59,"mhp":3.22,"iyi":1.12,"dem":56.12,"yrp":1.12,"zp":0.48,"tip":0.01,"bbp":0.16,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.48,"hkp":0.04,"tkp":0.06,"genc":0.06,"mp":0.26,"ap":0.01,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.13,"anap":0.1,"dyp":0.01,"ab":0.16,"millet":0.04,"my":0.02,"vp":0.05,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":5.1},"48":{"akp":23.82,"chp":38.07,"mhp":6.09,"iyi":17.5,"dem":3.33,"yrp":0.61,"zp":1.69,"tip":5.71,"bbp":0.28,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.11,"hkp":0.07,"tkp":0.17,"genc":0.32,"mp":1.23,"ap":0.33,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.09,"anap":0.16,"dyp":0.01,"ab":0.01,"millet":0.1,"my":0.04,"vp":0.21,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.01},"49":{"akp":20.55,"chp":1.85,"mhp":16.65,"iyi":3.74,"dem":51.53,"yrp":2.89,"zp":0.01,"tip":0.01,"bbp":0.36,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.66,"hkp":0.09,"tkp":0.09,"genc":0.12,"mp":0.36,"ap":0.17,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.2,"anap":0.29,"dyp":0.01,"ab":0.01,"millet":0.07,"my":0.01,"vp":0.11,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.07},"50":{"akp":39.29,"chp":17.29,"mhp":20.59,"iyi":16.16,"dem":0.49,"yrp":2.03,"zp":1.29,"tip":0.39,"bbp":0.9,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.05,"hkp":0.06,"tkp":0.06,"genc":0.08,"mp":0.5,"ap":0.31,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.07,"anap":0.21,"dyp":0.01,"ab":0.01,"millet":0.06,"my":0.01,"vp":0.12,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.01},"51":{"akp":33.52,"chp":24.16,"mhp":22.75,"iyi":12.45,"dem":0.45,"yrp":2.67,"zp":1.47,"tip":0.21,"bbp":0.57,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.04,"hkp":0.07,"tkp":0.06,"genc":0.1,"mp":0.63,"ap":0.28,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.09,"anap":0.15,"dyp":0.01,"ab":0.01,"millet":0.09,"my":0.03,"vp":0.1,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.01},"52":{"akp":45.27,"chp":24.27,"mhp":12.79,"iyi":10,"dem":0.2,"yrp":2.32,"zp":1.43,"tip":0.35,"bbp":0.82,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.09,"hkp":0.11,"tkp":0.09,"genc":0.01,"mp":0.78,"ap":0.43,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.23,"anap":0.44,"dyp":0.01,"ab":0.01,"millet":0.11,"my":0.01,"vp":0.11,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.01},"53":{"akp":53.65,"chp":15.3,"mhp":13.02,"iyi":6.07,"dem":0.3,"yrp":5.17,"zp":1.76,"tip":0.3,"bbp":1.59,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.07,"hkp":0.07,"tkp":0.07,"genc":0.12,"mp":1.03,"ap":0.41,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.12,"anap":0.61,"dyp":0.01,"ab":0.01,"millet":0.11,"my":0.05,"vp":0.07,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.01},"54":{"akp":47.43,"chp":16.15,"mhp":12.05,"iyi":11.17,"dem":1.46,"yrp":5.08,"zp":2.67,"tip":0.53,"bbp":0.92,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.05,"hkp":0.06,"tkp":0.06,"genc":0.58,"mp":1.01,"ap":0.33,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.06,"anap":0.01,"dyp":0.01,"ab":0.1,"millet":0.11,"my":0.05,"vp":0.1,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.01},"55":{"akp":42.39,"chp":19.63,"mhp":14.35,"iyi":12.35,"dem":0.28,"yrp":4.07,"zp":2.19,"tip":0.63,"bbp":1.39,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.05,"hkp":0.08,"tkp":0.11,"genc":0.21,"mp":1.08,"ap":0.01,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.1,"anap":0.26,"dyp":0.01,"ab":0.17,"millet":0.13,"my":0.01,"vp":0.08,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.27},"56":{"akp":35.64,"chp":7.2,"mhp":3.65,"iyi":1.43,"dem":47.89,"yrp":1.18,"zp":0.01,"tip":0.01,"bbp":0.28,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.45,"hkp":0.08,"tkp":0.08,"genc":0.08,"mp":0.46,"ap":0.14,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.12,"anap":0.13,"dyp":0.01,"ab":0.2,"millet":0.05,"my":0.01,"vp":0.09,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.66},"57":{"akp":42.69,"chp":25.77,"mhp":9.08,"iyi":9.61,"dem":0.34,"yrp":2.28,"zp":1.51,"tip":0.77,"bbp":4.54,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.08,"hkp":0.16,"tkp":0.15,"genc":0.17,"mp":0.94,"ap":0.66,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.31,"anap":0.3,"dyp":0.01,"ab":0.01,"millet":0.16,"my":0.01,"vp":0.16,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.14},"58":{"akp":40.49,"chp":16.12,"mhp":18.26,"iyi":7.38,"dem":0.43,"yrp":3.49,"zp":1.81,"tip":0.38,"bbp":10.3,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.04,"hkp":0.04,"tkp":0.06,"genc":0.01,"mp":0.51,"ap":0.01,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.07,"anap":0.01,"dyp":0.01,"ab":0.01,"millet":0.06,"my":0.24,"vp":0.05,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.07},"59":{"akp":30.26,"chp":36.69,"mhp":6.29,"iyi":11.43,"dem":6.08,"yrp":1.6,"zp":2.32,"tip":1.56,"bbp":0.54,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.1,"hkp":0.07,"tkp":0.09,"genc":0.52,"mp":1.28,"ap":0.24,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.09,"anap":0.01,"dyp":0.01,"ab":0.07,"millet":0.1,"my":0.01,"vp":0.15,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.34},"60":{"akp":37.16,"chp":20.59,"mhp":22.45,"iyi":11.3,"dem":0.31,"yrp":2.35,"zp":1.39,"tip":0.31,"bbp":2.88,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.06,"hkp":0.07,"tkp":0.05,"genc":0.01,"mp":0.53,"ap":0.01,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.09,"anap":0.21,"dyp":0.01,"ab":0.01,"millet":0.11,"my":0.01,"vp":0.06,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.01},"61":{"akp":47.88,"chp":17.84,"mhp":10.83,"iyi":12.39,"dem":0.3,"yrp":4.6,"zp":1.87,"tip":0.25,"bbp":1.56,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.05,"hkp":0.07,"tkp":0.05,"genc":0.01,"mp":0.86,"ap":0.34,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.13,"anap":0.01,"dyp":0.01,"ab":0.01,"millet":0.11,"my":0.01,"vp":0.11,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.56},"62":{"akp":12.13,"chp":32.25,"mhp":5.4,"iyi":2.21,"dem":43.87,"yrp":0.98,"zp":0.01,"tip":0.01,"bbp":0.3,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":1.26,"hkp":0.05,"tkp":0.25,"genc":0.11,"mp":0.47,"ap":0.11,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.08,"anap":0.14,"dyp":0.01,"ab":0.01,"millet":0.05,"my":0.02,"vp":0.07,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.06},"63":{"akp":42.92,"chp":7.51,"mhp":9.37,"iyi":4.59,"dem":25.33,"yrp":2.99,"zp":0.01,"tip":0.01,"bbp":0.44,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.35,"hkp":0.05,"tkp":0.07,"genc":0.01,"mp":0.39,"ap":0.01,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.08,"anap":0.11,"dyp":0.01,"ab":0.13,"millet":0.07,"my":0.08,"vp":0.05,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":5.27},"64":{"akp":35.75,"chp":29.22,"mhp":9.3,"iyi":17.89,"dem":1.3,"yrp":1.42,"zp":1.63,"tip":0.34,"bbp":0.66,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.13,"hkp":0.08,"tkp":0.06,"genc":0.25,"mp":0.88,"ap":0.35,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.09,"anap":0.21,"dyp":0.01,"ab":0.12,"millet":0.1,"my":0.01,"vp":0.16,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.01},"65":{"akp":25.46,"chp":7.01,"mhp":4.9,"iyi":1.19,"dem":54.27,"yrp":3.2,"zp":0.77,"tip":0.01,"bbp":0.85,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.62,"hkp":0.2,"tkp":0.14,"genc":0.01,"mp":0.48,"ap":0.01,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.16,"anap":0.01,"dyp":0.01,"ab":0.01,"millet":0.05,"my":0.05,"vp":0.1,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.34},"66":{"akp":43.52,"chp":11.46,"mhp":23.43,"iyi":11.94,"dem":0.35,"yrp":4.46,"zp":1.3,"tip":0.19,"bbp":1.67,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.1,"hkp":0.1,"tkp":0.07,"genc":0.11,"mp":0.5,"ap":0.01,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.11,"anap":0.37,"dyp":0.01,"ab":0.01,"millet":0.13,"my":0.01,"vp":0.13,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.01},"67":{"akp":39.9,"chp":32.36,"mhp":8.35,"iyi":10.18,"dem":0.33,"yrp":2.53,"zp":1.82,"tip":0.46,"bbp":0.86,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.08,"hkp":0.11,"tkp":0.09,"genc":0.29,"mp":0.9,"ap":0.53,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.17,"anap":0.32,"dyp":0.01,"ab":0.21,"millet":0.16,"my":0.01,"vp":0.15,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.03},"68":{"akp":43.76,"chp":9.58,"mhp":21.18,"iyi":15.64,"dem":0.59,"yrp":2.61,"zp":1.35,"tip":0.25,"bbp":2.14,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.11,"hkp":0.08,"tkp":0.07,"genc":0.13,"mp":0.69,"ap":0.01,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.09,"anap":0.01,"dyp":0.01,"ab":0.16,"millet":0.15,"my":0.06,"vp":0.11,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":1.07},"69":{"akp":60.01,"chp":3.83,"mhp":16.67,"iyi":12.44,"dem":0.42,"yrp":2.98,"zp":1.37,"tip":0.2,"bbp":0.74,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.04,"hkp":0.06,"tkp":0.07,"genc":0.04,"mp":0.39,"ap":0.13,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.06,"anap":0.21,"dyp":0.01,"ab":0.11,"millet":0.08,"my":0.03,"vp":0.03,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.01},"70":{"akp":40.96,"chp":19.15,"mhp":18.32,"iyi":11.11,"dem":0.49,"yrp":2.3,"zp":1.89,"tip":0.27,"bbp":2.72,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.07,"hkp":0.1,"tkp":0.12,"genc":0.19,"mp":0.93,"ap":0.34,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.11,"anap":0.16,"dyp":0.01,"ab":0.16,"millet":0.11,"my":0.01,"vp":0.09,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.24},"71":{"akp":35.33,"chp":26.69,"mhp":21.56,"iyi":10.32,"dem":0.3,"yrp":1.85,"zp":1.55,"tip":0.01,"bbp":0.67,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.02,"hkp":0.06,"tkp":0.04,"genc":0.1,"mp":0.47,"ap":0.25,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.05,"anap":0.26,"dyp":0.01,"ab":0.01,"millet":0.06,"my":0.06,"vp":0.11,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.07},"72":{"akp":28.62,"chp":6.8,"mhp":1.14,"iyi":1.12,"dem":59.29,"yrp":1.07,"zp":0.01,"tip":0.01,"bbp":0.31,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.59,"hkp":0.04,"tkp":0.07,"genc":0.01,"mp":0.34,"ap":0.15,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.16,"anap":0.01,"dyp":0.01,"ab":0.01,"millet":0.05,"my":0.01,"vp":0.04,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.01},"73":{"akp":20.64,"chp":8.18,"mhp":2.16,"iyi":1.08,"dem":64.43,"yrp":0.58,"zp":1.14,"tip":0.01,"bbp":0.14,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.44,"hkp":0.04,"tkp":0.06,"genc":0.07,"mp":0.36,"ap":0.08,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.13,"anap":0.08,"dyp":0.01,"ab":0.17,"millet":0.03,"my":0.01,"vp":0.05,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.01},"74":{"akp":36.62,"chp":25.76,"mhp":23.87,"iyi":5.89,"dem":0.32,"yrp":1.79,"zp":1.47,"tip":0.01,"bbp":0.46,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.09,"hkp":0.18,"tkp":0.21,"genc":0.34,"mp":0.9,"ap":0.52,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.21,"anap":0.39,"dyp":0.01,"ab":0.33,"millet":0.19,"my":0.01,"vp":0.17,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.11},"75":{"akp":34.63,"chp":29.94,"mhp":2.98,"iyi":4.92,"dem":21.79,"yrp":0.99,"zp":1.07,"tip":0.01,"bbp":0.35,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.71,"hkp":0.17,"tkp":0.17,"genc":0.09,"mp":0.45,"ap":0.36,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.14,"anap":0.34,"dyp":0.01,"ab":0.24,"millet":0.09,"my":0.06,"vp":0.1,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.24},"76":{"akp":34.89,"chp":5.98,"mhp":4.54,"iyi":6.68,"dem":44.66,"yrp":0.45,"zp":0.01,"tip":0.01,"bbp":0.2,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.57,"hkp":0.08,"tkp":0.14,"genc":0.06,"mp":0.41,"ap":0.22,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.1,"anap":0.17,"dyp":0.01,"ab":0.16,"millet":0.05,"my":0.03,"vp":0.06,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.37},"77":{"akp":33.9,"chp":28.92,"mhp":11.38,"iyi":9.73,"dem":5.63,"yrp":2.14,"zp":2.33,"tip":1.02,"bbp":0.65,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.11,"hkp":0.05,"tkp":0.07,"genc":0.24,"mp":2.82,"ap":0.29,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.06,"anap":0.21,"dyp":0.01,"ab":0.09,"millet":0.15,"my":0.04,"vp":0.08,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.01},"78":{"akp":37.44,"chp":21.9,"mhp":16.12,"iyi":9.86,"dem":0.4,"yrp":8.45,"zp":2.11,"tip":0.33,"bbp":0.43,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.08,"hkp":0.07,"tkp":0.07,"genc":0.21,"mp":1.04,"ap":0.46,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.13,"anap":0.24,"dyp":0.01,"ab":0.23,"millet":0.1,"my":0.11,"vp":0.08,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.01},"79":{"akp":39.48,"chp":20.06,"mhp":27.28,"iyi":5.82,"dem":0.86,"yrp":2.37,"zp":1.91,"tip":0.01,"bbp":0.44,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.04,"hkp":0.05,"tkp":0.1,"genc":0.16,"mp":0.69,"ap":0.16,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.05,"anap":0.15,"dyp":0.01,"ab":0.11,"millet":0.09,"my":0.01,"vp":0.05,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.01},"80":{"akp":32.82,"chp":17.11,"mhp":29.07,"iyi":12.87,"dem":2,"yrp":1.97,"zp":1.73,"tip":0.28,"bbp":0.58,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.05,"hkp":0.11,"tkp":0.07,"genc":0.19,"mp":0.62,"ap":0.01,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.06,"anap":0.01,"dyp":0.01,"ab":0.11,"millet":0.08,"my":0.01,"vp":0.12,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.01},"81":{"akp":49.7,"chp":15.73,"mhp":16.29,"iyi":6.86,"dem":0.96,"yrp":3.92,"zp":2.18,"tip":0.43,"bbp":0.91,"chp_yeni":0.01,"hudap":0.01,"dsp":0.01,"emep":0.01,"sp":0.01,"btp":0.01,"sol":0.05,"hkp":0.08,"tkp":0.09,"genc":0.29,"mp":1.11,"ap":0.37,"deva":0.01,"gp":0.01,"dp":0.01,"ldp":0.01,"hakpar":0.09,"anap":0.32,"dyp":0.01,"ab":0.14,"millet":0.15,"my":0.05,"vp":0.12,"tdp":0.01,"b":0.01,"a":0.01,"hdp":0.01,"kedi":0.01,"diger":0.01}};

// 81 il objelerini oluştur (baz oranlar PROVINCE_BASE_2023'ten; tüm partiler, sonucu olmayanlar 0,01)
const PROVINCES = RAW_PROVINCES.map((row) => {
  const [id, name, region, mv, votes, lat, lon] = row;
  const base = { ...(PROVINCE_BASE_2023[id] || {}) };
  for (const p of PARTIES) {
    if (base[p.id] === undefined) base[p.id] = 0.01;
  }
  return {
    id,
    plate: String(id).padStart(2, '0'),
    name,
    region,
    mv,
    votes,
    lat,
    lon,
    base,
  };
});

const PROVINCE_MAP = Object.fromEntries(PROVINCES.map((p) => [p.id, p]));

// 81 ilin seçmen ağırlıklı gerçek baz oranlarını PARTIES.base üzerine senkronize et (tam tutarlılık için)
(function syncNationalBases() {
  const totalVotes = PROVINCES.reduce((acc, pr) => acc + pr.votes, 0);
  for (const p of PARTIES) {
    const sumV = PROVINCES.reduce((acc, pr) => acc + ((pr.base[p.id] || 0) / 100) * pr.votes, 0);
    p.base = Math.max(0.01, Number(((sumV / totalVotes) * 100).toFixed(2)));
  }
  // Diğer'in baz değeri = varsayılan aktif partiler dışında kalan her şey (pasif partiler dahil), toplam tam 100.00
  const sumDefaultNamed = PARTIES.filter((p) => p.defaultActive && p.id !== 'diger').reduce((a, p) => a + p.base, 0);
  PARTY_MAP.diger.base = Number((100 - sumDefaultNamed).toFixed(2));
})();

// Hazır senaryo oy hedefleri (pasif partiler 0 başlar, aktif edildikçe kendi 2023 bazıyla girer)
const PRESETS = {
  base2023: Object.fromEntries(PARTIES.map((p) => [p.id, p.defaultActive ? p.base : 0])),
  chpLead: { ...Object.fromEntries(PARTIES.map((p) => [p.id, 0])), akp: 30.0, chp: 34.0, mhp: 8.5, iyi: 5.5, dem: 9.0, yrp: 5.0, zp: 3.5, tip: 1.5, bbp: 0.8, diger: 2.2 },
  neckAndNeck: { ...Object.fromEntries(PARTIES.map((p) => [p.id, 0])), akp: 31.5, chp: 31.5, mhp: 9.0, iyi: 6.5, dem: 8.8, yrp: 4.5, zp: 3.2, tip: 1.8, bbp: 0.9, diger: 2.3 },
  akpStrong: { ...Object.fromEntries(PARTIES.map((p) => [p.id, 0])), akp: 39.0, chp: 24.5, mhp: 10.5, iyi: 6.5, dem: 8.5, yrp: 3.5, zp: 2.5, tip: 1.5, bbp: 1.0, diger: 2.5 },
};


/*************************************************************************
 * 2B. ÇOKLU SEÇİM BÖLGELİ İLLER (YSK 2026/109 KARARI · 600 MV)
 * - İstanbul (34): 1. Bölge (35 MV), 2. Bölge (25 MV), 3. Bölge (36 MV) = 96 MV
 * - Ankara (6):    1. Bölge (13 MV), 2. Bölge (11 MV), 3. Bölge (13 MV) = 37 MV
 *                  (Güdül 2. bölgeden 3. bölgeye alındı)
 * - İzmir (35):    1. Bölge (14 MV), 2. Bölge (14 MV)                   = 28 MV
 * - Bursa (16):    1. Bölge (11 MV), 2. Bölge (10 MV)                   = 21 MV
 * (Diğer 77 il tek seçim çevresi = toplam 87 seçim çevresi, 600 MV)
 *************************************************************************/
const ELECTORAL_REGIONS = {
  34: [
    {
      id: '34-1',
      provId: 34,
      regionNo: 1,
      name: 'İstanbul 1. Bölge',
      shortName: '1. Bölge',
      mv: 35,
      districtIds: [
        '34-adalar', '34-ataşehir', '34-beykoz', '34-çekmeköy', '34-kadıköy',
        '34-kartal', '34-maltepe', '34-pendik', '34-sancaktepe', '34-sultanbeyli',
        '34-şile', '34-tuzla', '34-ümraniye', '34-üsküdar',
      ],
    },
    {
      id: '34-2',
      provId: 34,
      regionNo: 2,
      name: 'İstanbul 2. Bölge',
      shortName: '2. Bölge',
      mv: 25,
      districtIds: [
        '34-bayrampaşa', '34-beşiktaş', '34-beyoğlu', '34-esenler', '34-eyüpsultan',
        '34-fatih', '34-gaziosmanpaşa', '34-kağıthane', '34-sarıyer', '34-sultangazi',
        '34-şişli', '34-zeytinburnu',
      ],
    },
    {
      id: '34-3',
      provId: 34,
      regionNo: 3,
      name: 'İstanbul 3. Bölge',
      shortName: '3. Bölge',
      mv: 36,
      districtIds: [
        '34-arnavutköy', '34-avcılar', '34-bağcılar', '34-bahçelievler', '34-bakırköy',
        '34-başakşehir', '34-beylikdüzü', '34-büyükçekmece', '34-çatalca', '34-esenyurt',
        '34-güngören', '34-küçükçekmece', '34-silivri',
      ],
    },
  ],
  6: [
    {
      id: '06-1',
      provId: 6,
      regionNo: 1,
      name: 'Ankara 1. Bölge',
      shortName: '1. Bölge',
      mv: 13,
      districtIds: [
        '06-bala', '06-çankaya', '06-elmadağ', '06-evren', '06-gölbaşı',
        '06-haymana', '06-mamak', '06-polatlı', '06-şereflikoçhisar',
      ],
    },
    {
      id: '06-2',
      provId: 6,
      regionNo: 2,
      name: 'Ankara 2. Bölge',
      shortName: '2. Bölge',
      mv: 11,
      districtIds: [
        '06-akyurt', '06-altındağ', '06-çamlıdere', '06-çubuk',
        '06-kahramankazan', '06-kalecik', '06-keçiören', '06-kızılcahamam', '06-pursaklar',
      ],
    },
    {
      id: '06-3',
      provId: 6,
      regionNo: 3,
      name: 'Ankara 3. Bölge',
      shortName: '3. Bölge',
      mv: 13,
      districtIds: [
        '06-ayaş', '06-beypazarı', '06-etimesgut', '06-güdül', '06-nallıhan', '06-sincan', '06-yenimahalle',
      ],
    },
  ],
  35: [
    {
      id: '35-1',
      provId: 35,
      regionNo: 1,
      name: 'İzmir 1. Bölge',
      shortName: '1. Bölge',
      mv: 14,
      districtIds: [
        '35-balçova', '35-buca', '35-çeşme', '35-gaziemir', '35-güzelbahçe',
        '35-karabağlar', '35-karaburun', '35-konak', '35-menderes', '35-narlıdere',
        '35-seferihisar', '35-selçuk', '35-torbalı', '35-urla',
      ],
    },
    {
      id: '35-2',
      provId: 35,
      regionNo: 2,
      name: 'İzmir 2. Bölge',
      shortName: '2. Bölge',
      mv: 14,
      districtIds: [
        '35-aliağa', '35-bayındır', '35-bayraklı', '35-bergama', '35-beydağ',
        '35-bornova', '35-çiğli', '35-dikili', '35-foça', '35-karşıyaka',
        '35-kemalpaşa', '35-kınık', '35-kiraz', '35-menemen', '35-ödemiş', '35-tire',
      ],
    },
  ],
  16: [
    {
      id: '16-1',
      provId: 16,
      regionNo: 1,
      name: 'Bursa 1. Bölge',
      shortName: '1. Bölge',
      mv: 11,
      districtIds: [
        '16-büyükorhan', '16-karacabey', '16-mustafakemalpaşa', '16-nilüfer',
        '16-orhaneli', '16-osmangazi',
      ],
    },
    {
      id: '16-2',
      provId: 16,
      regionNo: 2,
      name: 'Bursa 2. Bölge',
      shortName: '2. Bölge',
      mv: 10,
      districtIds: [
        '16-gemlik', '16-gürsu', '16-harmancık', '16-inegöl', '16-iznik',
        '16-keles', '16-kestel', '16-mudanya', '16-orhangazi', '16-yenişehir', '16-yıldırım',
      ],
    },
  ],
};

const ELECTORAL_REGION_BY_ID = {};
const DISTRICT_TO_ELECTORAL_REGION = {};

(function buildElectoralRegionIndices() {
  for (const provKey of Object.keys(ELECTORAL_REGIONS)) {
    for (const reg of ELECTORAL_REGIONS[provKey]) {
      ELECTORAL_REGION_BY_ID[reg.id] = reg;
      for (const did of reg.districtIds) {
        DISTRICT_TO_ELECTORAL_REGION[did] = reg;
      }
    }
  }
})();

function getProvinceElectoralRegions(provId) {
  return ELECTORAL_REGIONS[Number(provId)] || null;
}
